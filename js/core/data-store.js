// مخزن بيانات بتحميل عند الطلب: حالة لكل مجموعة، طلب مجمّع واحد لكل دفعة،
// منع تكرار الطلبات المتزامنة، كاش حتى الإبطال، وتوافق رجعي مع خادم قديم
// لا يعرف action=collections (يرجع إلى bootstrap مرة واحدة في الجلسة).
// state.data يظل مرآة للمجموعات المحمّلة حتى تقرأ الشاشات كما كانت.
//
// حماية الجلسة: epoch يزيد عند كل reset (خروج/انتهاء جلسة/بدء دخول جديد)،
// وأي رد من جيل قديم يُهمل كليًا فلا يلوث كاش المستخدم التالي.
// إبطال مجموعة أثناء تحميلها يعلّمها dirty فتُعاد بعد استقرار الطلب،
// وحفظ/حذف أثناء التحميل يُحفظ كعملية معلّقة تُطبَّق فوق الرد حتى لا يختفي.
import { COLLECTION_KEYS } from "../domain/modules-registry.js?v=19";
import { ALERT_BUNDLE } from "../domain/alerts.js?v=19";
import { state } from "./state.js?v=19";
import { api } from "./api-client.js?v=19";
import { apiMode } from "./config.js?v=19";
import { sameId } from "./validation.js?v=19";

export function createDataStore({ apiFn = api, isApiMode = apiMode } = {}) {
  const entries = new Map(); // key -> {status, rows, promise, error, dirty, pendingOps}
  let counts = {};           // عدّادات من الخادم لمجموعات لم تُحمّل بعد
  let alertCount = null;     // عدّاد تنبيهات من الخادم (null = غير معروف)
  let countsRequested = false;
  let legacyMode = false;
  let legacyPromise = null;
  let batch = null;          // {keys:Set, promise, resolve, reject, epoch}
  let epoch = 0;             // جيل الجلسة الحالي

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
    let keys = [...current.keys];
    // حلقة dirty: إبطال أثناء التحميل يعني أن الرد قد يسبق التغيير،
    // فتُعاد المجموعات المعلّمة مرة أخرى قبل إيقاظ المنتظرين.
    for (;;) {
      if (current.epoch !== epoch) { current.resolve(); return; } // جيل قديم: لا طلب ولا لمس كاش
      try {
        const payload = { collections: keys };
        if (!countsRequested) payload.with_counts = true;
        const res = await apiFn("collections", payload);
        if (current.epoch !== epoch) { current.resolve(); return; }
        if (!res || typeof res !== "object" || !res.data || typeof res.data !== "object") {
          throw new Error("رد غير مفهوم من الخادم، حدّث الصفحة وحاول مرة أخرى");
        }
        countsRequested = true;
        if (res.counts && typeof res.counts === "object") counts = { ...counts, ...res.counts };
        if (typeof res.alert_count === "number") alertCount = res.alert_count;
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

  function scheduleFetch(keys) {
    if (!batch) {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      batch = { keys: new Set(), promise, resolve, reject, epoch };
      const current = batch;
      queueMicrotask(() => flushBatch(current));
    }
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
  async function ensureCollections(keys) {
    const wanted = [...new Set((keys || []).filter(k => COLLECTION_KEYS.includes(k)))];
    if (!wanted.length) return;
    if (!isApiMode()) { // تجريبي: كل شيء محلي ومحمّل من البذرة
      wanted.forEach(k => { if (entry(k).status !== "ready") setRows(k, state.data[k] || []); });
      return;
    }
    const waits = [];
    const toFetch = [];
    for (const key of wanted) {
      const e = entry(key);
      if (e.status === "ready") continue;
      if (e.status === "loading" && e.promise) waits.push(e.promise);
      else toFetch.push(key);
    }
    if (toFetch.length) waits.push(scheduleFetch(toFetch));
    await Promise.all(waits);
  }

  function invalidateAlertCount() {
    alertCount = null;
    countsRequested = false; // الطلب التالي يطلب عدّادات وعدّاد تنبيهات جديدين
  }

  function invalidate(keys) {
    const list = keys || [];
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

  async function refreshCollections(keys) {
    invalidate(keys);
    await ensureCollections(keys);
  }

  // تحديث محلي بعد حفظ ناجح دون إعادة جلب. مجموعة غير محمّلة: عدّاد فقط،
  // وأثناء التحميل عملية معلّقة تُطبَّق فوق الرد القادم.
  function upsertLocal(key, row, { isNew = false } = {}) {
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
    epoch += 1; // أي رد في الطريق من الجلسة السابقة يُهمل عند وصوله
    entries.clear();
    counts = {};
    alertCount = null;
    countsRequested = false;
    legacyMode = false;
    legacyPromise = null;
    batch = null;
    state.data = {};
  }

  return {
    ensureCollections,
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
    countFor: key => entry(key).status === "ready" ? entry(key).rows.length
      : (typeof counts[key] === "number" ? counts[key] : null),
    alertCount: () => alertCount,
    setCounts: (c, a) => seedAll(null, { counts: c, alertCount: a }),
    isLegacyMode: () => legacyMode
  };
}

export const dataStore = createDataStore();
export const ensureCollections = keys => dataStore.ensureCollections(keys);
export const invalidateCollections = keys => dataStore.invalidate(keys);
export const refreshCollections = keys => dataStore.refreshCollections(keys);
