import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calendarMessage, nextCourseMessage, upcomingMessage } from "../src/messages.js";
import { SESSIONS } from "../src/sessions.js";
import {
  monthCalendarSessions,
  nextCourses,
  upcomingSessions,
} from "../src/sessions-util.js";

const ENV = { PUBLIC_BASE_URL: "https://trainergroup-line-bot.trainergroup.workers.dev" };
const DEC_28 = new Date("2026-12-28T03:00:00.000Z"); // 台北 11:00
const DEC_30 = new Date("2026-12-30T03:00:00.000Z");
const DEC_31 = new Date("2026-12-30T16:00:00.000Z"); // 台北 12/31 00:00

function names(list) {
  return list.map((s) => s.name);
}

function textOf(msgs) {
  return msgs.filter((m) => m.type === "text").map((m) => m.text).join("\n");
}

describe("course date expiry", () => {
  it("keeps 12/05 and 12/27 in the session list", () => {
    const ids = SESSIONS.map((s) => s.id);
    assert.ok(ids.includes("2026-1205"));
    assert.ok(ids.includes("2026-1227-AM"));
    assert.ok(ids.includes("2026-1227-PM"));
  });

  it("adds 12/30 story club as a course with required fields", () => {
    const s = SESSIONS.find((x) => x.id === "2026-1230");
    assert.ok(s);
    assert.equal(s.name, "《故事課之王》線上讀書會");
    assert.equal(s.date, "2026-12-30");
    assert.equal(s.time, "19:30–21:00");
    assert.equal(s.speaker, "楊嚴昇");
    assert.equal(s.venue, "Zoom 線上");
    assert.equal(s.type, "課程");
    assert.equal(s.url, "https://www.accupass.com/event/2612140217067491576120");
    assert.match(s.posterUrl, /\/assets\/1230-story-club-card-preview\.jpg$/);
  });

  it("12/28 calendar omits expired 12/05 and 12/27 and keeps 12/30", () => {
    const list = monthCalendarSessions(SESSIONS, DEC_28);
    const joined = names(list).join("｜");
    assert.equal(joined.includes("高效講師養成術"), false);
    assert.equal(joined.includes("講師功力加持日"), false);
    assert.deepEqual(names(list), ["《故事課之王》線上讀書會"]);

    const body = textOf(calendarMessage(SESSIONS, DEC_28, ENV));
    assert.match(body, /12 月行事曆/);
    assert.equal(body.includes("高效講師養成術"), false);
    assert.equal(body.includes("講師功力加持日"), false);
    assert.match(body, /《故事課之王》線上讀書會/);
  });

  it("12/28 upcoming and next course start with 12/30", () => {
    assert.equal(upcomingSessions(SESSIONS, DEC_28, 3)[0].id, "2026-1230");
    assert.equal(nextCourses(SESSIONS, DEC_28)[0].id, "2026-1230");
    assert.match(textOf(upcomingMessage(SESSIONS, DEC_28, ENV)), /《故事課之王》線上讀書會/);
    assert.match(textOf(nextCourseMessage(SESSIONS, DEC_28, ENV)), /《故事課之王》線上讀書會/);
  });

  it("12/30 itself still counts as upcoming by date", () => {
    assert.equal(upcomingSessions(SESSIONS, DEC_30, 1)[0].id, "2026-1230");
    assert.equal(monthCalendarSessions(SESSIONS, DEC_30)[0].id, "2026-1230");
  });

  it("from 12/31, 12/30 is no longer upcoming and December calendar is empty", () => {
    const upcoming = upcomingSessions(SESSIONS, DEC_31, 3);
    assert.equal(upcoming.some((s) => s.id === "2026-1230"), false);
    assert.equal(upcoming[0].id, "2027-01");
    assert.equal(nextCourses(SESSIONS, DEC_31)[0].id, "2027-01");
    assert.deepEqual(monthCalendarSessions(SESSIONS, DEC_31), []);

    const cal = textOf(calendarMessage(SESSIONS, DEC_31, ENV));
    assert.equal(cal, "這個月還沒有排定的課程或活動。");
    assert.equal(cal.includes("《故事課之王》"), false);
  });
});
