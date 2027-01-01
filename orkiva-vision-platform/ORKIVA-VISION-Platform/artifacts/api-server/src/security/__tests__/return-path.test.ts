import { test } from "node:test";
import assert from "node:assert/strict";
import { returnPathFor, safeReturnPath } from "../../../../orkiva-vision/src/lib/return-path";

test("after sign-in, a page on this website is kept with its query and hash", () => {
  for (const path of ["/approvals-queue", "/billing", "/campaigns/sub-1", "/send-ad?ask=A%20sale%20in%20Dubai", "/listings?tab=new#permits", "/", "/go/x:y"])
    assert.equal(safeReturnPath(path), path);
});

test("anything that could lead to another website, or back to sign-in, is dropped", () => {
  for (const value of [
    "", null, undefined, "https://evil.example", "//evil.example", "/\\evil.example", "\\\\evil.example", "/\t/evil.example", "/\n/evil.example",
    "javascript:alert(1)", "billing", " /billing", "/..//evil.example", "/./\\evil.example", "/x\\..\\evil", "/sign-in", "/ar/sign-in?returnTo=/billing",
    "/auth/reset-password#token=abc", "/api/auth/logout", "/create-account", `/${"a".repeat(3000)}`,
  ]) assert.equal(safeReturnPath(value), "", JSON.stringify(value));
});

test("another role's home is swapped for the person's own, other pages decide for themselves", () => {
  assert.equal(returnPathFor("/app/publisher", "/app/advertiser"), "/app/publisher");
  assert.equal(returnPathFor("/app/advertiser", "/app/advertiser?x=1"), "/app/advertiser?x=1");
  assert.equal(returnPathFor("/app/publisher", "/approvals-queue"), "/approvals-queue");
  assert.equal(returnPathFor("/app/publisher", "//evil.example"), "/app/publisher");
});
