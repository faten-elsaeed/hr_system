// hr-api: single Edge Function implementing the exact action contract the
// frontend already speaks ({action, token, ...} -> {ok, data, error}), so
// switching backends changes only the endpoint in js/config.js.
// Deploy with --no-verify-jwt: auth is the app's own session token, exactly
// like the Apps Script web app; the service_role key never leaves the server.
import { changePassword, login, requireUser, revoke } from "./_shared/auth.ts";
import {
  attendanceSync, deleteUser, duplicateEmployees, fingerprintToken,
  generateEmployeeAccounts, mergeDuplicateEmployees, resetEmployeeAccount,
  resetUserPassword, saveUser, verifyFingerprintToken,
} from "./_shared/admin.ts";
import {
  adminBackup, adminBackupInstallTrigger, adminBackupNow, adminBackupStatus,
  createBackup,
} from "./_shared/backup.ts";
import {
  bootstrap, bootstrapLite, collectionsAction, deleteCollection, employeeDirectory,
  getRolePermissions, loadRolePerms, saveCollection, saveRolePermissions,
  SERVER_VERSION,
} from "./_shared/collections.ts";
import {
  adminErrorDigestInstallTrigger, adminErrorDigestNow, adminErrorLog,
  adminErrorReview, logClientError, logServerError, sendErrorDigest,
} from "./_shared/errors.ts";
import { mobilePunch } from "./_shared/punch.ts";
import { actOnRequest, myPendingApprovals } from "./_shared/approvals.ts";
import { leaveBalance, markBonusInPayroll, markCircularRead } from "./_shared/school.ts";
import { mustChangePassword, type HrUser, type Row } from "./_shared/permissions.ts";
import { now } from "./_shared/util.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hr-cron-secret, x-region",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
function jsonOut(data: unknown, ok = true, error: string | null = null): Response {
  return new Response(JSON.stringify({ ok, data: data ?? null, error }), {
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") {
    return jsonOut({ service: "نظام شؤون العاملين", status: "ok",
      version: SERVER_VERSION, time: now() });
  }
  let action = "";
  let actor: HrUser | null = null;
  try {
    const body = (await req.json().catch(() => ({}))) as Row;
    action = String(body.action || "");

    // Scheduled jobs (pg_cron -> pg_net) authenticate with a shared secret,
    // never with a user session. Not part of the frontend contract.
    if (action === "__cronDailyBackup" || action === "__cronErrorDigest") {
      const secret = Deno.env.get("HR_CRON_SECRET") || "";
      if (!secret || req.headers.get("x-hr-cron-secret") !== secret) {
        throw new Error("إجراء غير معروف");
      }
      if (action === "__cronDailyBackup") {
        return jsonOut(await createBackup("daily", "تلقائي"));
      }
      return jsonOut(await sendErrorDigest(false));
    }

    if (action === "login") return jsonOut(await login(body));
    if (action === "attendanceSync") return jsonOut(await attendanceSync(body));
    if (action === "fingerprintToken" &&
        (body.mode === "verify" || body.verify === true)) {
      return jsonOut(await verifyFingerprintToken(body));
    }
    if (action === "logClientError") return jsonOut(await logClientError(body));

    const user = await requireUser(body.token);
    actor = user;
    await loadRolePerms();
    if (mustChangePassword(user) && action !== "changePassword" && action !== "logout") {
      throw new Error("يجب تغيير كلمة المرور المؤقتة أولًا");
    }
    switch (action) {
      case "logout": await revoke(body.token); return jsonOut({ done: true });
      case "bootstrap": return jsonOut({ data: await bootstrap(user) });
      case "collections": return jsonOut(await collectionsAction(user, body));
      case "bootstrapLite": return jsonOut(await bootstrapLite(user));
      case "save":
        return jsonOut(await saveCollection(user, String(body.collection),
          (body.row as Row) || {}));
      case "delete":
        return jsonOut(await deleteCollection(user, String(body.collection), body.id));
      case "changePassword":
        return jsonOut(await changePassword(user, body, body.token));
      case "saveUser": return jsonOut(await saveUser(user, (body.row as Row) || {}));
      case "deleteUser": return jsonOut(await deleteUser(user, body.id));
      case "resetUserPassword": return jsonOut(await resetUserPassword(user, body));
      case "adminBackup": return jsonOut(await adminBackup(user, body));
      case "adminBackupNow": return jsonOut(await adminBackupNow(user));
      case "adminBackupStatus": return jsonOut(await adminBackupStatus(user));
      case "adminBackupInstallTrigger":
        return jsonOut(await adminBackupInstallTrigger(user));
      case "adminErrorLog": return jsonOut(await adminErrorLog(user, body));
      case "adminErrorReview": return jsonOut(await adminErrorReview(user, body));
      case "adminErrorDigestInstallTrigger":
        return jsonOut(await adminErrorDigestInstallTrigger(user));
      case "adminErrorDigestNow": return jsonOut(await adminErrorDigestNow(user));
      case "duplicateEmployees": return jsonOut(await duplicateEmployees(user));
      case "mergeDuplicateEmployees":
        return jsonOut(await mergeDuplicateEmployees(user, body));
      case "generateEmployeeAccounts":
      case "generateEmployeeAccount":
      case "employeeAccountsGenerate":
        return jsonOut(await generateEmployeeAccounts(body, user));
      case "resetEmployeePin":
      case "resetEmployeeAccount":
      case "resetEmployeeAccounts":
      case "employeeAccountReset":
        return jsonOut(await resetEmployeeAccount(body, user));
      case "fingerprintToken": return jsonOut(await fingerprintToken(body, user));
      case "mobilePunch": return jsonOut(await mobilePunch(user, body));
      case "approveRequest": return jsonOut(await actOnRequest(user, body, "معتمد"));
      case "rejectRequest": return jsonOut(await actOnRequest(user, body, "مرفوض"));
      case "getRolePermissions": return jsonOut(await getRolePermissions(user));
      case "saveRolePermissions": return jsonOut(await saveRolePermissions(user, body));
      case "employeeDirectory": return jsonOut(await employeeDirectory());
      case "myApprovals": return jsonOut(await myPendingApprovals(user));
      case "leaveBalance": return jsonOut(await leaveBalance(user, body));
      case "markCircularRead": return jsonOut(await markCircularRead(user, body));
      case "markBonusInPayroll": return jsonOut(await markBonusInPayroll(user, body));
      default: throw new Error("إجراء غير معروف");
    }
  } catch (err) {
    await logServerError(err, action, actor);
    return jsonOut(null, false, String((err as Error)?.message || err));
  }
});
