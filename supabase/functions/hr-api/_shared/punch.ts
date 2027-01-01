// بصمة الموقع: حضور/انصراف الموظف لنفسه مع تحقق نطاق فرعه الجغرافي.
// بلا إحداثيات أو فرع بلا إحداثيات: السلوك القديم (قبول) مع وسم «بدون تحقق موقع».
// خارج النطاق: رفض برسالة واضحة + تسجيل المحاولة في attendance_attempts.
import { audit } from "./auth.ts";
import { insert, selectOne, update } from "./db.ts";
import { evaluateGeofence, validCoords } from "./geo.ts";
import type { HrUser, Row } from "./permissions.ts";
import { clean, newId, now, today } from "./util.ts";

const enc = encodeURIComponent;

export async function mobilePunch(user: HrUser, body: Row): Promise<Row> {
  const employeeId = String(user.employee_id || "");
  if (!employeeId) throw new Error("الحساب غير مرتبط بموظف، لا يمكن تسجيل البصمة");
  const kind = String(body.kind || body.type || "in");
  if (kind !== "in" && kind !== "out") throw new Error("نوع البصمة غير معروف");
  const emp = await selectOne("employees",
    `select=id,name_ar,branch_id,branch,deleted_at&id=eq.${enc(employeeId)}`);
  if (!emp || emp.deleted_at) throw new Error("العامل غير موجود");
  const branch = emp.branch_id
    ? await selectOne("branches",
      `select=*&id=eq.${enc(String(emp.branch_id))}&deleted_at=is.null`)
    : null;
  const device = validCoords(body.latitude, body.longitude);
  const verdict = evaluateGeofence(device, branch);
  if (verdict.status === "outside") {
    const reason = `أنت خارج نطاق فرعك (${branch?.name || emp.branch || "الفرع"}): ` +
      `المسافة ${verdict.distance_m} متر والنطاق المسموح ${verdict.radius_m} متر`;
    try {
      await insert("attendance_attempts", {
        id: newId("attm"), employee_id: employeeId,
        attempted_at: new Date().toISOString(), kind,
        latitude: device?.latitude ?? null, longitude: device?.longitude ?? null,
        distance_m: verdict.distance_m, branch_id: branch?.id || null, reason,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
    } catch { /* تسجيل المحاولة لا يعطل رسالة الرفض */ }
    throw new Error(reason + ". اقترب من الفرع ثم أعد المحاولة، أو تواصل مع شؤون العاملين");
  }
  const date = today();
  const time = now().slice(11, 16);
  const existing = await selectOne("attendance",
    `select=*&employee_id=eq.${enc(employeeId)}&date=eq.${date}&deleted_at=is.null&order=created_at.asc`);
  const location = {
    latitude: device?.latitude ?? null, longitude: device?.longitude ?? null,
    distance_m: verdict.distance_m, branch_id: branch?.id || null,
    location_status: verdict.status === "inside" ? "داخل النطاق" : "بدون تحقق موقع",
  };
  let saved: Row;
  if (kind === "in") {
    if (existing?.check_in) throw new Error(`سجلت حضورك اليوم بالفعل الساعة ${existing.check_in}`);
    const row = { check_in: time, source: "موقع", status: "حاضر", ...location,
      updated_at: new Date().toISOString() };
    saved = existing
      ? (await update("attendance", String(existing.id), row)) as Row
      : await insert("attendance", { id: newId("att"), employee_id: employeeId,
        date, absence_type: "لا يوجد", ...row,
        created_at: new Date().toISOString() });
  } else {
    if (!existing?.check_in) throw new Error("لا يوجد حضور مسجل اليوم لتسجيل الانصراف");
    if (existing.check_out) throw new Error(`سجلت انصرافك اليوم بالفعل الساعة ${existing.check_out}`);
    saved = (await update("attendance", String(existing.id),
      { check_out: time, ...location, updated_at: new Date().toISOString() })) as Row;
  }
  await audit(user, kind === "in" ? "بصمة حضور بالموقع" : "بصمة انصراف بالموقع",
    "attendance", String(saved.id),
    `${date} ${time} • ${location.location_status}` +
    (verdict.distance_m !== null ? ` • ${verdict.distance_m}م` : ""));
  return { done: true, kind, date, time,
    branch_name: branch?.name || emp.branch || "",
    distance_m: verdict.distance_m, radius_m: verdict.radius_m,
    location_status: location.location_status, attendance: clean(saved) };
}
