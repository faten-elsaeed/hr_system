// مخزن بيانات بتحميل عند الطلب: حالة لكل مجموعة، طلب مجمّع واحد لكل دفعة،
// منع تكرار الطلبات المتزامنة، كاش حتى الإبطال، وتوافق رجعي مع خادم قديم
// لا يعرف action=collections (يرجع إلى bootstrap مرة واحدة في الجلسة).
// state.data يظل مرآة للمجموعات المحمّلة حتى تقرأ الشاشات كما كانت.
//
// حماية الجلسة: epoch يزيد عند كل reset (خروج/انتهاء جلسة/بدء دخول جديد)،
// وأي رد من جيل قديم يُهمل كليًا فلا يلوث كاش المستخدم التالي.
// إبطال مجموعة أثناء تحميلها يعلّمها dirty فتُعاد بعد استقرار الطلب،
// وحفظ/حذف أثناء التحميل يُحفظ كعملية معلّقة تُطبَّق فوق الرد حتى لا يختفي.
import { COLLECTION_KEYS } from "../domain/modules-registry.js?v=48";
import { ALERT_BUNDLE } from "../domain/alerts.js?v=48";
import { state } from "./state.js?v=48";
import { api } from "./api-client.js?v=48";
import { apiMode } from "./config.js?v=48";
import { sameId } from "./validation.js?v=48";

export function createDataStore({ apiFn = api, isApiMode = apiMode } = {}) {
  const entries = new Map(); // key -> {status, rows, promise, error, dirty, pendingOps}
  let counts = {};           // عدّادات من الخادم لمجموعات لم تُحمّل بعد
  let alertCount = null;
  let mailCount = null;     // عدّاد بريد غير مقروء من الخادم
  let countsRequested = false;
  let legacyMode = false;
  let legacyPromise = null;
  let batch = null;          // {keys:Set, promise, resolve, reject, epoch}
  let epoch = 0;             // جيل الجلسة الحالي
  // pagination خادمي حقيقي: صفحة واحدة تُطلب وتُخزَّن، لا المجموعة كاملة.
  const pageCache = new Map(); // مفتاح استعلام -> نتيجة صفحة مزورة فقط
  const pageSeq = new Map();   // آخر طلب لكل مجموعة: الردود القديمة تُهمل
  let serverPaged = null;      // null=غير معروف، true=خادم جديد، false=fallback انتقالي
  let summaryCache = null;
  let summaryPromise = null;
  // إلغاء فعلي لقراءات القسم: نطاق تنقّل واحد + متحكم لكل خانة عرض (slot).
  // مغادرة القسم تُلغي النطاق والخانات والدفعة غير المحمية؛ طلب أحدث لنفس
  // الخانة (بحث/فلتر/صفحة) يلغي سابقه. المحمي (background: تصدير صريح،
  // قراءة قبل كتابة، ملخص مشترك مع شارة الشريط العلوي) لا يُلغى أبدًا،
  // وحارس stale per-slot يبقى طبقة أمان فوق الإلغاء.
  let navController = typeof AbortController !== "undefined" ? new AbortController() : null;
  const slotControllers = new Map(); // seqKey -> AbortController
  let activeBatch = null;            // دفعة بدأ جلبها فعلًا (batch تُصفَّر عند البدء)

  function beginNavigation() {
    if (navController) navController.abort();
    navController = typeof AbortController !== "undefined" ? new AbortController() : null;
    for (const c of slotControllers.values()) c.abort();
    slotControllers.clear();
    for (const b of [batch, activeBatch]) {
      if (b && !b.protected && b.controller) b.controller.abort();
    }
  }

  const entry = key => {
    if (!entries.has(key)) {
      entries.set(key, { status: "idle", rows: null, promise: null, error: null, dirty: false, pendingOps: [] });
    }
    return entries.get(key);
  };

  function applyPendingOps(key) {
    const e = entry(key);
    if (!e.pendingOps.length || !Array.isArray(e.rows)) return;
    for (const op of e.pendingOps) {
      if (op.type === "upsert") {
        const i = e.rows.findIndex(r => sameId(r.id, op.row.id));
        if (i >= 0) e.rows[i] = op.row;
        else e.rows.unshift(op.row);
      } else if (op.type === "remove") {
        e.rows = e.rows.filter(r => !sameId(r.id, op.id));
      }
    }
    e.pendingOps = [];
    state.data[key] = e.rows;
    counts[key] = e.rows.length;
  }

  function setRows(key, rows) {
    const e = entry(key);
    e.status = "ready";
    e.full = true;
    e.rows = Array.isArray(rows) ? rows : [];
    e.promise = null;
    e.error = null;
    state.data[key] = e.rows;
    counts[key] = e.rows.length;
    applyPendingOps(key); // حفظ/حذف حدث أثناء التحميل لا يختفي تحت الرد
    return e.rows;
  }

  function seedAll(data, meta = {}) {
    if (data && typeof data === "object") {
      for (const key of COLLECTION_KEYS) {
        if (Array.isArray(data[key])) setRows(key, data[key]);
      }
    }
    if (meta.counts && typeof meta.counts === "object") counts = { ...counts, ...meta.counts };
    if (typeof meta.alertCount === "number") alertCount = meta.alertCount;
    if (typeof meta.mailCount === "number") mailCount = meta.mailCount;
    if (meta.counts || typeof meta.alertCount === "number") countsRequested = true;
  }

  async function legacyBootstrap(epochAtStart) {
    if (!legacyPromise) {
      legacyPromise = (async () => {
        const boot = await apiFn("bootstrap", {});
        if (epochAtStart !== epoch) return {}; // رد جيل قديم: يُهمل
        const data = (boot && boot.data && typeof boot.data === "object") ? boot.data : (boot || {});
        seedAll(data);
        // مجموعات لم يرجعها الخادم = لا صلاحية لها: علّمها محمّلة فارغة.
        for (const key of COLLECTION_KEYS) if (entry(key).status !== "ready") setRows(key, []);
        legacyMode = true;
        countsRequested = true;
        return data;
      })();
      legacyPromise.catch(() => { legacyPromise = null; }); // اسمح بإعادة المحاولة عند فشل مؤقت
    }
    return legacyPromise;
  }

  async function flushBatch(current) {
    if (batch === current) batch = null;
    activeBatch = current;
    let keys = [...current.keys];
    // حلقة dirty: إبطال أثناء التحميل يعني أن الرد قد يسبق التغيير،
    // فتُعاد المجموعات المعلّمة مرة أخرى قبل إيقاظ المنتظرين.
    for (;;) {
      if (current.epoch !== epoch) { current.resolve(); return; } // جيل قديم: لا طلب ولا لمس كاش
      try {
        const payload = { collections: keys };
        if (!countsRequested) payload.with_counts = true;
        const res = await apiFn("collections", payload,
          current.protected ? { background: true } : { signal: current.controller?.signal });
        if (current.epoch !== epoch) { current.resolve(); return; }
        if (!res || typeof res !== "object" || !res.data || typeof res.data !== "object") {
          throw new Error("رد غير مفهوم من الخادم، حدّث الصفحة وحاول مرة أخرى");
        }
        countsRequested = true;
        if (res.counts && typeof res.counts === "object") counts = { ...counts, ...res.counts };
        if (typeof res.alert_count === "number") alertCount = res.alert_count;
        if (typeof res.mail_unread_count === "number") mailCount = res.mail_unread_count;
        if (Array.isArray(res.unknown_collections) && res.unknown_collections.length) {
          console.warn("collections: مجموعات غير معروفة للخادم وتُخطّيت", res.unknown_collections);
        }
        if (Array.isArray(res.denied_collections) && res.denied_collections.length) {
          console.warn("collections: مجموعات بلا صلاحية وتُخطّيت", res.denied_collections);
        }
        for (const key of keys) setRows(key, Array.isArray(res.data[key]) ? res.data[key] : []);
        for (const [key, rows] of Object.entries(res.data)) {
          if (COLLECTION_KEYS.includes(key) && Array.isArray(rows) && entry(key).status !== "ready") setRows(key, rows);
        }
      } catch (err) {
        if (current.epoch !== epoch) { current.resolve(); return; }
        if (err && err.kind === "aborted") {
          // إلغاء تنقّل: ليست خطأ؛ المجموعات تعود idle لتُطلب عند الحاجة،
          // والمنتظر القديم يُوقَظ بصمت وحارس التنقّل في الموجّه يرمي عرضه.
          for (const key of keys) {
            const e = entry(key);
            if (e.status === "loading") { e.status = "idle"; e.error = null; e.promise = null; e.dirty = false; }
          }
          current.resolve();
          return;
        }
        if (err && err.kind === "unknown_action" && !legacyMode) {
          try {
            await legacyBootstrap(current.epoch);
            if (current.epoch !== epoch) { current.resolve(); return; }
            keys.forEach(k => { entry(k).dirty = false; });
            current.resolve();
            return;
          } catch (legacyErr) {
            if (current.epoch !== epoch) { current.resolve(); return; }
            err = legacyErr;
          }
        }
        for (const key of keys) {
          const e = entry(key);
          if (e.status === "loading") { e.status = "error"; e.error = err; e.promise = null; e.dirty = false; }
        }
        current.reject(err);
        return;
      }
      const dirtyKeys = keys.filter(k => entry(k).dirty);
      if (!dirtyKeys.length) { current.resolve(); return; }
      dirtyKeys.forEach(k => { entry(k).dirty = false; entry(k).status = "loading"; entry(k).promise = current.promise; });
      keys = dirtyKeys;
    }
  }

  function scheduleFetch(keys, background = false) {
    if (batch && batch.controller && batch.controller.signal.aborted) batch = null; // دفعة ملغاة لا يُنضم إليها
    if (!batch) {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      batch = { keys: new Set(), promise, resolve, reject, epoch,
        controller: typeof AbortController !== "undefined" ? new AbortController() : null,
        protected: background };
      const current = batch;
      queueMicrotask(() => flushBatch(current));
    }
    if (background) batch.protected = true; // منتظر محمي واحد يحمي الدفعة كلها
    keys.forEach(k => {
      batch.keys.add(k);
      const e = entry(k);
      e.status = "loading";
      e.error = null;
      e.promise = batch.promise;
    });
    return batch.promise;
  }

  // يضمن تحميل المجموعات المطلوبة فقط؛ المحمّل لا يُطلب ثانية.
  // background=true لقراءة قبل كتابة/خلفية مقصودة: لا تُلغى بالتنقل،
  // وإن انضمت لدفعة أُلغيت قبلها تُعاد حتى تصل البيانات فعلًا.
  async function ensureCollections(keys, { background = false } = {}) {
    const wanted = [...new Set((keys || []).filter(k => COLLECTION_KEYS.includes(k)))];
    if (!wanted.length) return;
    if (!isApiMode()) { // تجريبي: كل شيء محلي ومحمّل من البذرة
      wanted.forEach(k => { if (entry(k).status !== "ready") setRows(k, state.data[k] || []); });
      return;
    }
    for (let round = 0; round < 3; round++) {
      const waits = [];
      const toFetch = [];
      for (const key of wanted) {
        const e = entry(key);
        if (e.status === "ready") continue;
        if (e.status === "loading" && e.promise) waits.push(e.promise);
        else toFetch.push(key);
      }
      if (toFetch.length) waits.push(scheduleFetch(toFetch, background));
      if (!waits.length) return;
      await Promise.all(waits);
      if (!background) return; // ملغي بالتنقل: لا إعادة لقسم غادره المستخدم
      if (wanted.every(k => entry(k).status === "ready")) return;
      // محمي انضم لدفعة ملغاة: أعد الجلب بدل المضي ببيانات ناقصة قبل كتابة.
    }
  }

  function invalidateAlertCount() {
    alertCount = null; mailCount = null;
    countsRequested = false; // الطلب التالي يطلب عدّادات وعدّاد تنبيهات جديدين
  }

  function invalidate(keys) {
    const list = keys || [];
    for (const cacheKey of [...pageCache.keys()]) {
      if (list.includes(cacheKey.split("|")[0])) pageCache.delete(cacheKey);
    }
    if (list.length) summaryCache = null;
    list.forEach(key => {
      const e = entry(key);
      if (e.status === "loading") e.dirty = true; // تُعاد بعد استقرار الطلب الجاري
      else if (e.status === "ready" || e.status === "error") { e.status = "idle"; e.promise = null; e.error = null; }
    });
    // أي تغيير في حزمة التنبيهات يجعل عدّاد الخادم قديمًا.
    if (list.some(k => k === "alerts" || ALERT_BUNDLE.includes(k))) invalidateAlertCount();
  }

  // كل كتابة على الخادم تضيف سجل تدقيق؛ النسخة المحمّلة تصبح قديمة فورًا.
  function invalidateAudit() {
    invalidate(["audit"]);
  }

  async function refreshCollections(keys, opts = {}) {
    invalidate(keys);
    await ensureCollections(keys, opts);
  }

  // تحديث محلي بعد حفظ ناجح دون إعادة جلب. مجموعة غير محمّلة: عدّاد فقط،
  // وأثناء التحميل عملية معلّقة تُطبَّق فوق الرد القادم.
  function upsertLocal(key, row, { isNew = false } = {}) {
    for (const ck of [...pageCache.keys()]) if (ck.split("|")[0] === key) pageCache.delete(ck);
    summaryCache = null;
    const e = entry(key);
    if (e.status === "loading") {
      e.pendingOps.push({ type: "upsert", row });
      return row;
    }
    if (e.status !== "ready") {
      if (typeof counts[key] === "number" && isNew) counts[key] += 1;
      if (Array.isArray(state.data[key])) { // تجريبي/بذرة: حدّث المرآة أيضًا
        const i = state.data[key].findIndex(r => sameId(r.id, row.id));
        if (i >= 0) state.data[key][i] = row;
        else state.data[key].unshift(row);
      }
      return row;
    }
    const i = e.rows.findIndex(r => sameId(r.id, row.id));
    if (i >= 0) e.rows[i] = row;
    else e.rows.unshift(row);
    state.data[key] = e.rows;
    counts[key] = e.rows.length;
    return row;
  }

  function removeLocal(key, id) {
    for (const ck of [...pageCache.keys()]) if (ck.split("|")[0] === key) pageCache.delete(ck);
    summaryCache = null;
    const e = entry(key);
    if (e.status === "loading") {
      e.pendingOps.push({ type: "remove", id });
      return;
    }
    if (e.status !== "ready") {
      if (typeof counts[key] === "number" && counts[key] > 0) counts[key] -= 1;
      if (Array.isArray(state.data[key])) state.data[key] = state.data[key].filter(r => !sameId(r.id, id));
      return;
    }
    e.rows = e.rows.filter(r => !sameId(r.id, id));
    state.data[key] = e.rows;
    counts[key] = e.rows.length;
  }

  function reset() {
    beginNavigation(); // قراءات الجلسة السابقة تُلغى فعليًا، لا تُهمل فقط
    epoch += 1; // أي رد في الطريق من الجلسة السابقة يُهمل عند وصوله
    entries.clear();
    counts = {};
    alertCount = null; mailCount = null;
    countsRequested = false;
    legacyMode = false;
    legacyPromise = null;
    batch = null;
    pageCache.clear();
    pageSeq.clear();
    serverPaged = null;
    summaryCache = null;
    summaryPromise = null;
    state.data = {};
  }


  // تطبيق الاستعلام محليًا: للوضع التجريبي وللـ fallback الانتقالي فقط
  // (خادم قديم لم يُنشر تحديثه بعد) — ليس المسار الطبيعي.
  function applyLocalQuery(all, query = {}) {
    let rows = [...(all || [])];
    const facets = { status: [...new Set(rows.map(r => r.status || r.employment_status).filter(Boolean))] };
    for (const [k, v] of Object.entries(query.filters || {})) {
      if (v === "" || v === null || v === undefined) continue;
      const val = r => String(k === "status" ? (r.status || r.employment_status || "") : (r[k] ?? ""));
      if (v && typeof v === "object" && !Array.isArray(v)) {
        if (v.ne !== undefined) rows = rows.filter(r => val(r) !== String(v.ne));
        else if (Array.isArray(v.in)) rows = rows.filter(r => v.in.map(String).includes(val(r)));
      } else rows = rows.filter(r => val(r) === String(v));
    }
    const q = String(query.search || "").trim().toLowerCase();
    if (q) rows = rows.filter(r => Object.values(r).some(v => String(v ?? "").toLowerCase().includes(q)));
    if (query.sort?.field) {
      const f = query.sort.field, dir = query.sort.dir === "desc" ? -1 : 1;
      rows = rows.map((r, i) => [r, i]).sort((a, b) => {
        const av = a[0][f], bv = b[0][f];
        const cmp = (av !== "" && bv !== "" && av != null && bv != null && !isNaN(Number(av)) && !isNaN(Number(bv)))
          ? Number(av) - Number(bv)
          : String(av ?? "").localeCompare(String(bv ?? ""), "ar");
        return cmp ? cmp * dir : a[1] - b[1];
      }).map(x => x[0]);
    }
    const total = rows.length;
    if (query.export_all) return { rows, total, pages: 1, page: 1, page_size: total, facets };
    const size = Math.min(200, Math.max(1, Math.floor(Number(query.page_size)) || 25));
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page)) || 1));
    return { rows: rows.slice((page - 1) * size, page * size), total, pages, page, page_size: size, facets };
  }

  // طلب صفحة واحدة من الخادم (بحث/فلتر/ترتيب خادميًا). الرد الأقدم من
  // طلب أحدث لنفس خانة العرض (slot) يُهمل (stale) حتى لا يطغى على
  // التنقل السريع؛ أما الاستعلامات المختلفة المتوازية لنفس المجموعة
  // (قائمة + عدّادات KPI مثلًا) فكلها صالحة ولا تُلغي بعضها — كان
  // التسلسل لكل مجموعة يجعل قائمة «مديرو النظام» تُهمل دائمًا لأن
  // عدّاديها يطلبان users بالتوازي معها.
  // opts.background: طلب صريح/محمي لا يُلغى بالتنقل (تصدير).
  // opts.throwOnAbort: lookup يُرمى ملغيًا حتى لا يكتب المنادي فراغًا فوق بياناته.
  async function fetchPage(key, query = {}, opts = {}) {
    const { slot, ...serverQuery } = query;
    query = serverQuery;
    const cacheKey = key + "|" + JSON.stringify(query);
    const seqKey = key + "|" + (slot || cacheKey);
    const seq = (pageSeq.get(seqKey) || 0) + 1;
    pageSeq.set(seqKey, seq);
    const epochAtStart = epoch;
    // طلب أحدث لنفس الخانة يلغي السابق فعليًا (حتى لو ردّه من الكاش)،
    // وبلا خانة يرتبط الطلب بنطاق التنقل الحالي فيُلغى بمغادرة القسم.
    let slotController = null;
    if (slot && !opts.background && typeof AbortController !== "undefined") {
      const prev = slotControllers.get(seqKey);
      if (prev) prev.abort();
      slotController = new AbortController();
      slotControllers.set(seqKey, slotController);
    }
    const signal = opts.background ? null
      : (slotController ? slotController.signal : navController?.signal);
    const staleResult = { stale: true, rows: [], total: 0, pages: 1, page: 1, page_size: query.page_size || 25, facets: { status: [] } };
    try {
    if (!query.export_all && pageCache.has(cacheKey)) return pageCache.get(cacheKey);
    let result;
    if (!isApiMode()) {
      result = { ...applyLocalQuery(state.data[key] || [], query), serverPaged: false, demo: true };
    } else if (serverPaged === false || legacyMode) {
      // fallback انتقالي فقط: الخادم الحي أقدم من عقد الاستعلام، فنجلب
      // المجموعة مرة ونقطّع محليًا حتى يُنشر السكريبت الجديد.
      await ensureCollections([key], { background: !!opts.background });
      if (signal && signal.aborted) {
        if (opts.throwOnAbort) { const e = new Error("أُلغي الطلب لتجاوز تنقّل أحدث"); e.kind = "aborted"; throw e; }
        return staleResult;
      }
      result = { ...applyLocalQuery(entry(key).rows || [], query), serverPaged: false, fallback: true };
    } else {
      try {
        const payload = { collections: [key], queries: { [key]: query } };
        if (!countsRequested) payload.with_counts = true;
        const res = await apiFn("collections", payload, opts.background ? { background: true } : { signal });
        if (epochAtStart !== epoch) return { stale: true, rows: [], total: 0, pages: 1, page: 1 };
        if (!res || typeof res !== "object" || !res.data) throw new Error("رد غير مفهوم من الخادم، حدّث الصفحة وحاول مرة أخرى");
        countsRequested = true;
        if (res.counts) counts = { ...counts, ...res.counts };
        if (typeof res.alert_count === "number") alertCount = res.alert_count;
        if (typeof res.mail_unread_count === "number") mailCount = res.mail_unread_count;
        const meta = res.pagination && res.pagination[key];
        if (meta && meta.server_paged) {
          serverPaged = true;
          result = { rows: res.data[key] || [], total: meta.total, pages: meta.pages, page: meta.page, page_size: meta.page_size, facets: meta.facets || { status: [] }, serverPaged: true };
          if (slot) state.data[key] = result.rows; // مرآة صفحة العرض فقط للتعديل/الحذف — عدّادات KPI لا تطغى عليها
        } else {
          // خادم قديم تجاهل الاستعلام وأرجع الكل: fallback انتقالي موثّق.
          serverPaged = false;
          setRows(key, res.data[key] || []);
          result = { ...applyLocalQuery(entry(key).rows || [], query), serverPaged: false, fallback: true };
        }
      } catch (err) {
        if (err && err.kind === "aborted") {
          if (opts.throwOnAbort) throw err;
          return staleResult; // ملغي: لا خطأ ولا عرض، وحارس stale يكمل
        }
        if (err && err.kind === "unknown_action" && !legacyMode) {
          serverPaged = false;
          await legacyBootstrap(epochAtStart);
          result = { ...applyLocalQuery(entry(key).rows || [], query), serverPaged: false, fallback: true };
        } else throw err;
      }
    }
    if (seq !== pageSeq.get(seqKey) || epochAtStart !== epoch || (signal && signal.aborted)) {
      return { ...result, stale: true };
    }
    if (!query.export_all) pageCache.set(cacheKey, result);
    return result;
    } finally {
      if (slotController && slotControllers.get(seqKey) === slotController) slotControllers.delete(seqKey);
    }
  }

  // كل النتائج المفلترة عند طلب صريح فقط (تصدير/طباعة): محمية من إلغاء
  // التنقل لأن المستخدم طلب ملفًا/طباعة، لا عرض قسم عابر.
  async function fetchAllFiltered(key, query = {}) {
    const res = await fetchPage(key, { ...query, export_all: true, page: 1 }, { background: true });
    return res.rows || [];
  }

  // قائمة اختيار خفيفة بحقول محددة فقط (اسم الموظف ورقمه مثلًا): قراءة
  // قسم تُلغى بالتنقل، وتُرمى ملغية حتى لا تُفرغ بيانات المنادي.
  async function fetchLookup(key, fields) {
    const res = await fetchPage(key, { export_all: true, fields, sort: { field: "name_ar", dir: "asc" } }, { throwOnAbort: true });
    return res.rows || [];
  }

  // ملخص لوحة المعلومات محسوب خادميًا؛ null يعني خادمًا قديمًا (fallback).
  // محمي من إلغاء التنقل: مشترك بين اللوحة وشارة تنبيهات الشريط العلوي بالخلفية.
  async function fetchSummary() {
    if (summaryCache) return summaryCache;
    if (summaryPromise) return summaryPromise;
    summaryPromise = fetchSummaryInner().finally(() => { summaryPromise = null; });
    return summaryPromise;
  }
  async function fetchSummaryInner() {
    if (!isApiMode() || serverPaged === false || legacyMode) return null;
    try {
      const payload = { collections: [], summary: true };
      if (!countsRequested) payload.with_counts = true;
      const res = await apiFn("collections", payload, { background: true });
      countsRequested = true;
      if (res && res.counts) counts = { ...counts, ...res.counts };
      if (res && typeof res.alert_count === "number") alertCount = res.alert_count;
      if (res && typeof res.mail_unread_count === "number") mailCount = res.mail_unread_count;
      if (res && res.summary) { serverPaged = true; summaryCache = res.summary; return summaryCache; }
      serverPaged = false;
      return null;
    } catch (err) {
      if (err && err.kind === "unknown_action") { serverPaged = false; return null; }
      throw err;
    }
  }

  return {
    beginNavigation,
    ensureCollections,
    fetchPage,
    fetchAllFiltered,
    fetchLookup,
    fetchSummary,
    applyLocalQuery,
    isServerPaged: () => serverPaged,
    invalidate,
    invalidateAlertCount,
    invalidateAudit,
    refreshCollections,
    setRows,
    seedAll,
    upsertLocal,
    removeLocal,
    reset,
    epoch: () => epoch,
    isReady: key => entry(key).status === "ready",
    allReady: keys => (keys || []).every(k => !COLLECTION_KEYS.includes(k) || entry(k).status === "ready"),
    statusOf: key => entry(key).status,
    rows: key => entry(key).rows || [],
    countFor: key => entry(key).status === "ready" && entry(key).full ? entry(key).rows.length
      : (typeof counts[key] === "number" ? counts[key]
        : (entry(key).status === "ready" ? entry(key).rows.length : null)),
    alertCount: () => alertCount,
    mailCount: () => mailCount,
    setMailCount: n => { mailCount = n; },
    setCounts: (c, a) => seedAll(null, { counts: c, alertCount: a }),
    isLegacyMode: () => legacyMode
  };
}

export const dataStore = createDataStore();
export const ensureCollections = (keys, opts) => dataStore.ensureCollections(keys, opts);
export const invalidateCollections = keys => dataStore.invalidate(keys);
export const refreshCollections = (keys, opts) => dataStore.refreshCollections(keys, opts);
