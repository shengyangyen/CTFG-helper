import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildKnowledgeContext,
  extractAllowedUrlsFromQuestion,
  formatFaqContext,
  isUrlAllowed,
  matchFaqItems,
  normalizeFaqItem,
  normalizeReferenceUrl,
  normalizeReferenceUrls,
} from "../src/banter-knowledge.js";
import { defaultBanterConfig } from "../src/banter-store.js";

describe("banter FAQ normalize + match", () => {
  it("normalizes faq item", () => {
    const item = normalizeFaqItem({
      keywords: "報名, 入會",
      question: "怎麼報名？",
      answer: "上活動通或找幹部。",
      category: "活動",
      enabled: true,
      id: "abc",
    });
    assert.equal(item.id, "abc");
    assert.deepEqual(item.keywords, ["報名", "入會"]);
    assert.equal(item.enabled, true);
  });

  it("rejects faq without answer or keywords/question", () => {
    assert.equal(normalizeFaqItem({ answer: "x" }), null);
    assert.equal(normalizeFaqItem({ keywords: "a", answer: "" }), null);
  });

  it("matches by keyword and question", () => {
    const items = [
      normalizeFaqItem({ id: "1", keywords: "報名", question: "", answer: "A", enabled: true }),
      normalizeFaqItem({ id: "2", keywords: "", question: "點數怎麼查", answer: "B", enabled: true }),
      normalizeFaqItem({ id: "3", keywords: "報名", question: "", answer: "C", enabled: false }),
    ];
    const hits = matchFaqItems("請問報名流程", items);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "1");
    const hits2 = matchFaqItems("點數怎麼查啊", items);
    assert.equal(hits2[0].id, "2");
  });

  it("formats faq context", () => {
    const text = formatFaqContext([
      { question: "Q", answer: "A", category: "一般", keywords: [] },
    ]);
    assert.match(text, /標準答：A/);
  });
});

describe("reference URL allowlist", () => {
  it("only accepts https", () => {
    assert.equal(normalizeReferenceUrl("http://evil"), null);
    assert.ok(normalizeReferenceUrl("https://ctfg.example/about"));
  });

  it("dedupes allowlist and drops non-https", () => {
    const urls = normalizeReferenceUrls([
      "https://a.example/",
      "https://a.example/",
      "https://b.example",
      "ftp://nope",
      "http://insecure.example",
    ]);
    assert.deepEqual(urls, ["https://a.example/", "https://b.example"]);
  });

  it("checks prefix allow", () => {
    const list = ["https://docs.example/guide/"];
    assert.equal(isUrlAllowed("https://docs.example/guide/intro", list), true);
    assert.equal(isUrlAllowed("https://other.example/", list), false);
  });

  it("extracts only allowed urls from question", () => {
    const allow = ["https://ok.example/page"];
    const found = extractAllowedUrlsFromQuestion(
      "看這裡 https://ok.example/page 還有 https://evil.example/x",
      allow,
    );
    assert.deepEqual(found, ["https://ok.example/page"]);
  });

  it("default config has empty allowedReferenceUrls", () => {
    assert.deepEqual(defaultBanterConfig().allowedReferenceUrls, []);
  });
});

describe("buildKnowledgeContext slim banter path", () => {
  it("skips full allowlist dump when no FAQ hit and no URL", async () => {
    const cfg = {
      ...defaultBanterConfig(),
      allowedReferenceUrls: ["https://trainergroup.org/", "https://www.accupass.com/"],
    };
    const env = {
      SESSIONS_KV: {
        async get(key) {
          if (key === "banter:faq") return [];
          return null;
        },
      },
    };
    const ctx = await buildKnowledgeContext(env, "哈哈你在線喔", { fetchPages: true, config: cfg });
    assert.equal(ctx.faqMatches.length, 0);
    assert.equal(ctx.snippets.length, 0);
    assert.match(ctx.block, /已設定 2 個 https 來源/);
    assert.match(ctx.block, /協會人事／調侃判斷/);
    assert.doesNotMatch(ctx.block, /https:\/\/trainergroup\.org\//);
  });

  it("matches beauty-chair joke FAQ seed keywords", () => {
    const items = [
      normalizeFaqItem({
        id: "r1-31",
        keywords: "最美,最美麗,理事長",
        question: "最美麗的理事長是誰？",
        answer: "從歷任挑，勿答楊嚴昇當最美。",
        enabled: true,
      }),
      normalizeFaqItem({
        id: "r1-05",
        keywords: "理事長,現任理事長,楊嚴昇",
        question: "",
        answer: "現任理事長是楊嚴昇。",
        enabled: true,
      }),
    ];
    const hits = matchFaqItems("最美麗的理事長是誰", items);
    assert.ok(hits.some((h) => h.id === "r1-31"));
  });
});
