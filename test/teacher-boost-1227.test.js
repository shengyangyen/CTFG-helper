import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FORMAL_GROUP_ID,
  LINE_ORIGINAL_MAX_BYTES,
  LINE_PREVIEW_MAX_BYTES,
  TEACHER_BOOST_1227_COPY,
  TEST_GROUP_ID,
  buildTeacherBoost1227Messages,
  teacherBoost1227ImageUrls,
} from "../src/teacher-boost-1227.js";

const ENV = { PUBLIC_BASE_URL: "https://trainergroup-line-bot.trainergroup.workers.dev" };

describe("1227 teacher boost card", () => {
  it("locks test/formal group ids", () => {
    assert.equal(TEST_GROUP_ID, "C5ca8da7ac23ee35ad30c249e428f314d");
    assert.equal(FORMAL_GROUP_ID, "C8026ee265f64fcdac369de53649f9e7c");
  });

  it("builds image then original copy", () => {
    const msgs = buildTeacherBoost1227Messages(ENV);
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].type, "image");
    assert.equal(msgs[1].type, "text");
    assert.equal(msgs[1].text, TEACHER_BOOST_1227_COPY);
    assert.match(msgs[0].originalContentUrl, /^https:\/\/.+\/assets\/1227-teacher-boost-card\.png$/);
    assert.match(msgs[0].previewImageUrl, /^https:\/\/.+\/assets\/1227-teacher-boost-card-preview\.jpg$/);
    assert.equal(msgs[0].originalContentUrl, teacherBoost1227ImageUrls(ENV).originalContentUrl);
  });

  it("keeps the signup copy unchanged", () => {
    assert.match(TEACHER_BOOST_1227_COPY, /^各位老師好：/);
    assert.match(TEACHER_BOOST_1227_COPY, /講師功力加持日/);
    assert.match(
      TEACHER_BOOST_1227_COPY,
      /https:\/\/docs\.google\.com\/forms\/d\/1nVNkyIm9rlyag9LnhnEySBDu8cbLE8yqOR8Oo1hdJVM\/viewform/,
    );
    assert.match(TEACHER_BOOST_1227_COPY, /@yno2510t/);
    assert.equal(TEACHER_BOOST_1227_COPY.includes("\r"), false);
  });

  it("documents LINE size caps used by hosted files", () => {
    assert.equal(LINE_PREVIEW_MAX_BYTES, 1_000_000);
    assert.equal(LINE_ORIGINAL_MAX_BYTES, 10_000_000);
  });
});
