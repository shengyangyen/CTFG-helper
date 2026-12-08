import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BANTER_PERSONAS,
  getPersonaById,
  listBanterPersonas,
  personaIntroMessage,
  personaOutroMessage,
  personaSystemAddon,
  pickPersona,
} from "../src/banter-personas.js";

describe("banter personas", () => {
  it("has six finalized display names", () => {
    assert.equal(BANTER_PERSONAS.length, 6);
    assert.equal(listBanterPersonas().length, 6);
    assert.deepEqual(
      BANTER_PERSONAS.map((p) => p.name),
      ["周顛", "鍾靈", "莫大", "茅十八", "阿碧", "包不同"],
    );
    assert.deepEqual(
      BANTER_PERSONAS.map((p) => p.id),
      ["zhoudian", "zhongling", "moda", "maoshiba", "abi", "baobutong"],
    );
  });

  it("resolves current + legacy ids", () => {
    assert.equal(getPersonaById("zhoudian")?.name, "周顛");
    assert.equal(getPersonaById("lengqian")?.name, "周顛");
    assert.equal(getPersonaById("jiumozhi")?.name, "周顛");
    assert.equal(getPersonaById("moda")?.name, "莫大");
    assert.equal(getPersonaById("yuchadaozhang")?.name, "莫大");
    assert.equal(getPersonaById("miejue")?.name, "包不同");
    assert.equal(pickPersona("abi").id, "abi");
    assert.ok(pickPersona("").id);
  });

  it("intro and system addon include locked name", () => {
    const p = getPersonaById("abi");
    assert.match(personaIntroMessage(p), /阿碧/);
    assert.match(personaSystemAddon(p), /本段抬槓人格/);
    assert.match(personaSystemAddon(p), /阿碧/);
  });

  it("each persona has a distinct outro", () => {
    const outros = BANTER_PERSONAS.map((p) => personaOutroMessage(p));
    assert.equal(outros.length, 6);
    assert.equal(new Set(outros).size, 6);
    for (const line of outros) {
      assert.ok(line.length > 4);
      assert.notEqual(line, "我家水龍頭忘了關，要先離開了 掰掰");
    }
    assert.match(personaOutroMessage(getPersonaById("zhoudian")), /周顛告退/);
    assert.equal(personaOutroMessage(null), "時間到，我先離開了 掰掰");
  });
});
