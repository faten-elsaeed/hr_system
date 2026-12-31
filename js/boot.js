// حارس إقلاع مبكر (سكريبت كلاسيكي صغير يُحمَّل قبل وحدة التطبيق):
// فورم الدخول/تغيير كلمة المرور لا يُرسَل أبدًا إرسالًا افتراضيًا (GET)
// حتى لو تأخر تحميل وحدة ES أو فشل. الإرسال المبكر يُحجز ويُعاد
// تلقائيًا عند جاهزية التطبيق، وإن لم يجهز تظهر رسالة واضحة بدل الصمت.
(function () {
  var queuedFormId = null;
  var timer = null;

  function errorEl(formId) {
    return document.getElementById(formId === "changePassForm" ? "cpError" : "loginError");
  }

  function onSubmit(event) {
    if (window.__hrAppReady) return; // المعالج الحقيقي مربوط، لا نتدخل
    event.preventDefault();
    queuedFormId = event.target.id;
    var err = errorEl(queuedFormId);
    if (err) err.textContent = "جارٍ تحميل النظام… لحظة واحدة";
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      if (window.__hrAppReady) return;
      var el = errorEl(queuedFormId);
      if (el) el.textContent = "تعذر تحميل النظام، تحقق من الاتصال ثم حدّث الصفحة وحاول مرة أخرى";
    }, 15000);
  }

  ["loginForm", "changePassForm"].forEach(function (id) {
    var form = document.getElementById(id);
    if (form) form.addEventListener("submit", onSubmit);
  });

  // تناديها وحدة التطبيق بعد ربط معالجاتها الحقيقية.
  window.__hrMarkReady = function () {
    window.__hrAppReady = true;
    if (timer) clearTimeout(timer);
    if (!queuedFormId) return;
    var form = document.getElementById(queuedFormId);
    queuedFormId = null;
    var err = errorEl(form && form.id);
    if (err) err.textContent = "";
    if (form && typeof form.requestSubmit === "function") form.requestSubmit();
    else if (form) form.dispatchEvent(new Event("submit", { cancelable: true }));
  };
})();
