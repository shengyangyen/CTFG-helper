import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { callSheet } from "../src/sheet.js";
import { HttpError } from "../src/line.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("callSheet", () => {
  it("缺少 SHEET_WEBAPP_URL 時回 503", async () => {
    await assert.rejects(
      () => callSheet({}, "points", { userId: "u" }),
      (e) => e instanceof HttpError && e.status === 503 && /SHEET_WEBAPP_URL/.test(e.message)
    );
  });

  it("Apps Script 302→JSON 成功", async () => {
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method, redirect: init.redirect });
      if (calls.length === 1) {
        return new Response("", {
          status: 302,
          headers: { location: "https://script.googleusercontent.com/macros/echo?k=1" }
        });
      }
      return new Response(JSON.stringify({ points: 3 }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    };
    const data = await callSheet(
      { SHEET_WEBAPP_URL: "https://script.google.com/macros/s/abc/exec", SHEET_SHARED_SECRET: "s".repeat(16) },
      "points",
      { userId: "u1" }
    );
    assert.equal(data.points, 3);
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].redirect, "manual");
    assert.equal(calls[1].method, "GET");
  });

  it("非 JSON 回應轉成 503", async () => {
    globalThis.fetch = async () =>
      new Response("<html>login</html>", { status: 200, headers: { "Content-Type": "text/html" } });
    await assert.rejects(
      () =>
        callSheet(
          { SHEET_WEBAPP_URL: "https://script.google.com/macros/s/abc/exec", SHEET_SHARED_SECRET: "secret" },
          "points",
          { userId: "u" }
        ),
      (e) => e instanceof HttpError && e.status === 503 && /格式錯誤/.test(e.message)
    );
  });

  it("5xx 會重試一次", async () => {
    let n = 0;
    globalThis.fetch = async () => {
      n += 1;
      if (n === 1) return new Response("nope", { status: 502 });
      return new Response(JSON.stringify({ points: 1 }), { status: 200 });
    };
    const data = await callSheet(
      { SHEET_WEBAPP_URL: "https://script.google.com/macros/s/abc/exec", SHEET_SHARED_SECRET: "secret" },
      "points",
      { userId: "u" }
    );
    assert.equal(data.points, 1);
    assert.equal(n, 2);
  });
});
