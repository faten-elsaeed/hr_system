// المرحلة الرابعة: جدولي ومهامي ورصيد إجازاتي والتعاميم في منصة الموظف،
// ومركز الإعدادات المصنف. البيانات مقيدة بالموظف المرتبط في الخادم أصلًا،
// والفلترة هنا عرضية فوقها.
import { MODULES } from "../domain/modules-registry.js?v=54";
import { getSetting } from "../domain/settings.js?v=54";
import { state } from "../core/state.js?v=54";
import { canModule } from "../core/permissions.js?v=54";
import { saveRow } from "../core/repository.js?v=54";
import { sameId } from "../core/validation.js?v=54";
import { $, $$, esc, fmtDate, today } from "../ui/dom.js?v=54";
import { withBusy, guardHandler, toast } from "../ui/toast.js?v=54";
import { goTo, render } from "../app/router.js?v=54";
import { icon } from "../ui/icons.js?v=54";
import { paginate, pagerHtml, bindPagers, pageSize, currentPage } from "../ui/pagination.js?v=54";
import { dataStore } from "../core/data-store.js?v=54";
import { api } from "../core/api-client.js?v=54";
import { apiMode } from "../core/config.js?v=54";
import { errorMessage } from "../core/errors.js?v=54";
import { myEmployee } from "./my-account.js?v=54";

async function ownOrMessage() {
  let e = myEmployee();
  if (!e && state.user.employee_id) {
    const own = await dataStore.fetchPage("employees",
      { page: 1, page_size: 1, filters: { id: state.user.employee_id } });
    e = own.rows[0] || null;
    if (e) state.data.employees = [e];
  }
  if (!e) {
    $("#content").innerHTML = '<div class="empty">لا يوجد موظف مرتبط بهذا الحساب بعد. اطلب من مدير النظام ربط الحساب بملفك لتظهر منصتك.</div>';
  }
  return e;
}

// «متأخرة» محسوبة من موعد الاستحقاق، لا حالة مخزنة.
export function taskDisplayStatus(task, todayStr = today()) {
  const status = String(task.status || "جديدة");
  if (status === "مكتملة") return status;
  const due = String(task.due_date || "").slice(0, 10);
  return due && due < todayStr ? "متأخرة" : status;
}

const WEEKDAY_ORDER = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export async function renderMySchedule() {
  const e = await ownOrMessage(); if (!e) return;
  const slot = "my-my_schedule";
  const res = await dataStore.fetchPage("teacher_schedule", {
    page: currentPage(slot, Number.MAX_SAFE_INTEGER), page_size: pageSize(),
    filters: { employee_id: e.id }, slot,
  }).catch(() => ({ rows: [], total: 0 }));
  const rows = (res.rows || []).filter(r => sameId(r.employee_id, e.id))
    .sort((a, b) => WEEKDAY_ORDER.indexOf(a.weekday) - WEEKDAY_ORDER.indexOf(b.weekday) ||
      Number(a.period_no || 0) - Number(b.period_no || 0));
  $("#content").innerHTML = `<div class="card"><h3>${icon("calendar", 20)} جدولي الدراسي</h3>
  ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>يوم الأسبوع</th><th>الحصة</th><th>من</th><th>إلى</th><th>المادة</th><th>الصف / الفصل</th><th>ملاحظات</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${esc(r.weekday)}</td><td>${esc(r.period_no || "—")}</td><td>${esc(String(r.start_time || "").slice(0, 5) || "—")}</td><td>${esc(String(r.end_time || "").slice(0, 5) || "—")}</td><td>${esc(r.subject || "—")}</td><td>${esc(r.class_name || "—")}</td><td>${esc(r.notes || "")}</td></tr>`).join("")}
  </tbody></table></div>` : '<p class="muted">لا حصص مسجلة في جدولك بعد.</p>'}
  ${pagerHtml(slot, res.total ?? rows.length)}</div>`;
  bindPagers(renderMySchedule);
}

export async function renderMyTasks() {
  const e = await ownOrMessage(); if (!e) return;
  const slot = "my-my_tasks";
  const res = await dataStore.fetchPage("tasks", {
    page: currentPage(slot, Number.MAX_SAFE_INTEGER), page_size: pageSize(),
    filters: { employee_id: e.id }, slot,
  }).catch(() => ({ rows: [], total: 0 }));
  const rows = (res.rows || []).filter(r => sameId(r.employee_id, e.id));
  $("#content").innerHTML = `<div class="card"><h3>${icon("tasks", 20)} مهامي</h3>
  ${rows.length ? rows.map(r => {
    const st = taskDisplayStatus(r);
    return `<div class="detail" style="margin:.5rem 0"><span>${esc(r.priority || "")} • الاستحقاق ${fmtDate(r.due_date)} • أسندها ${esc(r.assigned_by || "—")}</span>
    <b>${esc(r.title)} <span class="badge">${esc(st)}</span></b><p>${esc(r.description || "")}</p>
    ${r.status !== "مكتملة" ? `<div class="toolbar" style="gap:.5rem">${r.status === "جديدة" ? `<button class="btn small" data-task-start="${esc(r.id)}">بدء التنفيذ</button>` : ""}<button class="btn small primary" data-task-done="${esc(r.id)}">إكمال المهمة</button></div>` : ""}
    </div>`;
  }).join("") : '<p class="muted">لا مهام مسندة إليك.</p>'}
  ${pagerHtml(slot, res.total ?? rows.length)}</div>`;
  bindPagers(renderMyTasks);
  const setStatus = async (id, status) => {
    const row = rows.find(r => sameId(r.id, id));
    if (!row) return;
    await saveRow("tasks", { ...row, status });
    dataStore.invalidate(["tasks"]);
    render();
  };
  $$("[data-task-start]").forEach(b => b.onclick = guardHandler(() =>
    withBusy(b, () => setStatus(b.dataset.taskStart, "قيد التنفيذ"))));
  $$("[data-task-done]").forEach(b => b.onclick = guardHandler(() =>
    withBusy(b, () => setStatus(b.dataset.taskDone, "مكتملة"))));
}

// رصيد محسوب: سياسة annual_leave_days + تعديلات موثقة - سنوية معتمدة.
export function computeLeaveBalanceLocal({ entitlement, year, leaves, adjustments }) {
  const inYear = d => String(d || "").slice(0, 4) === String(year);
  const annual = (leaves || []).filter(l => l.leave_type === "سنوية" && inYear(l.start_date));
  const used = annual.filter(l => l.status === "معتمد")
    .reduce((s, l) => s + Number(l.days || 0), 0);
  const pending = annual.filter(l => l.status === "قيد الإجراء")
    .reduce((s, l) => s + Number(l.days || 0), 0);
  const adj = (adjustments || [])
    .filter(a => Number(a.year) === year && a.status !== "موقوف")
    .reduce((s, a) => s + Number(a.days || 0), 0);
  return { year, entitlement, adjustments: adj, used, pending,
    balance: entitlement + adj - used };
}

export async function renderMyLeaveBalance() {
  const e = await ownOrMessage(); if (!e) return;
  const year = Number(today().slice(0, 4));
  let bal;
  if (apiMode()) {
    bal = await api("leaveBalance", { year }).catch(err => { toast(errorMessage(err)); return null; });
  } else {
    const [leaves, adjustments] = await Promise.all([
      dataStore.fetchPage("leaves", { page: 1, page_size: 200, filters: { employee_id: e.id } }).catch(() => ({ rows: [] })),
      dataStore.fetchPage("leave_balance_adjustments", { page: 1, page_size: 200, filters: { employee_id: e.id } }).catch(() => ({ rows: [] })),
    ]);
    bal = computeLeaveBalanceLocal({
      entitlement: getSetting("annual_leave_days", 21), year,
      leaves: leaves.rows, adjustments: adjustments.rows,
    });
  }
  if (!bal) { $("#content").innerHTML = '<div class="empty">تعذر حساب رصيد الإجازة الآن.</div>'; return; }
  const cards = [
    ["الاستحقاق السنوي", bal.entitlement],
    ["تعديلات موثقة", bal.adjustments],
    ["المستخدم المعتمد", bal.used],
    ["قيد الاعتماد", bal.pending],
    ["الرصيد المتبقي", bal.balance],
  ];
  $("#content").innerHTML = `<div class="card"><h3>${icon("leaves", 20)} رصيد إجازاتي ${esc(bal.year)}</h3>
  <p class="muted">الرصيد محسوب من سياسة الإجازة السنوية والتعديلات الموثقة ناقص إجازاتك السنوية المعتمدة في السنة.</p>
  <div class="grid cards">${cards.map(([t, v]) => `<div class="card"><span class="muted">${t}</span><h3 style="margin:.2rem 0">${esc(v)} يوم</h3></div>`).join("")}</div></div>`;
}

export async function renderMyCirculars() {
  const e = await ownOrMessage(); if (!e) return;
  const slot = "my-my_circulars";
  const [res, reads] = await Promise.all([
    dataStore.fetchPage("circulars", {
      page: currentPage(slot, Number.MAX_SAFE_INTEGER), page_size: pageSize(), slot,
    }).catch(() => ({ rows: [], total: 0 })),
    apiMode()
      ? dataStore.fetchPage("circular_reads", { page: 1, page_size: 200, filters: { employee_id: e.id } }).catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: (state.data.circular_reads || []).filter(r => sameId(r.employee_id, e.id)) }),
  ]);
  const readIds = new Set((reads.rows || []).map(r => String(r.circular_id)));
  const rows = (res.rows || []).filter(r => r.status === "منشور" || !r.status);
  const page = paginate(slot, rows);
  $("#content").innerHTML = `<div class="card"><h3>${icon("megaphone", 20)} التعاميم</h3>
  ${page.rows.length ? page.rows.map(r => `<div class="detail" style="margin:.5rem 0">
    <span>${fmtDate(r.published_at)} • ${esc(r.audience || "الكل")}</span>
    <b>${esc(r.title)} ${readIds.has(String(r.id)) ? '<span class="badge">تمت القراءة</span>' : '<span class="badge gold">جديد</span>'}</b>
    <p>${esc(r.body || "")}</p>
    ${readIds.has(String(r.id)) ? "" : `<button class="btn small primary" data-circular-read="${esc(r.id)}">تأكيد القراءة</button>`}
  </div>`).join("") : '<p class="muted">لا تعاميم موجهة إليك بعد.</p>'}
  ${pagerHtml(slot, res.total ?? rows.length)}</div>`;
  bindPagers(renderMyCirculars);
  $$("[data-circular-read]").forEach(b => b.onclick = guardHandler(() => withBusy(b, async () => {
    if (apiMode()) {
      await api("markCircularRead", { circular_id: b.dataset.circularRead });
      dataStore.invalidate(["circular_reads"]);
    } else {
      state.data.circular_reads = state.data.circular_reads || [];
      state.data.circular_reads.push({ id: "crd" + Date.now(), circular_id: b.dataset.circularRead, employee_id: e.id, read_at: new Date().toISOString() });
    }
    toast("تم تأكيد قراءة التعميم");
    render();
  })));
}

// مركز الإعدادات: كروت مصنفة تودي للأقسام الموجودة دون تكرار منطق.
const SETTINGS_CARDS = [
  ["branches", "الفروع والمواقع", "عناوين الفروع وإحداثياتها ونطاق بصمة كل فرع وقيادته"],
  ["approval_settings", "الاعتمادات والتفويضات", "سلاسل اعتماد كل نوع طلب والتفويضات المؤقتة"],
  ["settings", "سياسات الإجازات والدوام", "أيام الإجازة السنوية ومعامل الإضافي ونسب التأمينات وقواعد النظام"],
  ["users", "الصلاحيات", "مديرو النظام والأدوار والصلاحيات التفصيلية ونطاق الفرع والقسم"],
];
export function renderSettingsCenter() {
  const cards = SETTINGS_CARDS.filter(([k]) => canModule(k));
  $("#content").innerHTML = `<div class="card"><h3>${icon("settings", 20)} مركز الإعدادات</h3>
  <p class="muted">كل إعدادات النظام مصنفة في مكان واحد.</p>
  <div class="grid cards" style="margin-top:1rem">${cards.map(([k, t, d]) =>
    `<button class="card report-btn" data-settings-card="${k}"><span><b>${icon(MODULES[k].icon, 18)} ${t}</b><br><span class="muted">${d}</span></span><span>${icon("back", 18)}</span></button>`).join("")}
  </div></div>`;
  $$("[data-settings-card]").forEach(b => b.onclick = () => goTo(b.dataset.settingsCard));
}
