import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BANTER_PERSONAS,
  getPersonaById,
  listBanterPersonas,
  personaIntroMessage,
  personaSystemAddon,
  pickPersona,
} from "../src/banter-personas.js";

describe("banter personas", () => {
  it("has six Jin Yong side-character names", () => {
    assert.equal(BANTER_PERSONAS.length, 6);
    assert.equal(listBanterPersonas().length, 6);
    const names = BANTER_PERSONAS.map((p) => p.name);
    assert.deepEqual(names, ["鳩摩智", "程靈素", "周伯通", "陸冠英", "平阿四", "滅絕師太"]);
    for (const p of BANTER_PERSONAS) {
      assert.ok(p.id);
      assert.ok(p.intro);
      assert.ok(p.style);
    }
  });

  it("getPersonaById + legacy id + force pick", () => {
    assert.equal(getPersonaById("jiumozhi")?.name, "鳩摩智");
    assert.equal(getPersonaById("lengmian")?.name, "鳩摩智");
    assert.equal(getPersonaById("nope"), null);
    assert.equal(pickPersona("miejue").id, "miejue");
    assert.ok(pickPersona("").id);
  });

  it("intro and system addon include locked name", () => {
    const p = getPersonaById("pingasi");
    assert.match(personaIntroMessage(p), /平阿四/);
    assert.match(personaSystemAddon(p), /本段抬槓人格/);
    assert.match(personaSystemAddon(p), /平阿四/);
  });
});
