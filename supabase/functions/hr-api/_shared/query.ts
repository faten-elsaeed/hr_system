// In-memory query with the exact contract of the Apps Script queryRows_.
// Used for small/special collections (settings, audit, error log); the big
// collections go through the SQL RPC with the same semantics.
import type { Row } from "./permissions.ts";

export interface QueryReq {
  page?: number; page_size?: number; search?: string;
  filters?: Record<string, unknown>;
  sort?: { field?: string; dir?: string };
  fields?: string[]; export_all?: boolean;
}
export interface QueryResult {
  rows: Row[]; total: number; page: number; pages: number; page_size: number;
  facets: { status: string[] }; export_all?: boolean;
}

const FIELD_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function queryRows(all: Row[], req: QueryReq): QueryResult {
  req = req && typeof req === "object" ? req : {};
  const facets = { status: [...new Set(all.map((r) => String(r.status || r.employment_status || "")).filter(Boolean))] };
  let rows = all.slice();
  const filters = req.filters && typeof req.filters === "object" ? req.filters : {};
  Object.keys(filters).forEach((k) => {
    if (!FIELD_RE.test(k)) return;
    const v = filters[k];
    if (v === "" || v === null || v === undefined) return;
    const val = (r: Row) => k === "status"
      ? String(r.status || r.employment_status || "")
      : String(r[k] ?? "");
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      if (o.ne !== undefined) rows = rows.filter((r) => val(r) !== String(o.ne));
      else if (Array.isArray(o.in)) rows = rows.filter((r) => (o.in as unknown[]).map(String).includes(val(r)));
      return;
    }
    rows = rows.filter((r) => val(r) === String(v));
  });
  const q = String(req.search || "").trim().toLowerCase();
  if (q) {
    rows = rows.filter((r) => Object.keys(r).some((k) =>
      String(r[k] ?? "").toLowerCase().includes(q)));
  }
  const sort = req.sort && typeof req.sort === "object" ? req.sort : null;
  if (sort && FIELD_RE.test(String(sort.field || ""))) {
    const f = String(sort.field), dir = sort.dir === "desc" ? -1 : 1;
    rows = rows.map((r, i) => [r, i] as [Row, number]).sort((a, b) => {
      const av = a[0][f], bv = b[0][f];
      const an = Number(av), bn = Number(bv);
      let cmp: number;
      if (av !== "" && bv !== "" && av != null && bv != null && !isNaN(an) && !isNaN(bn)) cmp = an - bn;
      else cmp = String(av ?? "").localeCompare(String(bv ?? ""), "ar");
      return cmp ? cmp * dir : a[1] - b[1];
    }).map((x) => x[0]);
  }
  const total = rows.length;
  const project = (list: Row[]): Row[] => {
    if (!Array.isArray(req.fields) || !req.fields.length) return list;
    const fs = req.fields.filter((f) => FIELD_RE.test(String(f)));
    return list.map((r) => {
      const o: Row = { id: r.id };
      fs.forEach((f) => { o[f] = r[f]; });
      return o;
    });
  };
  if (req.export_all === true) {
    return { rows: project(rows.slice(0, 10000)), total, pages: 1, page: 1,
      page_size: Math.min(total, 10000), facets, export_all: true };
  }
  const size = Math.min(200, Math.max(1, Math.floor(Number(req.page_size)) || 25));
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(req.page)) || 1));
  return { rows: project(rows.slice((page - 1) * size, page * size)),
    total, pages, page, page_size: size, facets };
}

export function daysUntil(due: unknown, todayStr: string): number {
  if (!due) return 9999;
  const d = new Date(String(due).slice(0, 10) + "T00:00:00Z");
  if (isNaN(d.getTime())) return 9999;
  const t = new Date(todayStr + "T00:00:00Z");
  return Math.ceil((d.getTime() - t.getTime()) / 86400000);
}
