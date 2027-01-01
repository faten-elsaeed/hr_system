// Minimal PostgREST client with the service_role key (server-side only).
// No external dependencies: Deno fetch + SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
// which Supabase injects into Edge Functions automatically.
import type { Row } from "./permissions.ts";

const env = (k: string): string =>
  typeof Deno !== "undefined" ? (Deno.env.get(k) || "") : "";
const BASE = env("SUPABASE_URL").replace(/\/$/, "");
const KEY = env("SUPABASE_SERVICE_ROLE_KEY");

async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  if (!BASE || !KEY) throw new Error("إعدادات Supabase غير مكتملة في الخادم");
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      apikey: KEY, Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json", ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data as Row)?.message || (data as Row)?.hint || text || res.status;
    throw new Error(`خطأ قاعدة بيانات: ${String(msg).slice(0, 200)}`);
  }
  return data;
}

const enc = encodeURIComponent;

export async function select(table: string, query = "select=*"): Promise<Row[]> {
  return (await call(`/rest/v1/${table}?${query}`)) as Row[];
}
export async function selectOne(table: string, query: string): Promise<Row | null> {
  const rows = await select(table, query + "&limit=1");
  return rows[0] || null;
}
export async function insert(table: string, row: Row): Promise<Row> {
  const rows = (await call(`/rest/v1/${table}`, {
    method: "POST", body: JSON.stringify(row),
    headers: { Prefer: "return=representation" },
  })) as Row[];
  return rows[0];
}
export async function insertMany(table: string, rows: Row[]): Promise<void> {
  if (!rows.length) return;
  await call(`/rest/v1/${table}`, { method: "POST", body: JSON.stringify(rows) });
}
export async function update(table: string, id: string, patch: Row): Promise<Row | null> {
  const rows = (await call(`/rest/v1/${table}?id=eq.${enc(id)}`, {
    method: "PATCH", body: JSON.stringify(patch),
    headers: { Prefer: "return=representation" },
  })) as Row[];
  return rows[0] || null;
}
export async function updateWhere(table: string, filter: string, patch: Row): Promise<void> {
  await call(`/rest/v1/${table}?${filter}`, {
    method: "PATCH", body: JSON.stringify(patch),
  });
}
export async function upsert(table: string, row: Row): Promise<Row> {
  const rows = (await call(`/rest/v1/${table}?on_conflict=id`, {
    method: "POST", body: JSON.stringify(row),
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
  })) as Row[];
  return rows[0];
}
export async function rpc(fn: string, args: Row): Promise<unknown> {
  return await call(`/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
}

// Private storage bucket for secret-free JSON backups (replaces Drive folder).
export async function storageUpload(bucket: string, path: string, text: string): Promise<number> {
  const res = await fetch(`${BASE}/storage/v1/object/${bucket}/${path}`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json", "x-upsert": "true" },
    body: text,
  });
  if (!res.ok) throw new Error(`فشل رفع النسخة الاحتياطية: ${(await res.text()).slice(0, 200)}`);
  return new TextEncoder().encode(text).length;
}
export async function storageList(bucket: string): Promise<{ name: string }[]> {
  const data = await call(`/storage/v1/object/list/${bucket}`, {
    method: "POST", body: JSON.stringify({ prefix: "", limit: 1000 }),
  });
  return (data as { name: string }[]) || [];
}
export async function storageRemove(bucket: string, names: string[]): Promise<void> {
  if (!names.length) return;
  await call(`/storage/v1/object/${bucket}`, {
    method: "DELETE", body: JSON.stringify({ prefixes: names }),
  });
}
