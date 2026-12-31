// إعداد ESLint بسيط (flat config) — لا يُفرض أي build على النشر.
// التشغيل الاختياري: npx eslint js tests
export default [
  {
    files: ["js/**/*.js", "tests/**/*.mjs"],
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
        console: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly"
      }
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "no-undef": "error",
      "eqeqeq": ["warn", "smart"],
      "no-var": "warn",
      "prefer-const": "warn"
    }
  }
];
