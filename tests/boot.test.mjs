// حارس الإقلاع: إرسال فورم الدخول قبل جاهزية وحدة التطبيق لا يتحول
// لإرسال GET افتراضي أبدًا، ويُعاد تلقائيًا عند الجاهزية.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function loadBoot() {
  const forms = {};
  for (const id of ["loginForm", "changePassForm", "loginError", "cpError"]) {
    forms[id] = {
      id, textContent: "", listeners: {}, resubmitted: 0,
      addEventListener(type, fn) { this.listeners[type] = fn; },
      requestSubmit() { this.resubmitted++; }
    };
  }
  const windowListeners = {};
  const sandbox = {
    console, setTimeout, clearTimeout, Event: class { constructor(type) { this.type = type; } },
    document: {
      getElementById: id => forms[id] || null,
      createElement: () => ({}),
      head: { appendChild: el => { sandbox.__injected = el; } }
    },
    addEventListener(type, fn) { (windowListeners[type] = windowListeners[type] || []).push(fn); }
  };
  sandbox.__windowListeners = windowListeners;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(new URL("../js/boot.js", import.meta.url), "utf8"), sandbox);
  return { sandbox, forms };
}

test("early login submit is prevented and replayed when app is ready", () => {
  const { sandbox, forms } = loadBoot();
  let prevented = false;
  forms.loginForm.listeners.submit({ target: forms.loginForm, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.match(forms.loginError.textContent, /جارٍ تحميل النظام/);
  sandbox.__hrMarkReady();
  assert.equal(forms.loginForm.resubmitted, 1);
  // بعد الجاهزية لا يتدخل الحارس في الإرسال الحقيقي
  let preventedAfter = false;
  forms.loginForm.listeners.submit({ target: forms.loginForm, preventDefault: () => { preventedAfter = true; } });
  assert.equal(preventedAfter, false);
});

test("index loads boot guard before the app module", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(html.indexOf("js/boot.js") > -1);
  assert.ok(html.indexOf("js/boot.js") < html.indexOf("js/main.js"));
});

test("script load error triggers one cache-busting recovery and diagnostic message", async () => {
  const { sandbox, forms } = loadBoot();
  // محاكاة فشل تحميل وحدة التطبيق في متصفح المستخدم
  for (const fn of sandbox.__windowListeners.error || []) {
    fn({ target: { tagName: "SCRIPT", src: "https://faten-elsaeed.github.io/hr_system/js/main.js?v=46" } });
  }
  // الاسترداد يحقن script type=module بكسر كاش؛ نحاكي فشله فيظهر التشخيص
  assert.equal(sandbox.__injected.type, "module");
  assert.match(sandbox.__injected.src, /main\.js\?v=46&retry=/);
  sandbox.__injected.onerror();
  await new Promise(r => setTimeout(r, 50));
  assert.match(forms.loginError.textContent, /تعذر تحميل النظام/);
  assert.match(forms.loginError.textContent, /تفاصيل تقنية للنسخ/);
  assert.match(forms.loginError.textContent, /main\.js failed to load/);
  assert.doesNotMatch(forms.loginError.textContent, /https?:\/\//);
});

test("boot guard source has single-recovery and error capture", () => {
  const src = readFileSync(new URL("../js/boot.js", import.meta.url), "utf8");
  assert.match(src, /recoveryTried/);
  assert.match(src, /unhandledrejection/);
  assert.match(src, /retry=/);
});

test("saved session keeps boot loader and login hidden; no session reveals login", () => {
  // loadBoot sandbox has no localStorage/views: guard must not throw and
  // index must start with boot loader visible + login hidden (no flash).
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="bootView" class="boot-wrap"/);
  assert.match(html, /id="loginView" class="login-wrap hidden"/);
  assert.ok(html.indexOf('id="bootView"') < html.indexOf('id="loginView"'));
  const src = readFileSync(new URL("../js/boot.js", import.meta.url), "utf8");
  assert.match(src, /hr_token/);
  assert.match(src, /if \(!hasSavedSession\(\)\) revealLogin\(\);/);
});
