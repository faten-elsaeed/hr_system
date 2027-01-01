// الاعتمادات متعددة الخطوات (المرحلة الثالثة): سلاسل قابلة للضبط لكل
// نوع طلب، تُحلّ وقت إنشاء الطلب لموظفين فعليين وتُحفظ خطواتها.
// حلّ السلسلة منطق نقي (resolveChainSteps) قابل للاختبار محليًا؛
// الباقي قراءة/كتابة عبر db.ts وإشعارات بريد داخلي.
import { insert, insertMany, select, selectOne, update, updateWhere } from "./db.ts";
import { audit } from "./auth.ts";
import { hasSpecial, type HrUser, type Row } from "./permissions.ts";
import { clean, newId, today } from "./util.ts";

export const REQUEST_TYPES = ["إجازة", "إذن", "فقدان بصمة", "سلفة", "مستند",
  "تعديل بيانات", "عهدة", "شكوى", "استقالة", "أخرى",
  // قيم قديمة تبقى مقبولة كما هي
  "راتب", "حضور"];
export const STEP_TYPES = ["manager", "branch_manager", "hr",
  "general_manager", "specific"] as const;
export const STEP_LABELS: Record<string, string> = {
  manager: "المدير المباشر",
  branch_manager: "مدير الفرع",
  hr: "الموارد البشرية",
  general_manager: "المدير العام",
  specific: "معتمد محدد",
};
// سلسلة افتراضية إن غابت سلسلة النوع من الإعدادات (نفس بذرة الـ migration).
export const DEFAULT_CHAINS: Record<string, { type: string }[]> = {
  "إجازة": [{ type: "manager" }, { type: "hr" }],
  "إذن": [{ type: "manager" }],
  "فقدان بصمة": [{ type: "manager" }],
  "سلفة": [{ type: "manager" }, { type: "general_manager" }],
  "استقالة": [{ type: "manager" }, { type: "hr" }],
};
export const fallbackChain = (requestType: string) =>
  DEFAULT_CHAINS[requestType] || [{ type: "hr" }];

export interface ChainStepDef { type: string; employee_id?: string; title?: string }
export interface ResolvedStep {
  step_order: number; step_type: string;
  approver_employee_id: string | null; approver_role_label: string;
  status: string; skip_reason: string | null;
}
export interface ResolveContext {
  requester: Row;                 // صف الموظف صاحب الطلب
  branch: Row | null;             // فرعه (manager_employee_id/hr_employee_id)
  employeesById: Map<string, Row>; // id -> {id, manager_id, name_ar}
  delegations: Row[];             // تفويضات نشطة اليوم
  generalManagerId: string;       // من إعدادات settings أو فارغ
  today: string;                  // yyyy-MM-dd (الرياض)
}

const sid = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v));

// صعود الشجرة من موظف: أول مدير لا يساوي صاحب الطلب (لا اعتماد للنفس).
function escalateAbove(startId: string, requesterId: string,
  byId: Map<string, Row>): string {
  let cur = startId;
  for (let i = 0; i < 50 && cur; i++) {
    if (cur !== requesterId && byId.has(cur)) return cur;
    cur = sid(byId.get(cur)?.manager_id);
  }
  return "";
}
// أعلى الشجرة فوق صاحب الطلب (المدير العام الافتراضي).
function topOfTree(requester: Row, byId: Map<string, Row>): string {
  let cur = sid(requester.manager_id), top = "";
  for (let i = 0; i < 50 && cur && byId.has(cur); i++) {
    top = cur;
    cur = sid(byId.get(cur)?.manager_id);
  }
  return top;
}

export function resolveChainSteps(defs: ChainStepDef[],
  ctx: ResolveContext): ResolvedStep[] {
  const requesterId = sid(ctx.requester.id);
  const branchHr = sid(ctx.branch?.hr_employee_id);
  const branchManager = sid(ctx.branch?.manager_employee_id);
  const out: ResolvedStep[] = [];
  const seenApprovers = new Set<string>();

  defs.forEach((def, i) => {
    const type = STEP_TYPES.includes(def.type as typeof STEP_TYPES[number])
      ? def.type : "hr";
    let label = def.title || STEP_LABELS[type];
    let approver = "";
    let skip = "";

    if (type === "manager") {
      const mgr = sid(ctx.requester.manager_id);
      if (mgr) approver = escalateAbove(mgr, requesterId, ctx.employeesById);
      if (!approver && branchHr && branchHr !== requesterId) {
        // بلا مدير مباشر: طلباته لمسؤول الموارد البشرية في فرعه.
        approver = branchHr;
        label = "الموارد البشرية بالفرع (لا مدير مباشر)";
      }
      if (!approver) skip = "لا مدير مباشر ولا مسؤول موارد بشرية بالفرع";
    } else if (type === "branch_manager") {
      approver = branchManager
        ? escalateAbove(branchManager, requesterId, ctx.employeesById) : "";
      if (!approver) skip = branchManager
        ? "مدير الفرع هو صاحب الطلب ولا مدير فوقه" : "لا مدير معيّن للفرع";
    } else if (type === "hr") {
      approver = branchHr
        ? escalateAbove(branchHr, requesterId, ctx.employeesById) : "";
      if (!approver) skip = branchHr
        ? "مسؤول الموارد البشرية هو صاحب الطلب ولا مدير فوقه"
        : "لا مسؤول موارد بشرية معيّن للفرع";
    } else if (type === "general_manager") {
      const gm = ctx.generalManagerId && ctx.employeesById.has(ctx.generalManagerId)
        ? ctx.generalManagerId : topOfTree(ctx.requester, ctx.employeesById);
      approver = gm ? escalateAbove(gm, requesterId, ctx.employeesById) : "";
      if (!approver) skip = "لا مدير عام مضبوط ولا مدير فوق صاحب الطلب";
    } else { // specific
      const target = sid(def.employee_id);
      approver = target
        ? escalateAbove(target, requesterId, ctx.employeesById) : "";
      if (!approver) skip = target
        ? "المعتمد المحدد هو صاحب الطلب ولا مدير فوقه" : "لم يُحدد معتمد لهذه الخطوة";
    }

    // التفويض الساري: خطوات المعتمد تتحول لبديله (ما لم يكن صاحب الطلب).
    if (approver) {
      const del = ctx.delegations.find((d) =>
        sid(d.employee_id) === approver && d.status === "نشط" &&
        (!d.from_date || String(d.from_date).slice(0, 10) <= ctx.today) &&
        (!d.to_date || String(d.to_date).slice(0, 10) >= ctx.today));
      const delegate = sid(del?.delegate_employee_id);
      if (delegate && delegate !== requesterId && delegate !== approver &&
          ctx.employeesById.has(delegate)) {
        label = `${label} (مفوّض عن ${ctx.employeesById.get(approver)?.name_ar || "المعتمد"})`;
        approver = delegate;
      }
    }
    if (approver && seenApprovers.has(approver)) {
      skip = "نفس المعتمد اعتمد خطوة سابقة في هذا الطلب";
      approver = "";
    }
    if (approver) seenApprovers.add(approver);
    out.push({
      step_order: i + 1, step_type: type,
      approver_employee_id: approver || null,
      approver_role_label: label,
      status: approver ? "بانتظار" : "متخطى",
      skip_reason: approver ? null : (skip || "تعذر حلّ المعتمد"),
    });
  });
  return out;
}

// ---------- إشعارات البريد الداخلي ----------
async function notify(employeeId: string, subject: string, body: string) {
  if (!employeeId) return;
  try {
    await insert("mailbox", {
      id: newId("msg"), sender_employee_id: null, sender_name: "نظام الطلبات",
      recipient_type: "employee", employee_id: employeeId, department: null,
      subject, body, status: "جديدة",
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
  } catch { /* الإشعار لا يكسر الاعتماد */ }
}
const requestLabel = (r: Row) =>
  `طلب ${r.request_type || ""} ${r.request_no || ""}`.trim();

// ---------- توليد خطوات طلب (إنشاء أو إعادة بعد تعديل جوهري) ----------
export async function initRequestApprovals(request: Row): Promise<Row> {
  const requester = await selectOne("employees",
    `select=id,name_ar,manager_id,branch_id,branch,department&id=eq.${encodeURIComponent(String(request.employee_id || ""))}`);
  if (!requester) return request;
  const branchId = sid(request.branch_id) || sid(requester.branch_id);
  const branch = branchId
    ? await selectOne("branches",
        `select=id,name,manager_employee_id,hr_employee_id&id=eq.${encodeURIComponent(branchId)}&deleted_at=is.null`)
    : null;
  const chainRow = await selectOne("approval_chains",
    `select=steps&request_type=eq.${encodeURIComponent(String(request.request_type || ""))}&deleted_at=is.null`);
  let defs: ChainStepDef[] = fallbackChain(String(request.request_type || ""));
  if (chainRow?.steps) {
    try {
      const parsed = typeof chainRow.steps === "string"
        ? JSON.parse(chainRow.steps) : chainRow.steps;
      // سلسلة فارغة مضبوطة عمدًا تعني اعتمادًا تلقائيًا، لا رجوعًا صامتًا للافتراضية.
      if (Array.isArray(parsed)) defs = parsed;
    } catch { /* سلسلة تالفة: الافتراضية */ }
  }
  const [emps, delegations, gmSetting] = await Promise.all([
    select("employees", "select=id,manager_id,name_ar&deleted_at=is.null&limit=10000"),
    select("delegations", "select=*&status=eq.نشط&deleted_at=is.null&limit=1000"),
    selectOne("settings",
      "select=value&key=eq.general_manager_employee_id&deleted_at=is.null"),
  ]);
  const steps = resolveChainSteps(defs, {
    requester, branch,
    employeesById: new Map(emps.map((e) => [String(e.id), e])),
    delegations,
    generalManagerId: sid(gmSetting?.value),
    today: today(),
  });
  const nowIso = new Date().toISOString();
  // إعادة التوليد بعد تعديل جوهري: الخطوات القديمة تُحذف ناعمًا.
  await updateWhere("approval_steps",
    `request_id=eq.${encodeURIComponent(String(request.id))}&deleted_at=is.null`,
    { deleted_at: nowIso, updated_at: nowIso });
  await insertMany("approval_steps", steps.map((s) => ({
    id: newId("stp"), request_id: request.id, employee_id: request.employee_id,
    ...s, acted_at: null, comment: null,
    created_at: nowIso, updated_at: nowIso,
  })));
  const pending = steps.find((s) => s.status === "بانتظار");
  const patch: Row = {
    branch_id: branchId || null,
    submitted_at: request.submitted_at || nowIso,
    current_step: pending ? pending.step_order : null,
    approval_status: pending ? "بانتظار الاعتماد" : "معتمد",
    status: pending ? "قيد الإجراء" : "معتمد",
    updated_at: nowIso,
  };
  if (!pending) {
    patch.response = "اعتُمد تلقائيًا: لا خطوات اعتماد قابلة للحل لهذا الطلب";
  }
  const saved = await update("employee_requests", String(request.id), patch);
  const finalRow = { ...request, ...patch, ...(saved || {}) };
  if (pending?.approver_employee_id) {
    await notify(pending.approver_employee_id,
      `${requestLabel(finalRow)} بانتظار اعتمادك`,
      `قدّم ${requester.name_ar || "موظف"} طلبًا يحتاج اعتمادك من قسم «الاعتمادات».`);
  } else {
    await applyApprovedSideEffects(finalRow);
    await notify(String(request.employee_id),
      `${requestLabel(finalRow)} اعتُمد`, "اعتُمد طلبك تلقائيًا.");
  }
  return clean(finalRow);
}

// ---------- آثار الاعتماد النهائي (مرة واحدة فقط) ----------
async function applyApprovedSideEffects(request: Row): Promise<void> {
  if (request.applied_record_id) return; // نُفذت قبلًا: لا تكرار
  const payload = (typeof request.payload === "string"
    ? JSON.parse(request.payload || "{}") : request.payload || {}) as Row;
  const nowIso = new Date().toISOString();
  let appliedId = "";
  if (request.request_type === "إجازة" && payload.start_date && payload.end_date) {
    const days = Math.max(1, Math.round(
      (new Date(String(payload.end_date)).getTime() -
       new Date(String(payload.start_date)).getTime()) / 86400000) + 1);
    appliedId = newId("lea");
    await insert("leave_requests", {
      id: appliedId, employee_id: request.employee_id,
      leave_type: payload.leave_type || "سنوية",
      start_date: payload.start_date, end_date: payload.end_date, days,
      manager_status: "معتمد", hr_status: "معتمد", status: "معتمد",
      reason: request.details || request.title || "",
      created_at: nowIso, updated_at: nowIso,
    });
  } else if (request.request_type === "سلفة" && Number(payload.amount) > 0) {
    appliedId = newId("loa");
    await insert("loans", {
      id: appliedId, employee_id: request.employee_id,
      principal: Number(payload.amount),
      installment: Number(payload.installment) || null,
      start_period: payload.start_period || today().slice(0, 7),
      balance: Number(payload.amount),
      approved_by: request.request_no || "طلب معتمد", status: "نشط",
      created_at: nowIso, updated_at: nowIso,
    });
  }
  if (appliedId) {
    await update("employee_requests", String(request.id),
      { applied_record_id: appliedId, applied_at: nowIso, updated_at: nowIso });
    request.applied_record_id = appliedId;
  }
}

// ---------- اعتماد / رفض الخطوة الحالية ----------
export async function actOnRequest(user: HrUser, body: Row,
  decision: "معتمد" | "مرفوض"): Promise<Row> {
  if (!hasSpecial(user, "approve_requests")) {
    throw new Error("ليس لديك صلاحية اعتماد الطلبات");
  }
  const own = sid(user.employee_id);
  if (!own) throw new Error("الحساب غير مرتبط بموظف، فلا خطوات اعتماد عندك");
  const requestId = sid(body.request_id || body.id);
  const request = await selectOne("employee_requests",
    `select=*&id=eq.${encodeURIComponent(requestId)}&deleted_at=is.null`);
  if (!request) throw new Error("الطلب غير موجود");
  if (request.approval_status !== "بانتظار الاعتماد") {
    throw new Error("هذا الطلب ليس بانتظار الاعتماد");
  }
  const steps = await select("approval_steps",
    `select=*&request_id=eq.${encodeURIComponent(requestId)}&deleted_at=is.null&order=step_order.asc`);
  const current = steps.find((s) => s.status === "بانتظار");
  if (!current) throw new Error("لا خطوة اعتماد منتظرة لهذا الطلب");
  if (sid(current.approver_employee_id) !== own) {
    throw new Error("هذه الخطوة ليست عندك؛ الاعتماد لمن عنده الخطوة الحالية فقط");
  }
  const nowIso = new Date().toISOString();
  const comment = sid(body.comment) || null;
  await update("approval_steps", String(current.id),
    { status: decision, acted_at: nowIso, comment, updated_at: nowIso });
  await audit(user, decision === "معتمد" ? "اعتماد طلب" : "رفض طلب",
    "employee_requests", requestId,
    `${requestLabel(request)} — خطوة ${current.step_order} (${current.approver_role_label})${comment ? ": " + comment : ""}`);

  if (decision === "مرفوض") {
    await updateWhere("approval_steps",
      `request_id=eq.${encodeURIComponent(requestId)}&status=eq.بانتظار&deleted_at=is.null`,
      { status: "متخطى", skip_reason: "رُفض الطلب في خطوة سابقة", updated_at: nowIso });
    const saved = await update("employee_requests", requestId, {
      approval_status: "مرفوض", status: "مرفوض", current_step: null,
      response: comment || request.response || null, updated_at: nowIso,
    });
    await notify(String(request.employee_id), `${requestLabel(request)} رُفض`,
      comment || "رُفض طلبك. راجع خطوات الاعتماد في «طلباتي».");
    return clean(saved || request);
  }
  const next = steps.find((s) =>
    Number(s.step_order) > Number(current.step_order) && s.status === "بانتظار");
  if (next) {
    const saved = await update("employee_requests", requestId,
      { current_step: next.step_order, updated_at: nowIso });
    await notify(String(request.employee_id),
      `${requestLabel(request)} تقدّم خطوة`,
      `اعتمد ${current.approver_role_label} طلبك، وهو الآن عند ${next.approver_role_label}.`);
    await notify(sid(next.approver_employee_id),
      `${requestLabel(request)} بانتظار اعتمادك`,
      "وصلتك خطوة اعتماد جديدة في قسم «الاعتمادات».");
    return clean(saved || request);
  }
  const saved = await update("employee_requests", requestId, {
    approval_status: "معتمد", status: "معتمد", current_step: null,
    response: comment || request.response || null, updated_at: nowIso,
  });
  const finalRow = { ...request, ...(saved || {}) };
  await applyApprovedSideEffects(finalRow);
  await notify(String(request.employee_id), `${requestLabel(request)} اعتُمد`,
    "اكتملت خطوات اعتماد طلبك واعتُمد نهائيًا.");
  return clean(finalRow);
}

// خطوات الاعتماد المنتظرة عندي مع بيانات طلباتها (قسم «الاعتمادات»).
export async function myPendingApprovals(user: HrUser): Promise<Row> {
  const own = sid(user.employee_id);
  if (!own) return { rows: [], total: 0 };
  const steps = await select("approval_steps",
    `select=*&approver_employee_id=eq.${encodeURIComponent(own)}&status=eq.بانتظار&deleted_at=is.null&order=created_at.asc&limit=200`);
  if (!steps.length) return { rows: [], total: 0 };
  const ids = [...new Set(steps.map((s) => String(s.request_id)))];
  const requests = await select("employee_requests",
    `select=*&id=in.(${ids.map(encodeURIComponent).join(",")})&deleted_at=is.null`);
  const emps = await select("employees",
    "select=id,name_ar,employee_no,department,branch&deleted_at=is.null&limit=10000");
  const byId = new Map(requests.map((r) => [String(r.id), r]));
  const empById = new Map(emps.map((e) => [String(e.id), e]));
  const rows = steps
    .filter((s) => byId.has(String(s.request_id)))
    .map((s) => {
      const r = byId.get(String(s.request_id)) as Row;
      const e = empById.get(String(r.employee_id));
      return { step: clean(s), request: clean(r),
        employee_name: e?.name_ar || "", employee_no: e?.employee_no || "",
        department: e?.department || "", branch: e?.branch || "" };
    });
  return { rows, total: rows.length };
}
