// حارس إقلاع مبكر (سكريبت كلاسيكي صغير يُحمَّل قبل وحدة التطبيق):
// فورم الدخول/تغيير كلمة المرور لا يُرسَل أبدًا إرسالًا افتراضيًا (GET)
// حتى لو تأخر تحميل وحدة ES أو فشل. الإرسال المبكر يُحجز ويُعاد
// تلقائيًا عند جاهزية التطبيق. عند عدم الجاهزية: محاولة استرداد واحدة
// بإعادة استيراد main.js بمعامل كسر كاش فريد، وإن فشلت تظهر رسالة
// تشخيصية قصيرة آمنة (اسم ملف/رسالة خطأ) يمكن نسخها للدعم.
(function () {
  // تخفيف توافق: بدائل صغيرة لواجهات حديثة نسبيًا قد تغيب في متصفح أقدم،
  // حتى لا يسقط تحميل السلسلة كلها بسبب واجهة واحدة.
  if (typeof Object.fromEntries !== "function") {
    Object.fromEntries = function (entries) {
      var out = {};
      entries.forEach(function (pair) { out[pair[0]] = pair[1]; });
      return out;
    };
  }
  if (typeof Array.prototype.flatMap !== "function") {
    Array.prototype.flatMap = function (fn, thisArg) {
      var self = this;
      return this.reduce(function (acc, item, i) {
        return acc.concat(fn.call(thisArg, item, i, self));
      }, []);
    };
  }
  if (typeof window.queueMicrotask !== "function") {
    window.queueMicrotask = function (fn) { Promise.resolve().then(fn); };
  }

  // منع وميض الدخول عند التحديث: HTML يبدأ بلودر الإقلاع والدخول مخفي،
  // وهنا نقرر فورًا (قبل وحدة التطبيق): جلسة محفوظة ⇒ يبقى اللودر حتى
  // تستعيدها الوحدة أو ترفضها؛ بلا جلسة ⇒ الدخول مباشرة.
  function hasSavedSession() {
    try { return Boolean(window.localStorage && window.localStorage.getItem("hr_token")); }
    catch (e) { return false; }
  }
  function revealLogin() {
    var boot = document.getElementById("bootView");
    var login = document.getElementById("loginView");
    if (boot && boot.classList) boot.classList.add("hidden");
    if (login && login.classList) login.classList.remove("hidden");
  }
  if (!hasSavedSession()) revealLogin();

  var queuedFormId = null;
  var failTimer = null;
  var recoveryTried = false;
  var diagnostics = [];

  function errorEl(formId) {
    return document.getElementById(formId === "changePassForm" ? "cpError" : "loginError");
  }

  // تفصيل آمن للنسخ: اسم الملف فقط دون رابط أو معلمات، ونص مقتطع.
  function safeDetail(text) {
    return String(text || "")
      .replace(/https?:\/\/[^\s'")]+/g, function (url) {
        return url.split("?")[0].split("/").pop() || "file";
      })
      .replace(/\s+/g, " ")
      .slice(0, 160);
  }

  function record(kind, detail) {
    var line = safeDetail(kind + ": " + detail);
    if (line && diagnostics.indexOf(line) === -1 && diagnostics.length < 3) {
      diagnostics.push(line);
    }
    if (window.__hrAppReady) return;
    // خطأ تحميل سكريبت يعني أن الجاهزية لن تأتي من المسار الأصلي:
    // ابدأ الاسترداد فورًا بدل انتظار المهلة.
    if (kind === "script") recover();
  }

  window.addEventListener("error", function (event) {
    var target = event && event.target;
    if (target && target.tagName === "SCRIPT" && target.src) {
      record("script", target.src.split("?")[0].split("/").pop() + " failed to load");
      return;
    }
    if (event && event.message) {
      var where = event.filename ? event.filename.split("?")[0].split("/").pop() : "";
      record("error", (where ? where + (event.lineno ? ":" + event.lineno : "") + " " : "") + event.message);
    }
  }, true);

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event && event.reason;
    record("promise", (reason && reason.message) || reason || "unhandled rejection");
  });

  function showFailure() {
    if (window.__hrAppReady) return;
    revealLogin(); // لا لودر إقلاع عالقًا عند فشل التحميل: الدخول + التشخيص
    var el = errorEl(queuedFormId);
    if (!el) return;
    var detail = diagnostics.length ? " تفاصيل تقنية للنسخ: [" + diagnostics.join(" | ") + "]" : "";
    el.textContent = "تعذر تحميل النظام، تحقق من الاتصال ثم حدّث الصفحة وحاول مرة أخرى." + detail;
  }

  function armFailureTimer(ms) {
    if (failTimer) clearTimeout(failTimer);
    failTimer = setTimeout(showFailure, ms);
  }

  // استرداد واحد فقط: حقن عنصر script type=module برابط كسر كاش فريد.
  // بلا eval/Function إطلاقًا، فلا يصطدم بـ CSP (script-src 'self').
  function recover() {
    if (recoveryTried || window.__hrAppReady) return;
    recoveryTried = true;
    try {
      var script = document.createElement("script");
      script.type = "module";
      script.src = "js/main.js?v=42&retry=" + Date.now();
      script.onload = function () {
        // نجاح التحميل يعني أن main نفّذت ونادت __hrMarkReady،
        // فيُعاد الإرسال المحجوز تلقائيًا.
        if (!window.__hrAppReady) armFailureTimer(3000);
      };
      script.onerror = function () {
        record("retry", "main.js module failed to load");
        showFailure();
      };
      (document.head || document.documentElement).appendChild(script);
    } catch (err) {
      record("retry", (err && err.message) || err || "recovery unsupported");
      showFailure();
    }
  }

  function onSubmit(event) {
    if (window.__hrAppReady) return; // المعالج الحقيقي مربوط، لا نتدخل
    event.preventDefault();
    queuedFormId = event.target.id;
    var err = errorEl(queuedFormId);
    if (err) err.textContent = "جارٍ تحميل النظام… لحظة واحدة";
    // إن لم يجهز التطبيق خلال 6 ثوانٍ من المحاولة، جرّب الاسترداد؛
    // والرسالة التشخيصية تظهر بعد 15 ثانية كحد أقصى.
    setTimeout(recover, 6000);
    armFailureTimer(15000);
  }

  ["loginForm", "changePassForm"].forEach(function (id) {
    var form = document.getElementById(id);
    if (form) form.addEventListener("submit", onSubmit);
  });

  // مراقبة إقلاع حتى دون محاولة دخول: استرداد مبكر إن تعثر التحميل.
  setTimeout(recover, 8000);
  armFailureTimer(20000);

  // تناديها وحدة التطبيق بعد ربط معالجاتها الحقيقية.
  window.__hrMarkReady = function () {
    window.__hrAppReady = true;
    if (failTimer) clearTimeout(failTimer);
    if (!queuedFormId) return;
    var form = document.getElementById(queuedFormId);
    queuedFormId = null;
    var err = errorEl(form && form.id);
    if (err) err.textContent = "";
    if (form && typeof form.requestSubmit === "function") form.requestSubmit();
    else if (form) form.dispatchEvent(new Event("submit", { cancelable: true }));
  };
})();
