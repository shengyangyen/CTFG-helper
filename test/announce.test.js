import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mock } from "node:test";
import {
  ANNOUNCE_ASSET_PATH_RE,
  buildAnnounceMessages,
  draftFingerprint,
  formatTaipeiDateTime,
  previewAnnounce,
  pushAnnounceFormal,
  saveAnnounceCopy,
  scheduleAnnounce,
  serveAnnounceAsset,
  storeAnnounceImages,
  taipeiLocalToUtcIso,
} from "../src/announce.js";
import {
  FORMAL_GROUP_ID,
  TEST_GROUP_ID,
  allowIdsFromOperatorKeys,
  groupName,
  operatorKeysFromAllowIds,
  resolveGroupKey,
} from "../src/operator-groups.js";
import {
  TEACHER_BOOST_1227_ASSET_PATH,
  TEACHER_BOOST_1227_PREVIEW_PATH,
  TEACHER_BOOST_1227_PUSH_PATH,
} from "../src/teacher-boost-1227.js";
import {
  STORY_CLUB_1230_ASSET_PATH,
  STORY_CLUB_1230_PREVIEW_PATH,
  STORY_CLUB_1230_PUSH_PATH,
} from "../src/story-club-1230.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_BASE = { PUBLIC_BASE_URL: "https://trainergroup-line-bot.trainergroup.workers.dev" };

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
      if (opts?.type === "arrayBuffer") {
        if (v instanceof ArrayBuffer) return v;
        if (typeof v === "string") return new TextEncoder().encode(v).buffer;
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

function pngBytes() {
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]).buffer;
}

function jpegBytes() {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]).buffer;
}

describe("operator groups", () => {
  it("maps names without exposing ids in labels", () => {
    assert.equal(resolveGroupKey("test").name, "測試群");
    assert.equal(resolveGroupKey("formal").id, FORMAL_GROUP_ID);
    assert.equal(groupName(TEST_GROUP_ID), "測試群");
    assert.equal(groupName("Cffffffffffffffffffffffffffffffff"), "未命名群組");
  });

  it("keeps unknown allow ids when toggling named groups", () => {
    const next = allowIdsFromOperatorKeys(["test"], [TEST_GROUP_ID, FORMAL_GROUP_ID, "Cdeadbeefdeadbeefdeadbeefdeadbee"]);
    assert.deepEqual(next, [TEST_GROUP_ID, "Cdeadbeefdeadbeefdeadbeefdeadbee"]);
    assert.deepEqual(operatorKeysFromAllowIds([TEST_GROUP_ID, FORMAL_GROUP_ID]), ["test", "formal"]);
  });
});

describe("announce console", () => {
  it("parses Taipei local datetime", () => {
    assert.equal(taipeiLocalToUtcIso("2026-12-23T19:00"), "2026-12-23T11:00:00.000Z");
    assert.equal(taipeiLocalToUtcIso("bad"), null);
    assert.match(formatTaipeiDateTime("2026-12-23T11:00:00.000Z"), /2026\/12\/23 19:00（台北）/);
  });

  it("stores uploaded card and serves public asset paths", async () => {
    const env = { ...ENV_BASE, SESSIONS_KV: memoryKv() };
    await saveAnnounceCopy(env, "測試公告文字");
    const draft = await storeAnnounceImages(env, { original: pngBytes(), preview: jpegBytes() });
    assert.ok(draft.imageId);
    assert.equal(draft.hasPreview, true);
    const msgs = buildAnnounceMessages(env, draft);
    assert.equal(msgs[0].type, "image");
    assert.equal(msgs[1].type, "text");
    assert.match(msgs[0].originalContentUrl, /\/assets\/announce-[a-z0-9]+$/);
    assert.match(msgs[0].previewImageUrl, /\/assets\/announce-[a-z0-9]+\/preview$/);
    const previewMeta = await previewAnnounce(env);
    assert.match(previewMeta.previewPath, /^\/assets\/announce-[a-z0-9]+\/preview$/);
    assert.equal(ANNOUNCE_ASSET_PATH_RE.test(`/assets/announce-${draft.imageId}`), true);

    const orig = await serveAnnounceAsset(env, `/assets/announce-${draft.imageId}`);
    assert.equal(orig.status, 200);
    assert.equal(orig.headers.get("Content-Type"), "image/png");
    const preview = await serveAnnounceAsset(env, `/assets/announce-${draft.imageId}/preview`);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("Content-Type"), "image/jpeg");
  });

  it("preview does not push", async () => {
    const env = { ...ENV_BASE, SESSIONS_KV: memoryKv() };
    await saveAnnounceCopy(env, "只預覽");
    const r = await previewAnnounce(env);
    assert.equal(r.dryRun, true);
    assert.equal(r.pushCalls, 0);
    assert.equal(r.text, "只預覽");
  });

  it("blocks formal push until the same draft was tested", async () => {
    const env = { ...ENV_BASE, SESSIONS_KV: memoryKv() };
    await saveAnnounceCopy(env, "正式前要先測");
    await assert.rejects(
      () => pushAnnounceFormal(env, { confirmFormal: true }),
      /請先把同一則內容推到測試群/,
    );
    await assert.rejects(
      () => pushAnnounceFormal(env, { confirmFormal: false }),
      /我確認要發到正式群/,
    );
  });

  it("blocks formal schedule until tested and confirmed", async () => {
    const env = {
      ...ENV_BASE,
      SESSIONS_KV: memoryKv(),
      LINE_CHANNEL_ACCESS_TOKEN: "channel-token",
    };
    await saveAnnounceCopy(env, "排程測試");
    const future = "2099-01-01T19:00";
    await assert.rejects(
      () => scheduleAnnounce(env, { groupKey: "formal", sendAtTaipei: future, confirmFormal: true }),
      /請先把同一則內容推到測試群/,
    );
    const fetchMock = mock.method(globalThis, "fetch", async (url) => {
      const href = String(url);
      if (href.endsWith("/v2/bot/message/quota")) {
        return new Response(JSON.stringify({ type: "limited", value: 200 }), { status: 200 });
      }
      if (href.endsWith("/v2/bot/message/quota/consumption")) {
        return new Response(JSON.stringify({ totalUsage: 10 }), { status: 200 });
      }
      if (href.includes("/members/count")) {
        return new Response(JSON.stringify({ count: href.includes(TEST_GROUP_ID) ? 5 : 50 }), { status: 200 });
      }
      return new Response("no", { status: 404 });
    });
    try {
      const job = await scheduleAnnounce(env, { groupKey: "test", sendAtTaipei: future });
      assert.equal(job.groupName, "測試群");
      assert.equal(job.status, "scheduled");
      assert.equal(job.sendAt, "2099-01-01T11:00:00.000Z");
    } finally {
      fetchMock.mock.restore();
    }
  });

  it("does not rename or drop 12/27 and 12/30 routes", () => {
    assert.equal(TEACHER_BOOST_1227_ASSET_PATH, "/assets/1227-teacher-boost-card.png");
    assert.equal(TEACHER_BOOST_1227_PREVIEW_PATH, "/assets/1227-teacher-boost-card-preview.jpg");
    assert.equal(TEACHER_BOOST_1227_PUSH_PATH, "/ops/1227-card-push");
    assert.equal(STORY_CLUB_1230_ASSET_PATH, "/assets/1230-story-club-card.png");
    assert.equal(STORY_CLUB_1230_PREVIEW_PATH, "/assets/1230-story-club-card-preview.jpg");
    assert.equal(STORY_CLUB_1230_PUSH_PATH, "/ops/1230-card-push");
    const worker = readFileSync(join(ROOT, "src/worker.js"), "utf8");
    assert.match(worker, /TEACHER_BOOST_1227_ASSET_PATH/);
    assert.match(worker, /TEACHER_BOOST_1227_PUSH_PATH/);
    assert.match(worker, /STORY_CLUB_1230_ASSET_PATH/);
    assert.match(worker, /STORY_CLUB_1230_PUSH_PATH/);
    assert.equal(worker.includes("/ops/1227-card-push") || worker.includes("TEACHER_BOOST_1227_PUSH_PATH"), true);
  });

  it("fingerprint changes when copy changes", async () => {
    const env = { ...ENV_BASE, SESSIONS_KV: memoryKv() };
    const a = await saveAnnounceCopy(env, "A");
    const b = await saveAnnounceCopy(env, "B");
    assert.notEqual(draftFingerprint(a), draftFingerprint(b));
  });
});
