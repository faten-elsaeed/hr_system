// بطاقة مراقبة الأخطاء في «مديرو النظام والصلاحيات» (للمدير فقط):
// آخر الأخطاء المجمّعة ببصمتها مع pagination خادمي، وعدّادات 24 ساعة/7 أيام،
// وحالة مراجعة، وإعداد بريد التنبيه اليومي ومشغّله. تتدهور بلطف مع خادم قديم.
import { state } from "../core/state.js?v=44";
import { api } from "../core/api-client.js?v=44";
import { apiMode } from "../core/config.js?v=44";
import { saveRow } from "../core/repository.js?v=44";
import { getSettingRaw } from "../domain/settings.js?v=44";
import { $, $$, esc, uid, today } from "../ui/dom.js?v=44";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=44";
import { icon } from "../ui/icons.js?v=44";
import { pagerHtml, currentPage, pageSize } from "../ui/pagination.js?v=44";

export function errorLogSummaryText(summary) {
  if (!summary) return "سجل الأخطاء غير متاح بعد — حدّث سكريبت الخادم أولًا.";
  const parts = [
    `آخر 24 ساعة: ${summary.last24_groups} مجموعة خطأ (${summary.last24_count} مرة)`,
    `آخر 7 أيام: ${summary.last7d_groups} مجموعة (${summary.last7d_count} مرة)`,
    `غير مراجعة: ${summary.unreviewed}`
  ];
  parts.push(summary.digest_trigger_installed
    ? "ملخص البريد اليومي مفعّل (8 صباحًا بتوقيت الرياض، ولا يُرسل عند صفر أخطاء)."
    : "ملخص البريد اليومي غير مفعّل بعد.");
  if (!summary.alert_email) parts.push("بريد التنبيه غير مضبوط بعد.");
  if (summary.last_digest_at) parts.push("آخر ملخص أُرسل: " + summary.last_digest_at + ".");
  return parts.join(" • ");
}

function severityBadge(sev) {
  const cls = sev === "عالية" ? "red" : sev === "متوسطة" ? "gold" : "blue";
  return `<span class="badge ${cls}">${esc(sev || "متوسطة")}</span>`;
}

export function errorLogCardHtml(res) {
  const summary = res && res.summary ? res.summary : null;
  const rows = res && Array.isArray(res.rows) ? res.rows : [];
  const email = (summary && summary.alert_email) || getSettingRaw("error_alert_email") || "";
  const table = !res
    ? `<div class="empty"><p>تعذر تحميل سجل الأخطاء الآن (قد يحتاج سكريبت الخادم تحديثًا).</p><button class="btn primary" id="errorLogRetry">إعادة المحاولة</button></div>`
    : rows.length
      ? `<div class="table-wrap"><table><thead><tr><th>آخر ظهور</th><th>المصدر</th><th>الخطأ</th><th>السياق</th><th>المستخدم</th><th>مرات</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td>${esc(r.last_seen_at || "")}</td><td>${esc(r.source || "")} ${severityBadge(r.severity)}</td><td>${esc(String(r.message || "").slice(0, 160))}</td><td dir="ltr">${esc(r.context || "")}</td><td>${esc(r.username || "—")}${r.role ? " (" + esc(r.role) + ")" : ""}</td><td>${esc(r.count || 1)}</td><td>${r.status === "تمت مراجعته" ? '<span class="badge">تمت مراجعته</span>' : '<span class="badge gold">جديد</span>'}</td><td>${r.status === "تمت مراجعته" ? `<span class="muted">${esc(r.reviewed_by || "")}</span>` : `<button class="btn small" data-error-review="${esc(r.id)}">تمت مراجعته</button>`}</td></tr>`).join("")}
        </tbody></table></div>${pagerHtml("error-log", res.total)}`
      : `<div class="empty">لا أخطاء مسجلة بعد. هذا جيد.</div>`;
  return `<div class="card" style="margin-bottom:1rem"><h3>${icon("alerts", 20)} مراقبة الأخطاء والتنبيه</h3>
  <p class="muted">لمدير النظام فقط: أخطاء الواجهة والخادم تُسجَّل تلقائيًا مجمّعة ببصمتها (نفس الخطأ المتكرر بعدّاد وآخر ظهور)، بلا كلمات مرور أو توكنز أو بيانات شخصية زائدة. ملخص يومي بالبريد عند وجود أخطاء جديدة فقط.</p>
  <p class="muted" id="errorLogSummary">${esc(errorLogSummaryText(summary))}</p>
  ${table}
  <div class="form-grid" style="margin-top:.7rem"><label>بريد تنبيه الأخطاء (للمدير)<input id="errorAlertEmail" dir="ltr" type="email" placeholder="admin@example.com" value="${esc(email)}"></label>
  <div><button class="btn primary" id="saveErrorEmail" style="margin-top:1.35rem">حفظ بريد التنبيه</button></div></div>
  <div class="toolbar" style="margin-top:.6rem"><button class="btn" id="errorDigestTriggerBtn">${icon("check", 16)} تفعيل ملخص البريد اليومي</button><button class="btn" id="errorDigestNowBtn">${icon("mail", 16)} إرسال ملخص الآن للتجربة</button></div></div>`;
}

export async function fetchErrorLog() {
  if (!apiMode()) return null;
  try {
    return await api("adminErrorLog", {
      page: currentPage("error-log", Number.MAX_SAFE_INTEGER),
      page_size: pageSize()
    });
  } catch (err) {
    console.warn("error log", err);
    return null;
  }
}

export function bindErrorLog(rerender) {
  const retry = $("#errorLogRetry");
  if (retry) retry.onclick = () => rerender();
  $$("[data-error-review]").forEach(b => {
    b.onclick = guardHandler(() => withBusy(b, async () => {
      await api("adminErrorReview", { id: b.dataset.errorReview });
      toast("تم تعليم الخطأ كمراجَع");
      rerender();
    }));
  });
  const saveEmail = $("#saveErrorEmail");
  if (saveEmail) saveEmail.onclick = guardHandler(() => withBusy(saveEmail, async () => {
    const value = $("#errorAlertEmail").value.trim();
    if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) { toast("اكتب بريدًا إلكترونيًا صحيحًا"); return; }
    const old = (state.data.settings || []).find(x => x.key === "error_alert_email");
    await saveRow("settings", { id: old?.id || uid("set"), key: "error_alert_email", value, effective_from: today(), description: "بريد تنبيه أخطاء النظام اليومي للمدير" }, false);
    toast(value ? "تم حفظ بريد تنبيه الأخطاء" : "تم مسح بريد تنبيه الأخطاء");
    rerender();
  }));
  const trig = $("#errorDigestTriggerBtn");
  if (trig) trig.onclick = guardHandler(() => withBusy(trig, async () => {
    const out = await api("adminErrorDigestInstallTrigger", {});
    toast(out.already ? "ملخص البريد اليومي مفعّل من قبل" : "تم تفعيل ملخص البريد اليومي (8 صباحًا)");
    rerender();
  }));
  const nowBtn = $("#errorDigestNowBtn");
  if (nowBtn) nowBtn.onclick = guardHandler(() => withBusy(nowBtn, async () => {
    const out = await api("adminErrorDigestNow", {});
    toast(out.sent ? `أُرسل ملخص الأخطاء إلى ${out.to} (${out.groups} مجموعة)` : (out.reason || "لا أخطاء جديدة لإرسالها"));
    rerender();
  }));
}
