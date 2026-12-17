import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHAIRPERSON_ROSTER,
  associationJudgmentBlock,
  isImportantBanter,
  isLowValueChat,
  shouldSkipCasualBanter,
} from "../src/banter-policy.js";
import { buildProactiveOpenerText } from "../src/proactive-banter.js";

describe("banter importance / skip", () => {
  it("marks association and questions as important", () => {
    assert.equal(isImportantBanter("最美麗的理事長是誰"), true);
    assert.equal(isImportantBanter("下週有什麼課？"), true);
    assert.equal(isImportantBanter("怎麼入會"), true);
  });

  it("treats short ack / emoji as low value", () => {
    assert.equal(isLowValueChat("哈哈"), true);
    assert.equal(isLowValueChat("收到"), true);
    assert.equal(isLowValueChat("👍"), true);
    assert.equal(isLowValueChat("好啊那我們繼續聊課堂幽默吧"), false);
  });

  it("skips casual only when not mentioned", () => {
    assert.equal(shouldSkipCasualBanter("哈哈", { mentioned: false }), true);
    assert.equal(shouldSkipCasualBanter("哈哈", { mentioned: true }), false);
    assert.equal(shouldSkipCasualBanter("理事長是誰", { mentioned: false }), false);
  });
});

describe("chairperson judgment block", () => {
  it("lists current and past chairs with joke rule", () => {
    const block = associationJudgmentBlock();
    assert.match(block, new RegExp(CHAIRPERSON_ROSTER.current.name));
    assert.match(block, /徐鳳美/);
    assert.match(block, /禁止把現任管理員/);
    assert.match(block, /最美/);
  });
});

describe("proactive opener", () => {
  it("invites continuation and 15-minute window", () => {
    const t = buildProactiveOpenerText({
      persona: { name: "茅十八", intro: "欸，我是茅十八。" },
      topicText: "想聊課堂幽默。",
    });
    assert.match(t, /15 分鐘/);
    assert.match(t, /不必再 @/);
    assert.match(t, /課堂幽默/);
    assert.match(t, /茅十八|待這|在線/);
  });
});
