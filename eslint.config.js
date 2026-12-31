// إعداد ESLint (flat config) — جزء من بوابة الجودة: npm run lint
// الأخطاء توقف البوابة؛ التحذيرات تظهر للمراجعة دون إيقاف.
export default [
  {
    files: ["js/**/*.js", "tests/**/*.mjs", "e2e/**/*.mjs", "playwright.config.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        window: "readonly",
        document: "readonly",
        localStorage: "readonly",
        sessionStorage: "readonly",
        navigator: "readonly",
        location: "readonly",
        fetch: "readonly",
        crypto: "readonly",
        FormData: "readonly",
        Blob: "readonly",
        URL: "readonly",
        DOMParser: "readonly",
        DecompressionStream: "readonly",
        Response: "readonly",
        TextDecoder: "readonly",
        AbortController: "readonly",
        queueMicrotask: "readonly",
        process: "readonly",
        Buffer: "readonly",
        Event: "readonly",
        console: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly"
      }
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^(_|e)$" }],
      "no-undef": "error",
      "eqeqeq": ["warn", "smart"],
      "no-var": "warn",
      "prefer-const": "warn"
    }
  },
  {
    // حارس الإقلاع سكريبت كلاسيكي متوافق مع متصفحات أقدم: var مقصودة.
    files: ["js/boot.js"],
    languageOptions: { sourceType: "script" },
    rules: { "no-var": "off", "prefer-const": "off" }
  }
];
