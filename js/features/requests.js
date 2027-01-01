// صندوق الطلبات الموحد والاعتمادات (المرحلة الثالثة):
// صندوق الإدارة بفلترة خادمية، طلباتي بإنشاء نوعي وخطوات اعتماد،
// الاعتمادات المنتظرة عندي، وإعدادات السلاسل والتفويضات.
import { state } from "../core/state.js?v=52";
import { dataStore } from "../core/data-store.js?v=52";
import { api } from "../core/api-client.js?v=52";
import { apiMode } from "../core/config.js?v=52";
import { saveRow, deleteRow } from "../core/repository.js?v=52";
import { sameId } from "../core/validation.js?v=52";
import { $, $$, esc, uid, fmtDate, fmtMoney } from "../ui/dom.js?v=52";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=52";
import { promptModal } from "../ui/modal.js?v=52";
import { icon } from "../ui/icons.js?v=52";
import { pagerHtml, bindPagers, pageSize, currentPage, resetPage } from "../ui/pagination.js?v=52";
import { render } from "../app/router.js?v=52";
import { errorMessage } from "../core/errors.js?v=52";

export const REQUEST_TYPES = ["إجازة", "إذن", "فقدان بصمة", "سلفة", "مستند",
  "تعديل بيانات", "عهدة", "شكوى", "استقالة", "أخرى"];
export const STEP_TYPE_OPTIONS = [
  ["manager", "المدير المباشر"], ["branch_manager", "مدير الفرع"],
  ["hr", "الموارد البشرية"], ["general_manager", "المدير العام"],
  ["specific", "معتمد محدد"]
];
// حقول الحمولة النوعية لكل نوع طلب: [المفتاح، العنوان، النوع، خيارات]
export const PAYLOAD_FIELDS = {
  "إجازة": [["leave_type", "نوع الإجازة", "select",
      ["سنوية", "مرضية", "زواج", "وفاة", "أمومة", "أبوة", "حج", "بدون أجر", "أخرى"]],
    ["start_date", "من تاريخ", "date"], ["end_date", "إلى تاريخ", "date"]],
  "إذن": [["date", "تاريخ الإذن", "date"], ["from_time", "من الساعة", "time"],
    ["to_time", "إلى الساعة", "time"]],
  "فقدان بصمة": [["date", "تاريخ البصمة المفقودة", "date"],
    ["kind", "نوع البصمة", "select", ["حضور", "انصراف"]]],
  "سلفة": [["amount", "مبلغ السلفة", "money"], ["installment", "القسط الشهري", "money"],
    ["start_period", "بداية الخصم (شهر)", "text"]],
  "استقالة": [["last_working_day", "آخر يوم عمل مقترح", "date"]]
};

export function parsePayload(r) {
  if (!r?.payload) return {};
  if (typeof r.payload === "object") return r.payload;
  try { return JSON.parse(r.payload) || {}; } catch { return {}; }
}
export function payloadSummary(r) {
  const p = parsePayload(r);
  const parts = [];
  if (p.leave_type) parts.push(p.leave_type);
  if (p.start_date) parts.push(fmtDate(p.start_date) + " ← " + fmtDate(p.end_date));
  if (p.date) parts.push(fmtDate(p.date));
  if (p.from_time) parts.push(p.from_time + " ← " + (p.to_time || ""));
  if (p.kind) parts.push(p.kind);
  if (p.amount) parts.push(fmtMoney(p.amount));
  if (p.last_working_day) parts.push(fmtDate(p.last_working_day));
  return parts.join(" • ");
}
function statusBadge(v) {
  const cls = v === "معتمد" || v === "مكتمل" ? "" :
    v === "مرفوض" ? "red" : v === "بانتظار" || v === "بانتظار الاعتماد" ||
    v === "قيد الإجراء" || v === "جديد" ? "amber" : "blue";
  return `<span class="badge ${cls}">${esc(v || "—")}</span>`;
}
export function stepsHtml(steps, empNames = {}) {
  if (!steps?.length) return '<p class="muted">لا خطوات اعتماد مسجلة لهذا الطلب.</p>';
  const sorted = [...steps].sort((a, b) => Number(a.step_order) - Number(b.step_order));
  return `<ol class="approval-steps">${sorted.map(s => `<li>
    <b>${esc(s.step_order)}. ${esc(s.approver_role_label || "")}</b>
    ${s.approver_employee_id ? " — " + esc(empNames[s.approver_employee_id] || s.approver_employee_id) : ""}
    ${statusBadge(s.status)}
    ${s.acted_at ? `<span class="muted">${esc(String(s.acted_at).slice(0, 16))}</span>` : ""}
    ${s.comment ? `<div>${esc(s.comment)}</div>` : ""}
    ${s.skip_reason ? `<div class="muted">${esc(s.skip_reason)}</div>` : ""}
  </li>`).join("")}</ol>`;
}
async function fetchStepsFor(requestIds, slot) {
  if (!requestIds.length) return {};
  const res = await dataStore.fetchPage("approval_steps", {
    page: 1, page_size: 200, slot,
    filters: { request_id: { in: requestIds } }
  }).catch(() => ({ rows: [] }));
  const byRequest = {};
  (res.rows || []).forEach(s => {
    (byRequest[s.request_id] = byRequest[s.request_id] || []).push(s);
  });
  return byRequest;
}
async function employeeNames() {
  try {
    const emps = await dataStore.fetchLookup("employees", ["name_ar", "employee_no"]);
    state.data.employees = emps;
    return Object.fromEntries(emps.map(e => [e.id, e.name_ar]));
  } catch { return {}; }
}
async function act(requestId, decision, btn) {
  const comment = await promptModal(
    decision === "approve" ? "اعتماد الطلب" : "رفض الطلب",
    decision === "approve" ? "تعليق الاعتماد (اختياري)" : "سبب الرفض (يصل لصاحب الطلب)");
  if (comment === null) return;
  await withBusy(btn, async () => {
    try {
      await api(decision === "approve" ? "approveRequest" : "rejectRequest",
        { request_id: requestId, comment });
      toast(decision === "approve" ? "تم اعتماد الطلب" : "تم رفض الطلب");
      dataStore.invalidate(["employee_requests", "approval_steps", "mailbox", "leaves", "loans"]);
      render();
    } catch (err) { toast(errorMessage(err)); }
  });
}
function actButtons(r, steps) {
  const own = state.user?.employee_id;
  const current = (steps || []).find(s => s.status === "بانتظار");
  if (!own || !current || !sameId(current.approver_employee_id, own)) return "";
  return `<button class="btn small primary" data-approve="${esc(r.id)}">${icon("check",14)} اعتماد</button>
    <button class="btn small danger" data-reject="${esc(r.id)}">رفض</button>`;
}
function bindActButtons() {
  $$("[data-approve]").forEach(b => b.onclick = guardHandler(() => act(b.dataset.approve, "approve", b)));
  $$("[data-reject]").forEach(b => b.onclick = guardHandler(() => act(b.dataset.reject, "reject", b)));
}
function requestCard(r, steps, empNames, extra = "") {
  return `<div class="card" style="margin-top:.75rem">
    <div class="toolbar"><b>${esc(r.request_no || "")} — ${esc(r.request_type || "")}</b>
    ${statusBadge(r.approval_status || r.status)}<div class="spacer"></div>${actButtons(r, steps)}</div>
    <p>${esc(r.employee_name || empNames[r.employee_id] || "")} • ${esc(r.title || "")}
    ${payloadSummary(r) ? "• " + esc(payloadSummary(r)) : ""}
    <span class="muted">${esc(String(r.submitted_at || r.created_at || "").slice(0, 16))}</span></p>
    ${r.details ? `<p>${esc(r.details)}</p>` : ""}${extra}
    <details><summary>خطوات الاعتماد</summary>${stepsHtml(steps, empNames)}</details>
  </div>`;
}

// ---------- صندوق طلبات الموظفين (الإدارة) ----------
const inboxFilters = { type: "", status: "", employee: "", branch: "", from: "", to: "", search: "" };
export async function renderRequestsInbox() {
  const [empNames, branches] = await Promise.all([
    employeeNames(),
    dataStore.fetchLookup("branches", ["name", "city"]).catch(() => [])
  ]);
  state.data.branches = branches;
  const filters = {};
  if (inboxFilters.type) filters.request_type = inboxFilters.type;
  if (inboxFilters.status) filters.approval_status = inboxFilters.status;
  if (inboxFilters.employee) filters.employee_id = inboxFilters.employee;
  if (inboxFilters.branch) filters.branch_id = inboxFilters.branch;
  if (inboxFilters.from || inboxFilters.to) {
    filters.submitted_at = {};
    if (inboxFilters.from) filters.submitted_at.gte = inboxFilters.from;
    if (inboxFilters.to) filters.submitted_at.lte = inboxFilters.to + "T23:59:59";
  }
  const slot = "requests-inbox";
  const res = await dataStore.fetchPage("employee_requests", {
    page: currentPage(slot, Number.MAX_SAFE_INTEGER), page_size: pageSize(),
    search: inboxFilters.search, filters, slot,
    sort: { field: "submitted_at", dir: "desc" }
  });
  const stepsByRequest = await fetchStepsFor((res.rows || []).map(r => r.id), slot + "-steps");
  const emps = state.data.employees || [];
  $("#content").innerHTML = `<div class="card"><div class="form-grid">
    <label>بحث<input id="rqSearch" value="${esc(inboxFilters.search)}" placeholder="رقم الطلب أو العنوان"></label>
    <label>النوع<select id="rqType"><option value="">الكل</option>${REQUEST_TYPES.map(t =>
      `<option ${inboxFilters.type === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
    <label>حالة الاعتماد<select id="rqStatus"><option value="">الكل</option>${["بانتظار الاعتماد", "معتمد", "مرفوض"].map(t =>
      `<option ${inboxFilters.status === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
    <label>الموظف<select id="rqEmployee"><option value="">الكل</option>${emps.map(e =>
      `<option value="${esc(e.id)}" ${sameId(inboxFilters.employee, e.id) ? "selected" : ""}>${esc(e.name_ar)} - ${esc(e.employee_no || "")}</option>`).join("")}</select></label>
    <label>الفرع<select id="rqBranch"><option value="">الكل</option>${branches.map(b =>
      `<option value="${esc(b.id)}" ${sameId(inboxFilters.branch, b.id) ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>
    <label>من تاريخ<input id="rqFrom" type="date" value="${esc(inboxFilters.from)}"></label>
    <label>إلى تاريخ<input id="rqTo" type="date" value="${esc(inboxFilters.to)}"></label>
    </div><div class="toolbar" style="margin-top:.5rem"><b>${res.total} طلب</b><div class="spacer"></div>
    <button class="btn" id="rqReset">إعادة تعيين الفلاتر</button></div></div>
    ${(res.rows || []).map(r => requestCard(r, stepsByRequest[r.id], empNames)).join("") ||
      '<div class="empty">لا طلبات مطابقة.</div>'}
    ${pagerHtml(slot, res.total)}`;
  bindPagers(renderRequestsInbox);
  bindActButtons();
  const bind = (id, key) => {
    const el = $(id);
    if (el) el.onchange = () => { inboxFilters[key] = el.value; resetPage(slot); renderRequestsInbox(); };
  };
  bind("#rqType", "type"); bind("#rqStatus", "status"); bind("#rqEmployee", "employee");
  bind("#rqBranch", "branch"); bind("#rqFrom", "from"); bind("#rqTo", "to");
  let timer = null;
  const search = $("#rqSearch");
  if (search) search.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { inboxFilters.search = search.value; resetPage(slot); renderRequestsInbox(); }, 300);
  };
  const reset = $("#rqReset");
  if (reset) reset.onclick = () => {
    Object.keys(inboxFilters).forEach(k => { inboxFilters[k] = ""; });
    resetPage(slot); renderRequestsInbox();
  };
}

// ---------- طلباتي: إنشاء نوعي + خطوات كل طلب ----------
function payloadInputs(type) {
  return (PAYLOAD_FIELDS[type] || []).map(([key, label, kind, opts]) =>
    `<label>${esc(label)}${kind === "select"
      ? `<select name="payload_${key}">${(opts || []).map(o => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input name="payload_${key}" type="${kind === "money" ? "number" : kind}" ${kind === "money" ? 'step="0.01"' : ""} ${key === "start_period" ? 'placeholder="YYYY-MM"' : ""}>`}
    </label>`).join("");
}
export async function renderMyRequests() {
  const own = state.user?.employee_id;
  if (!own) {
    $("#content").innerHTML = '<div class="empty">لا يوجد موظف مرتبط بهذا الحساب بعد. اطلب من مدير النظام ربط الحساب بملفك لتظهر طلباتك.</div>';
    return;
  }
  const slot = "my-requests";
  const [res, empNames] = await Promise.all([
    dataStore.fetchPage("employee_requests", {
      page: currentPage(slot, Number.MAX_SAFE_INTEGER), page_size: pageSize(),
      filters: { employee_id: own }, slot, sort: { field: "submitted_at", dir: "desc" }
    }).catch(() => ({ rows: [], total: 0 })),
    employeeNames()
  ]);
  const stepsByRequest = await fetchStepsFor((res.rows || []).map(r => r.id), slot + "-steps");
  $("#content").innerHTML = `<div class="card"><h3>${icon("requests",20)} طلب جديد</h3>
    <form id="newRequestForm"><div class="form-grid">
    <label>نوع الطلب<select id="rqNewType">${REQUEST_TYPES.map(t => `<option>${esc(t)}</option>`).join("")}</select></label>
    <label>العنوان<input name="title" required></label>
    <span id="rqPayload" style="display:contents">${payloadInputs(REQUEST_TYPES[0])}</span>
    <label>التفاصيل<textarea name="details"></textarea></label>
    </div><div class="form-actions"><button class="btn primary" type="submit">إرسال الطلب</button></div></form></div>
    <h3 style="margin-top:1rem">طلباتي (${res.total})</h3>
    ${(res.rows || []).map(r => requestCard(r, stepsByRequest[r.id], empNames)).join("") ||
      '<div class="empty">لا طلبات مقدمة بعد.</div>'}
    ${pagerHtml(slot, res.total)}`;
  bindPagers(renderMyRequests);
  const typeSel = $("#rqNewType");
  typeSel.onchange = () => { $("#rqPayload").innerHTML = payloadInputs(typeSel.value); };
  $("#newRequestForm").onsubmit = guardHandler(async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    await withBusy(btn, async () => {
      const fd = new FormData(e.target);
      const type = typeSel.value;
      const payload = {};
      (PAYLOAD_FIELDS[type] || []).forEach(([key, , kind]) => {
        const v = fd.get("payload_" + key);
        if (v !== "" && v !== null) payload[key] = kind === "money" ? Number(v) : v;
      });
      try {
        await saveRow("employee_requests", {
          id: uid("req"), employee_id: own, request_type: type,
          title: fd.get("title"), details: fd.get("details"), payload, status: "جديد"
        });
        dataStore.invalidate(["approval_steps", "mailbox"]);
        render();
      } catch (err) { toast(errorMessage(err)); }
    });
  });
}

// ---------- الاعتمادات المنتظرة عندي ----------
export async function renderMyApprovals() {
  if (!state.user?.employee_id) {
    $("#content").innerHTML = '<div class="empty">لا يوجد موظف مرتبط بهذا الحساب بعد، فلا خطوات اعتماد عندك.</div>';
    return;
  }
  if (!apiMode()) {
    $("#content").innerHTML = '<div class="empty">الاعتمادات تعمل على الخادم فقط.</div>';
    return;
  }
  const [res, empNames] = await Promise.all([api("myApprovals", {}), employeeNames()]);
  const rows = res.rows || [];
  $("#content").innerHTML = `<div class="card"><h3>${icon("check",20)} بانتظار اعتمادي (${res.total})</h3>
    <p class="muted">الطلبات التي خطوتها الحالية عندك. الاعتماد ينقلها للخطوة التالية، والرفض ينهيها.</p></div>
    ${rows.map(({ step, request, employee_name, department, branch }) =>
      requestCard({ ...request, employee_name }, [step], empNames,
        `<p class="muted">${esc(department)} • ${esc(branch)} • خطوتك: ${esc(step.approver_role_label || "")}</p>`)).join("") ||
      '<div class="empty">لا طلبات بانتظار اعتمادك.</div>'}`;
  bindActButtons();
}

// ---------- إعدادات الاعتمادات: السلاسل والتفويضات ----------
let chainDraft = null; // {request_type: [steps]} أثناء التحرير
export async function renderApprovalSettings() {
  const [chainsRes, delegationsRes, empNames] = await Promise.all([
    dataStore.fetchPage("approval_chains", { export_all: true, slot: "approval-chains" })
      .catch(() => ({ rows: [] })),
    dataStore.fetchPage("delegations", {
      page: currentPage("delegations", Number.MAX_SAFE_INTEGER), page_size: pageSize(),
      slot: "delegations", sort: { field: "from_date", dir: "desc" }
    }).catch(() => ({ rows: [], total: 0 })),
    employeeNames()
  ]);
  const chains = Object.fromEntries((chainsRes.rows || []).map(c => [c.request_type, c]));
  if (!chainDraft) {
    chainDraft = {};
    REQUEST_TYPES.forEach(t => {
      let steps = chains[t]?.steps || [];
      if (typeof steps === "string") { try { steps = JSON.parse(steps); } catch { steps = []; } }
      chainDraft[t] = steps.map(s => ({ ...s }));
    });
  }
  const emps = state.data.employees || [];
  const empOptions = selected => emps.map(e =>
    `<option value="${esc(e.id)}" ${sameId(selected, e.id) ? "selected" : ""}>${esc(e.name_ar)}</option>`).join("");
  $("#content").innerHTML = `
    <div class="card"><h3>${icon("settings",20)} سلاسل اعتماد الطلبات</h3>
    <p class="muted">لكل نوع طلب خطوات مرتبة. بلا مدير مباشر يذهب الطلب لموارد الفرع،
    ولا أحد يعتمد طلب نفسه، والخطوة غير القابلة للحل تتخطى مع تسجيل السبب.
    المدير العام يُضبط من الإعدادات بمفتاح general_manager_employee_id وإلا فهو أعلى الشجرة.</p>
    ${REQUEST_TYPES.map(t => `<div class="card" style="margin-top:.75rem"><div class="toolbar">
      <b>طلب ${esc(t)}</b><div class="spacer"></div>
      <button class="btn small" data-add-step="${esc(t)}">إضافة خطوة</button>
      <button class="btn small primary" data-save-chain="${esc(t)}">حفظ السلسلة</button></div>
      ${(chainDraft[t] || []).map((s, i) => `<div class="toolbar" style="gap:.5rem;margin-top:.4rem">
        <span>${i + 1}.</span>
        <select data-step-type="${esc(t)}:${i}">${STEP_TYPE_OPTIONS.map(([v, l]) =>
          `<option value="${v}" ${s.type === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
        ${s.type === "specific"
          ? `<select data-step-emp="${esc(t)}:${i}"><option value="">اختر الموظف</option>${empOptions(s.employee_id)}</select>` : ""}
        <button class="btn small" data-step-up="${esc(t)}:${i}">أعلى</button>
        <button class="btn small" data-step-down="${esc(t)}:${i}">أسفل</button>
        <button class="btn small danger" data-step-del="${esc(t)}:${i}">حذف</button>
      </div>`).join("") || '<p class="muted">لا خطوات: الطلب يُعتمد تلقائيًا.</p>'}
    </div>`).join("")}</div>
    <div class="card" style="margin-top:1rem"><h3>التفويضات المؤقتة</h3>
    <form id="delegationForm"><div class="form-grid">
      <label>الموظف (صاحب الاعتماد)<select name="employee_id" required><option value="">اختر الموظف</option>${empOptions("")}</select></label>
      <label>البديل<select name="delegate_employee_id" required><option value="">اختر البديل</option>${empOptions("")}</select></label>
      <label>من تاريخ<input name="from_date" type="date" required></label>
      <label>إلى تاريخ<input name="to_date" type="date" required></label>
      <label>السبب<input name="reason"></label>
    </div><div class="form-actions"><button class="btn primary" type="submit">إضافة تفويض</button></div></form>
    ${(delegationsRes.rows || []).map(d => `<p><b>${esc(empNames[d.employee_id] || d.employee_id)}</b>
      ← ${esc(empNames[d.delegate_employee_id] || d.delegate_employee_id)}
      • ${fmtDate(d.from_date)} ← ${fmtDate(d.to_date)} ${statusBadge(d.status)}
      ${d.reason ? "• " + esc(d.reason) : ""}
      <button class="btn small danger" data-del-delegation="${esc(d.id)}">حذف</button></p>`).join("") ||
      '<p class="muted">لا تفويضات مسجلة.</p>'}
    ${pagerHtml("delegations", delegationsRes.total)}</div>`;
  bindPagers(renderApprovalSettings);
  const rerender = () => renderApprovalSettings();
  $$("[data-add-step]").forEach(b => b.onclick = () => {
    chainDraft[b.dataset.addStep].push({ type: "manager" }); rerender();
  });
  $$("[data-step-type]").forEach(sel => sel.onchange = () => {
    const [t, i] = sel.dataset.stepType.split(":");
    chainDraft[t][Number(i)] = { type: sel.value }; rerender();
  });
  $$("[data-step-emp]").forEach(sel => sel.onchange = () => {
    const [t, i] = sel.dataset.stepEmp.split(":");
    chainDraft[t][Number(i)].employee_id = sel.value;
  });
  const move = (key, delta) => {
    const [t, i] = key.split(":");
    const idx = Number(i), j = idx + delta, arr = chainDraft[t];
    if (j < 0 || j >= arr.length) return;
    [arr[idx], arr[j]] = [arr[j], arr[idx]]; rerender();
  };
  $$("[data-step-up]").forEach(b => b.onclick = () => move(b.dataset.stepUp, -1));
  $$("[data-step-down]").forEach(b => b.onclick = () => move(b.dataset.stepDown, 1));
  $$("[data-step-del]").forEach(b => b.onclick = () => {
    const [t, i] = b.dataset.stepDel.split(":");
    chainDraft[t].splice(Number(i), 1); rerender();
  });
  $$("[data-save-chain]").forEach(b => b.onclick = guardHandler(() => withBusy(b, async () => {
    const t = b.dataset.saveChain;
    try {
      await saveRow("approval_chains", {
        id: chains[t]?.id || uid("chain"), request_type: t,
        steps: chainDraft[t], status: "نشط"
      });
      dataStore.invalidate(["approval_chains"]);
    } catch (err) { toast(errorMessage(err)); }
  })));
  $("#delegationForm").onsubmit = guardHandler(async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveRow("delegations", {
        id: uid("del"), employee_id: fd.get("employee_id"),
        delegate_employee_id: fd.get("delegate_employee_id"),
        from_date: fd.get("from_date"), to_date: fd.get("to_date"),
        reason: fd.get("reason"), status: "نشط"
      });
      dataStore.invalidate(["delegations"]);
      render();
    } catch (err) { toast(errorMessage(err)); }
  });
  $$("[data-del-delegation]").forEach(b => b.onclick = guardHandler(async () => {
    await deleteRow("delegations", b.dataset.delDelegation);
    dataStore.invalidate(["delegations"]);
    render();
  }));
}
export function resetChainDraft() { chainDraft = null; }
