import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADMIN_MODULES } from "../src/admin.js";

describe("admin modules registry", () => {
  it("exposes independent subpage paths", () => {
    const paths = ADMIN_MODULES.map((m) => m.path);
    assert.deepEqual(paths, [
      "/admin/announce",
      "/admin/checkin",
      "/admin/banter",
      "/admin/faq",
      "/admin/references",
      "/admin/unknown",
    ]);
  });

  it("reserves per-page auth env keys", () => {
    for (const m of ADMIN_MODULES) {
      assert.match(m.authEnvKey, /^ADMIN_PAGE_[A-Z_]+_PASSWORD$/);
      assert.ok(m.id);
      assert.ok(m.title);
    }
  });
});
