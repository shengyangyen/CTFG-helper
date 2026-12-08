import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BIRTHDAY_NAMES,
  FORMAL_GROUP_ID,
  birthdayBlessingText,
  buildBirthdayMessages,
  isBirthdayOneshotWindow,
} from "../src/birthday-oneshot.js";

describe("birthday oneshot", () => {
  it("maps Taipei 08:30 window from UTC", () => {
    // 2026-12-08 00:30 UTC = 08:30 Taipei
    assert.equal(isBirthdayOneshotWindow(new Date("2026-12-08T00:30:00Z")), true);
    assert.equal(isBirthdayOneshotWindow(new Date("2026-12-08T00:29:00Z")), true);
    assert.equal(isBirthdayOneshotWindow(new Date("2026-12-08T00:31:00Z")), true);
    assert.equal(isBirthdayOneshotWindow(new Date("2026-12-08T00:32:00Z")), false);
    assert.equal(isBirthdayOneshotWindow(new Date("2026-12-07T00:30:00Z")), false);
  });

  it("locks formal group and three names", () => {
    assert.equal(FORMAL_GROUP_ID, "C8026ee265f64fcdac369de53649f9e7c");
    assert.deepEqual(BIRTHDAY_NAMES, ["楊嚴昇", "徐鳳美", "陳芸琪"]);
  });

  it("builds one image + one text", () => {
    const msgs = buildBirthdayMessages({ PUBLIC_BASE_URL: "https://example.test" });
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].type, "image");
    assert.match(msgs[0].originalContentUrl, /birthday-2026-12-08\.png$/);
    assert.match(birthdayBlessingText(), /楊嚴昇/);
    assert.match(birthdayBlessingText(), /徐鳳美/);
    assert.match(birthdayBlessingText(), /陳芸琪/);
  });
});
