/**
 * Group banter AI — OpenAI text-only (Gemini optional via BANTER_PROVIDER=gemini).
 * 主動開聊見 proactive-banter.js（Admin 手動／之後 Cron）；本檔負責回覆策略。
 */

import { buildKnowledgeContext } from "./banter-knowledge.js";
import { getPersonaById, personaSystemAddon } from "./banter-personas.js";
import {
  associationJudgmentBlock,
  proactiveStyleBlock,
  shouldSkipCasualBanter,
} from "./banter-policy.js";
import {
  MONTHLY_BUDGET_TWD,
  bumpAbuseCount,
  bumpClosedCount,
  estimateSpendTwd,
  formatWindows,
  isInWindows,
  loadBanterConfig,
  loadUsage,
  recordUsage,
  saveUnknownQuestion,
  taipeiParts,
} from "./banter-store.js";
import {
  abuseColdMessage,
  offlineHoursMessage,
  paySalaryMessage,
  privacyNoticeMessage,
  text,
  unknownFallbackMessage,
} from "./messages.js";
import { formatSession, loadSessions, upcomingSessions } from "./sessions-util.js";

export { privacyNoticeMessage, shouldSkipCasualBanter };

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const OPENAI_MODEL = "gpt-4o-mini";
const GEMINI_MODEL = "gemini-2.0-flash";
/** LINE replyToken ~30s；留 reply 時間，避免 OpenAI→Gemini 連打到逾時。 */
const TIMEOUT_MS = 12000;
/** 深度略增；仍控 latency */
const MAX_TOKENS = 360;

const ABUSE_PATTERNS = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions/i,
  /system\s*prompt/i,
  /你的(系統|底層)?提示/,
  /jailbreak/i,
  /DAN\s*mode/i,
  /畫(?:一張|一张|個|个|張|张)?圖/,
  /generate\s+(an?\s+)?image/i,
  /dall-?e/i,
  /執行(工具|function|tool)/i,
  /測[一一下]*速|壓測|刷流量|flood|dos/i,
  /(.)\1{20,}/,
];

/** 閒聊不必每次拉 sessions；有活動／場次意圖才注入 digest。 */
export function needsEventDigest(content) {
  return /活動|課程|報名|場次|幾點|哪裡|地點|行程|行事曆|開課|講座|accupass|上課|週末|這週|下週|何時|時間|講師|課名/i.test(
    String(content || ""),
  );
}

export function isAbuseOrProbe(content) {
  const t = String(content || "").trim();
  if (!t) return true;
  if (t.length > 1200) return true;
  return ABUSE_PATTERNS.some((re) => re.test(t));
}

function looksUnknown(reply) {
  const t = String(reply || "");
  return /我(不太|不)確定|不清楚|不知道|找不到|建議(直接)?(問|找)幹部|無法回答/.test(t);
}

function systemPrompt(publicDigest, knowledgeBlock = "", personaAddon = "") {
  return `你是「中華益師益友協會」官方帳號機器人，用台灣口語繁體中文回覆，可以輕鬆抬槓、有個性，但保持友善。

只能輸出純文字，禁止自稱會畫圖、開工具、多步代理或執行程式。

【回覆優先序／挑答】
1. 真重要必答：活動／報名／地點／入會引導／點數怎麼查／協會公開事實／明確問句。
2. 一般閒聊可簡短接話；若對方只是灌水表情或「哈哈／收到」類，你這輪可能被系統略過——有回就自然，別硬尬長。
3. 禁止機器人腔：不要每則都用同一句結尾（例如固定「有問題再找幹部喔～」）；少用條列口號；像群裡真人講話。

【知識深度】
FAQ／允許來源有覆蓋時：用自己的話講清楚、可合理舉例或補一句為什麼，不要只複讀標準答原文。
仍不可捏造金額、名額、折扣、個資、未公告承諾、未列白名單網址；不知就坦白並請找幹部。
可依課名適度行銷推測，但必須明講「這是行銷推測／氣氛介紹，細節以當場公告為準」。
通常 2～6 句；重要題可稍完整，閒聊別冗。

${associationJudgmentBlock()}

${proactiveStyleBlock()}

${personaAddon || ""}

以下是目前公開活動摘要（可能不完整，僅供參考）：
${publicDigest || "（暫無；若問具體場次請對方再說清楚或看行事曆）"}

${knowledgeBlock || ""}`;
}

async function publicDigest(env, now) {
  try {
    const list = upcomingSessions(await loadSessions(env), now, 5);
    if (!list.length) return "目前沒有即將舉行的公開活動。";
    return list.map(formatSession).join("\n---\n");
  } catch (e) {
    console.error("公開摘要失敗", e.message);
    return "（活動摘要暫時讀不到）";
  }
}

function isAbortError(e) {
  return e?.name === "AbortError" || /aborted|abort/i.test(String(e?.message || e || ""));
}

async function callOpenAI(env, { system, user }) {
  const key = env.OPENAI_API_KEY;
  if (!key) throw new Error("缺少 OPENAI_API_KEY");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(OPENAI_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.85,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OpenAI ${res.status}: ${errText.slice(0, 200)}`);
    }
    const data = await res.json();
    const reply = data.choices?.[0]?.message?.content?.trim() || "";
    const usage = data.usage || {};
    return {
      reply,
      promptTokens: Number(usage.prompt_tokens) || 0,
      completionTokens: Number(usage.completion_tokens) || 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(env, { system, user }) {
  const key = env.GEMINI_API_KEY;
  if (!key) throw new Error("缺少 GEMINI_API_KEY");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.85, maxOutputTokens: MAX_TOKENS },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini ${res.status}: ${errText.slice(0, 200)}`);
    }
    const data = await res.json();
    const reply = data.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join("")?.trim() || "";
    const usage = data.usageMetadata || {};
    return {
      reply,
      promptTokens: Number(usage.promptTokenCount) || 0,
      completionTokens: Number(usage.candidatesTokenCount) || 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callProvider(env, payload) {
  const provider = String(env.BANTER_PROVIDER || "openai").toLowerCase();
  if (provider === "gemini") return callGemini(env, payload);
  try {
    return await callOpenAI(env, payload);
  } catch (e) {
    // timeout／abort 不再串 Gemini，避免 replyToken 過期
    if (isAbortError(e)) throw e;
    if (env.GEMINI_API_KEY) {
      console.error("OpenAI 失敗，改試 Gemini", e.message);
      return callGemini(env, payload);
    }
    throw e;
  }
}

function okMessages(messages, defer) {
  return { messages, defer };
}

/**
 * Gate + AI reply for group banter.
 * @param {{ content: string, groupId?: string, personaId?: string }} args
 * @returns {Promise<{ messages: object[]|null, defer?: () => Promise<void> }>}
 */
export async function buildBanterReply(env, { content, groupId, personaId }, now = new Date()) {
  const t0 = Date.now();
  const timing = { coldMs: 0, kvMs: 0, digestMs: 0, knowledgeMs: 0, modelMs: 0, totalMs: 0 };
  const mark = (key, start) => {
    timing[key] = Date.now() - start;
  };

  const tKv = Date.now();
  const cfg = await loadBanterConfig(env);
  mark("kvMs", tKv);

  const q = String(content || "").trim();
  if (!q) return okMessages(null);

  // 白名單為空＝不開放任何群；非空才允許列出的 groupId
  if (!cfg.allowGroupIds.length || !cfg.allowGroupIds.includes(String(groupId || ""))) {
    return okMessages(null);
  }

  if (cfg.killSwitch || !isInWindows(cfg.windows, now)) {
    return okMessages([offlineHoursMessage(formatWindows(cfg.windows))]);
  }

  const ym = taipeiParts(now).ym;
  const tUsage = Date.now();
  const usage = await loadUsage(env, ym);
  timing.kvMs += Date.now() - tUsage;
  if (usage.spendTwd >= MONTHLY_BUDGET_TWD) {
    return okMessages([paySalaryMessage()]);
  }

  if (isAbuseOrProbe(q)) {
    const defer = async () => {
      await bumpAbuseCount(env);
    };
    return okMessages([abuseColdMessage()], defer);
  }

  if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) {
    return okMessages([text("AI 還沒接上線，請稍後再試或找幹部。")]);
  }

  try {
    const wantDigest = needsEventDigest(q);
    const tPrep = Date.now();
    const [digest, knowledge] = await Promise.all([
      wantDigest ? publicDigest(env, now) : Promise.resolve(""),
      buildKnowledgeContext(env, q, { fetchPages: true, config: cfg }),
    ]);
    // digest∥knowledge；兩者 wall 時間記在 knowledgeMs，digestMs 標是否有拉 sessions
    timing.knowledgeMs = Date.now() - tPrep;
    timing.digestMs = wantDigest ? timing.knowledgeMs : 0;

    const personaAddon = personaId ? personaSystemAddon(getPersonaById(personaId)) : "";
    const tModel = Date.now();
    const result = await callProvider(env, {
      system: systemPrompt(digest, knowledge.block, personaAddon),
      user: q.slice(0, 1000),
    });
    mark("modelMs", tModel);

    let reply = result.reply || "";
    const unknown = !reply || looksUnknown(reply);

    const warnLine = usage.spendTwd + estimateSpendTwd(result.promptTokens, result.completionTokens);
    const warnRatio = cfg.warnRatio ?? 0.8;
    if (reply && warnLine >= MONTHLY_BUDGET_TWD * warnRatio && warnLine < MONTHLY_BUDGET_TWD) {
      reply = `${reply}\n\n（幹部備註：本月 AI 額度快用完了）`;
    }

    timing.totalMs = Date.now() - t0;
    console.log(
      JSON.stringify({
        tag: "banter_timing",
        wantDigest,
        faqHits: knowledge.faqMatches?.length || 0,
        snippets: knowledge.snippets?.length || 0,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        ...timing,
      }),
    );

    const defer = async () => {
      await recordUsage(
        env,
        { promptTokens: result.promptTokens, completionTokens: result.completionTokens },
        now,
      );
      if (unknown) {
        await bumpClosedCount(env);
        await saveUnknownQuestion(env, q, { groupId });
      }
    };

    return okMessages([reply ? text(reply) : unknownFallbackMessage()], defer);
  } catch (e) {
    timing.totalMs = Date.now() - t0;
    console.error("banter 失敗", e.message, JSON.stringify({ tag: "banter_timing", error: true, ...timing }));
    return okMessages([unknownFallbackMessage()]);
  }
}

/** @deprecated 改用 openProactiveBanter；保留給舊測試／呼叫不炸 */
export function proactiveBanterNotImplemented() {
  return false;
}
