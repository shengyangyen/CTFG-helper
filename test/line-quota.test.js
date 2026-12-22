import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { LINE_QUOTA_PATH, handleLineQuota } from "../src/line-quota.js";

function req(auth) {
  return new Request(`https://example.test${LINE_QUOTA_PATH}`, {
    method: "GET",
    headers: auth ? { Authorization: auth } : {},
  });
}

describe("LINE quota ops route", () => {
  it("rejects missing token", async () => {
    const result = await handleLineQuota(req(), {
      MANUAL_PUSH_TOKEN: "ops-token",
      LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
    });
    assert.equal(result.status, 401);
    assert.equal(result.body.error, "unauthorized");
  });

  it("returns only type, value, totalUsage", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async (url) => {
      const href = String(url);
      if (href.endsWith("/v2/bot/message/quota")) {
        return new Response(JSON.stringify({ type: "limited", value: 200 }), { status: 200 });
      }
      if (href.endsWith("/v2/bot/message/quota/consumption")) {
        return new Response(JSON.stringify({ totalUsage: 200 }), { status: 200 });
      }
      return new Response("no", { status: 404 });
    });
    try {
      const result = await handleLineQuota(req("Bearer ops-token"), {
        MANUAL_PUSH_TOKEN: "ops-token",
        LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
      });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { type: "limited", value: 200, totalUsage: 200 });
      assert.equal("token" in result.body, false);
    } finally {
      fetchMock.mock.restore();
    }
  });
});
