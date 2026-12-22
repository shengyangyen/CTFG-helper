import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  FORMAL_GROUP_ID,
  LINE_GROUP_MEMBERS_PATH,
  TEST_GROUP_ID,
  handleLineGroupMembersCount,
} from "../src/line-group-members.js";

function req(auth, groupId) {
  const url = new URL(`https://example.test${LINE_GROUP_MEMBERS_PATH}`);
  if (groupId) url.searchParams.set("groupId", groupId);
  return new Request(url, {
    method: "GET",
    headers: auth ? { Authorization: auth } : {},
  });
}

describe("LINE group members count ops route", () => {
  it("rejects missing token", async () => {
    const result = await handleLineGroupMembersCount(req(), {
      MANUAL_PUSH_TOKEN: "ops-token",
      LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
    });
    assert.equal(result.status, 401);
    assert.equal(result.body.error, "unauthorized");
  });

  it("rejects unknown groupId", async () => {
    const result = await handleLineGroupMembersCount(req("Bearer ops-token", "Cdeadbeef"), {
      MANUAL_PUSH_TOKEN: "ops-token",
      LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
    });
    assert.equal(result.status, 400);
  });

  it("returns both group counts only", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async (url) => {
      const href = String(url);
      if (href.endsWith(`/v2/bot/group/${FORMAL_GROUP_ID}/members/count`)) {
        return new Response(JSON.stringify({ count: 24 }), { status: 200 });
      }
      if (href.endsWith(`/v2/bot/group/${TEST_GROUP_ID}/members/count`)) {
        return new Response(JSON.stringify({ count: 3 }), { status: 200 });
      }
      return new Response("no", { status: 404 });
    });
    try {
      const result = await handleLineGroupMembersCount(req("Bearer ops-token"), {
        MANUAL_PUSH_TOKEN: "ops-token",
        LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
      });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, {
        formal: { groupId: FORMAL_GROUP_ID, count: 24 },
        test: { groupId: TEST_GROUP_ID, count: 3 },
      });
      assert.equal("token" in result.body, false);
    } finally {
      fetchMock.mock.restore();
    }
  });
});
