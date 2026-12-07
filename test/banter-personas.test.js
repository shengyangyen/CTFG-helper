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
  it("has six named personas", () => {
    assert.equal(BANTER_PERSONAS.length, 6);
    assert.equal(listBanterPersonas().length, 6);
    for (const p of BANTER_PERSONAS) {
      assert.ok(p.id);
      assert.ok(p.name);
      assert.ok(p.intro);
      assert.ok(p.style);
    }
  });

  it("getPersonaById + force pick", () => {
    assert.equal(getPersonaById("lengmian")?.name, "冷面阿正");
    assert.equal(getPersonaById("nope"), null);
    assert.equal(pickPersona("cici").id, "cici");
    assert.ok(pickPersona("").id);
  });

  it("intro and system addon include locked name", () => {
    const p = getPersonaById("xiaoqian");
    assert.match(personaIntroMessage(p), /小聲阿謙/);
    assert.match(personaSystemAddon(p), /本段抬槓人格/);
    assert.match(personaSystemAddon(p), /小聲阿謙/);
  });
});
