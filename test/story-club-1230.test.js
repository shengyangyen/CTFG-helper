import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FORMAL_GROUP_ID,
  LINE_ORIGINAL_MAX_BYTES,
  LINE_PREVIEW_MAX_BYTES,
  STORY_CLUB_1230_COPY,
  TEST_GROUP_ID,
  buildStoryClub1230Messages,
  handleStoryClub1230Push,
  storyClub1230ImageUrls,
} from "../src/story-club-1230.js";
import {
  TEACHER_BOOST_1227_ASSET_PATH,
  TEACHER_BOOST_1227_PREVIEW_PATH,
  TEACHER_BOOST_1227_PUSH_PATH,
} from "../src/teacher-boost-1227.js";

const ENV = { PUBLIC_BASE_URL: "https://trainergroup-line-bot.trainergroup.workers.dev" };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("1230 story club card", () => {
  it("locks test/formal group ids", () => {
    assert.equal(TEST_GROUP_ID, "C5ca8da7ac23ee35ad30c249e428f314d");
    assert.equal(FORMAL_GROUP_ID, "C8026ee265f64fcdac369de53649f9e7c");
  });

  it("builds image then original copy", () => {
    const msgs = buildStoryClub1230Messages(ENV);
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].type, "image");
    assert.equal(msgs[1].type, "text");
    assert.equal(msgs[1].text, STORY_CLUB_1230_COPY);
    assert.match(msgs[0].originalContentUrl, /^https:\/\/.+\/assets\/1230-story-club-card\.png$/);
    assert.match(msgs[0].previewImageUrl, /^https:\/\/.+\/assets\/1230-story-club-card-preview\.jpg$/);
    assert.equal(msgs[0].originalContentUrl, storyClub1230ImageUrls(ENV).originalContentUrl);
  });

  it("keeps the signup copy unchanged", () => {
    assert.match(STORY_CLUB_1230_COPY, /^12\/30（三）晚上 19:30/);
    assert.match(STORY_CLUB_1230_COPY, /故事課之王/);
    assert.match(
      STORY_CLUB_1230_COPY,
      /https:\/\/www\.accupass\.com\/event\/2612140217067491576120/,
    );
    assert.match(STORY_CLUB_1230_COPY, /@yno2510t/);
    assert.equal(STORY_CLUB_1230_COPY.includes("購書登記方式待確認"), false);
    assert.equal(STORY_CLUB_1230_COPY.includes("\r"), false);
  });

  it("documents LINE size caps used by hosted files", () => {
    assert.equal(LINE_PREVIEW_MAX_BYTES, 1_000_000);
    assert.equal(LINE_ORIGINAL_MAX_BYTES, 10_000_000);
    const png = statSync(join(ROOT, "assets/1230-story-club-card.png"));
    const jpg = statSync(join(ROOT, "assets/1230-story-club-card-preview.jpg"));
    assert.ok(png.size > 0 && png.size < LINE_ORIGINAL_MAX_BYTES);
    assert.ok(jpg.size > 0 && jpg.size < LINE_PREVIEW_MAX_BYTES);
    const pngHead = readFileSync(join(ROOT, "assets/1230-story-club-card.png")).subarray(0, 8);
    const jpgHead = readFileSync(join(ROOT, "assets/1230-story-club-card-preview.jpg")).subarray(0, 3);
    assert.deepEqual([...pngHead], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.deepEqual([...jpgHead], [0xff, 0xd8, 0xff]);
  });

  it("does not rename or drop 12/27 card routes", () => {
    assert.equal(TEACHER_BOOST_1227_ASSET_PATH, "/assets/1227-teacher-boost-card.png");
    assert.equal(TEACHER_BOOST_1227_PREVIEW_PATH, "/assets/1227-teacher-boost-card-preview.jpg");
    assert.equal(TEACHER_BOOST_1227_PUSH_PATH, "/ops/1227-card-push");
  });

  it("rejects unauthenticated ops push and does not send LINE", async () => {
    const unauth = await handleStoryClub1230Push(
      new Request("https://example.test/ops/1230-card-push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun: true }),
      }),
      { ...ENV, MANUAL_PUSH_TOKEN: "test-token" },
    );
    assert.equal(unauth.status, 401);

    const formal = await handleStoryClub1230Push(
      new Request("https://example.test/ops/1230-card-push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-token",
        },
        body: JSON.stringify({ groupId: FORMAL_GROUP_ID, dryRun: true }),
      }),
      { ...ENV, MANUAL_PUSH_TOKEN: "test-token" },
    );
    assert.equal(formal.status, 403);

    const dry = await handleStoryClub1230Push(
      new Request("https://example.test/ops/1230-card-push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-token",
        },
        body: JSON.stringify({ dryRun: true }),
      }),
      { ...ENV, MANUAL_PUSH_TOKEN: "test-token" },
    );
    assert.equal(dry.status, 200);
    assert.equal(dry.body.dryRun, true);
    assert.equal(dry.body.pushCalls, 0);
    assert.equal(dry.body.groupId, TEST_GROUP_ID);
  });
});
