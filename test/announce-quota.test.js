import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { announcePageBody } from "../src/admin-announce.js";
import {
  announceConsoleState,
  pushAnnounceFormal,
  pushAnnounceTest,
  saveAnnounceCopy,
} from "../src/announce.js";
import {
  estimateAnnounceCost,
  loadAnnounceQuotaBoard,
} from "../src/announce-quota.js";
import { FORMAL_GROUP_ID, TEST_GROUP_ID } from "../src/operator-groups.js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function memoryKv() {
  const map = new Map();
  return {
    async get(key, opts) {
      if (!map.has(key)) return null;
      const v = map.get(key);
      if (opts?.type === "json") {
        if (typeof v === "string") return JSON.parse(v);
        if (v instanceof ArrayBuffer) return JSON.parse(new TextDecoder().decode(v));
        return v;
      }
      return v;
    },
    async put(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix } = {}) {
      return {
        keys: [...map.keys()]
          .filter((name) => !prefix || name.startsWith(prefix))
          .map((name) => ({ name })),
      };
    },
  };
}

function envBase() {
  return {
    PUBLIC_BASE_URL: "https://example.test",
    SESSIONS_KV: memoryKv(),
    LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
  };
}

function mockLine({ remaining = 100, testCount = 5, formalCount = 50, failQuota = false, failMembers = false } = {}) {
  const pushes = [];
  const fetchMock = mock.method(globalThis, "fetch", async (url, init) => {
    const href = String(url);
    if (href.endsWith("/v2/bot/message/quota")) {
      if (failQuota) return new Response("no", { status: 500 });
      return new Response(JSON.stringify({ type: "limited", value: 200 }), { status: 200 });
    }
    if (href.endsWith("/v2/bot/message/quota/consumption")) {
      if (failQuota) return new Response("no", { status: 500 });
      return new Response(JSON.stringify({ totalUsage: 200 - remaining }), { status: 200 });
    }
    if (href.includes("/v2/bot/group/") && href.endsWith("/members/count")) {
      if (failMembers) return new Response("no", { status: 500 });
      const count = href.includes(TEST_GROUP_ID) ? testCount : formalCount;
      return new Response(JSON.stringify({ count }), { status: 200 });
    }
    if (href.endsWith("/v2/bot/message/push")) {
      pushes.push(JSON.parse(String(init?.body || "{}")));
      return new Response(JSON.stringify({ sentMessages: [{ id: "m1" }] }), { status: 200 });
    }
    return new Response("no", { status: 404 });
  });
  return { fetchMock, pushes };
}

describe("announce quota gate", () => {
  it("counts cost as members times this send's push calls", () => {
    assert.equal(estimateAnnounceCost(50, 1), 50);
    assert.equal(estimateAnnounceCost(5, 1), 5);
  });

  it("lets a send through when remaining quota covers the target group", async () => {
    const env = envBase();
    await saveAnnounceCopy(env, "額度夠就可以送");
    const { fetchMock, pushes } = mockLine({ remaining: 20, testCount: 5, formalCount: 50 });
    try {
      const result = await pushAnnounceTest(env);
      assert.equal(result.ok, true);
      assert.equal(result.groupName, "測試群");
      assert.equal(result.estimatedCost, 5);
      assert.equal(pushes.length, 1);
      assert.equal(pushes[0].to, TEST_GROUP_ID);
    } finally {
      fetchMock.mock.restore();
    }
  });

  it("blocks the test group when remaining quota is below its member count", async () => {
    const env = envBase();
    await saveAnnounceCopy(env, "測試群也不夠");
    const short = mockLine({ remaining: 3, testCount: 5, formalCount: 50 });
    try {
      await assert.rejects(() => pushAnnounceTest(env), /剩餘額度是 3 則，「測試群」有 5 人/);
      assert.equal(short.pushes.length, 0);
    } finally {
      short.fetchMock.mock.restore();
    }
  });

  it("blocks formal send when remaining quota is below member count", async () => {
    const env = envBase();
    await saveAnnounceCopy(env, "額度不夠");
    const enough = mockLine({ remaining: 80, testCount: 5, formalCount: 50 });
    try {
      await pushAnnounceTest(env);
    } finally {
      enough.fetchMock.mock.restore();
    }
    const short = mockLine({ remaining: 48, testCount: 5, formalCount: 50 });
    try {
      await assert.rejects(
        () => pushAnnounceFormal(env, { confirmFormal: true }),
        /剩餘額度是 48 則，「正式群」有 50 人/,
      );
      assert.equal(short.pushes.length, 0);
    } finally {
      short.fetchMock.mock.restore();
    }
  });

  it("blocks both groups when quota or member count cannot be read", async () => {
    const env = envBase();
    await saveAnnounceCopy(env, "讀取失敗");
    const quotaFail = mockLine({ failQuota: true });
    try {
      await assert.rejects(() => pushAnnounceTest(env), /讀不到本月 LINE 剩餘額度|讀不到「測試群」人數/);
      assert.equal(quotaFail.pushes.length, 0);
    } finally {
      quotaFail.fetchMock.mock.restore();
    }

    const memberFail = mockLine({ failMembers: true });
    try {
      await assert.rejects(() => pushAnnounceTest(env), /讀不到「測試群」人數/);
      assert.equal(memberFail.pushes.length, 0);
      const board = await loadAnnounceQuotaBoard(env);
      assert.equal(board.test.canSend, false);
      assert.equal(board.formal.canSend, false);
    } finally {
      memberFail.fetchMock.mock.restore();
    }
  });

  it("shows named groups and the chosen counting method, without asking for groupId", async () => {
    const env = envBase();
    const { fetchMock } = mockLine({ remaining: 48, testCount: 5, formalCount: 50 });
    try {
      const quota = await loadAnnounceQuotaBoard(env);
      const html = announcePageBody(announceConsoleState(env, { text: "x" }, [], quota));
      assert.match(html, /測試群/);
      assert.match(html, /正式群/);
      assert.match(html, /本月 LINE 剩餘額度/);
      assert.match(html, />48</);
      assert.match(html, /同一次送出就算同時帶圖卡和文字，也只按人數算一次/);
      assert.equal(html.includes("groupId"), false);
      assert.match(html, /id="push-test"/);
      assert.equal(html.includes('id="push-test" disabled'), false);
      assert.match(html, /id="push-formal" disabled/);
      assert.equal(html.includes(FORMAL_GROUP_ID), false);
    } finally {
      fetchMock.mock.restore();
    }
  });

  it("keeps read-only quota routes in worker source", () => {
    const admin = readFileSync(join(ROOT, "src/admin.js"), "utf8");
    assert.match(admin, /button:disabled[^{]*\{background:#cfd4d1/);
    const worker = readFileSync(join(ROOT, "src/worker.js"), "utf8");
    assert.match(worker, /LINE_QUOTA_PATH/);
    assert.match(worker, /LINE_GROUP_MEMBERS_PATH/);
    assert.match(worker, /\/ops\/1227-card-push|TEACHER_BOOST_1227_PUSH_PATH/);
    assert.match(worker, /\/ops\/1230-card-push|STORY_CLUB_1230_PUSH_PATH/);
  });
});
