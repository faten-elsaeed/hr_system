import test from "node:test";
import assert from "node:assert/strict";
import { parseRouteHash, routeHashFor } from "../js/app/router.js?v=54";

test("هاش التوجيه: صيغة جديدة وقديمة وقسم غير صالح", () => {
  assert.equal(parseRouteHash("#/employees"), "employees");
  assert.equal(parseRouteHash("#employees"), "employees");
  assert.equal(parseRouteHash("#/my_requests"), "my_requests");
  assert.equal(parseRouteHash("#/nope"), null);
  assert.equal(parseRouteHash(""), null);
  assert.equal(parseRouteHash("#/%"), null);
  assert.equal(routeHashFor("leaves"), "#/leaves");
});
