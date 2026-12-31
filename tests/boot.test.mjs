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
  const sandbox = {
    console, setTimeout, clearTimeout, Event: class { constructor(type) { this.type = type; } },
    document: { getElementById: id => forms[id] || null }
  };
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
