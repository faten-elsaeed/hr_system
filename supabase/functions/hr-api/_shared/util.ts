// Shared helpers: Riyadh time formatting (contract parity: the frontend
// expects "yyyy-MM-dd" dates and "yyyy-MM-dd HH:mm:ss" timestamps),
// row cleaning/serialization, ids and random secrets.
import type { Row } from "./permissions.ts";

const TZ = "Asia/Riyadh";
const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});
function parts(d: Date): Record<string, string> {
  const o: Record<string, string> = {};
  fmt.formatToParts(d).forEach((p) => { o[p.type] = p.value; });
  return o;
}
export function today(): string {
  const p = parts(new Date());
  return `${p.year}-${p.month}-${p.day}`;
}
export function now(): string {
  const p = parts(new Date());
  return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}:${p.second}`;
}

// Serialize a DB row to the sheet-era contract: null -> "", timestamps ->
// "yyyy-MM-dd HH:mm:ss" (Riyadh), dates stay "yyyy-MM-dd", secrets removed.
const SECRET_KEYS = new Set(["password_hash", "password_salt", "token_hash"]);
export function clean(row: Row | null | undefined): Row {
  const o: Row = {};
  Object.keys(row || {}).forEach((k) => {
    if (SECRET_KEYS.has(k) || k === "_row") return;
    let v = (row as Row)[k];
    if (v === null || v === undefined) v = "";
    else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) {
      const d = new Date(v);
      if (!isNaN(d.getTime())) {
        const p = parts(d);
        v = `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}:${p.second}`;
      }
    }
    o[k] = v;
  });
  return o;
}

export function newId(prefix: string): string {
  return prefix + "_" + crypto.randomUUID().slice(0, 8);
}

const SECRET_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export function randomSecret(prefix: string, len: number): string {
  let out = prefix || "";
  const target = (prefix || "").length + (len || 12);
  const limit = 256 - (256 % SECRET_CHARS.length);
  while (out.length < target) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    for (const b of bytes) {
      if (out.length >= target) break;
      if (b < limit) out += SECRET_CHARS[b % SECRET_CHARS.length];
    }
  }
  return out;
}
export function tempPassword(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
  return String(100000 + n);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function sha256B64(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  let s = "";
  new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s);
}
