/**
 * Group banter AI — OpenAI text-only (Gemini optional via BANTER_PROVIDER=gemini).
 * N2 proactive banter: intentionally not implemented this round.
 */

import { buildKnowledgeContext } from "./banter-knowledge.js";
import { getPersonaById, personaSystemAddon } from "./banter-personas.js";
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

export { privacyNoticeMessage };

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const OPENAI_MODEL = "gpt-4o-mini";
const GEMINI_MODEL = "gemini-2.0-flash";
const TIMEOUT_MS = 20000;
const MAX_TOKENS = 400;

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

可答：協會相關活動訊息與地點、報名方式、怎麼查點數（引導私訊輸入「我的點數」）、公開活動資訊、輕鬆聊天、以及下方 FAQ／允許來源內的事實。
可依課名適度推測內容作行銷介紹，但必須明講「這是行銷推測／氣氛介紹，細節以當場公告為準」；不可捏造金額、名額、折扣、個資或未公告承諾。
不可：金額細節、會籍細節、個資、簽到／會員資料、替幹部做決定、亂承諾優惠或名額；禁止引用未列在白名單的網址或編造網頁內容。
不知道就坦白說不知並請對方找幹部；時間地點以公開活動摘要／該場公告為準，不要硬編場次。

${personaAddon || ""}

以下是目前公開活動摘要（可能不完整，僅供參考）：
${publicDigest || "（暫無）"}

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
        temperature: 0.7,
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
        generationConfig: { temperature: 0.7, maxOutputTokens: MAX_TOKENS },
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
    if (env.GEMINI_API_KEY) {
      console.error("OpenAI 失敗，改試 Gemini", e.message);
      return callGemini(env, payload);
    }
    throw e;
  }
}

/**
 * Gate + AI reply for group banter.
 * @param {{ content: string, groupId?: string, personaId?: string }} args
 * @returns {Promise<object[]|null>} LINE messages or null (silent)
 */
export async function buildBanterReply(env, { content, groupId, personaId }, now = new Date()) {
  const cfg = await loadBanterConfig(env);
  const q = String(content || "").trim();
  if (!q) return null;

  // 白名單為空＝不開放任何群；非空才允許列出的 groupId
  if (!cfg.allowGroupIds.length || !cfg.allowGroupIds.includes(String(groupId || ""))) {
    return null;
  }

  if (cfg.killSwitch || !isInWindows(cfg.windows, now)) {
    return [offlineHoursMessage(formatWindows(cfg.windows))];
  }

  const ym = taipeiParts(now).ym;
  const usage = await loadUsage(env, ym);
  if (usage.spendTwd >= MONTHLY_BUDGET_TWD) {
    return [paySalaryMessage()];
  }

  if (isAbuseOrProbe(q)) {
    await bumpAbuseCount(env);
    return [abuseColdMessage()];
  }

  if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) {
    return [text("AI 還沒接上線，請稍後再試或找幹部。")];
  }

  try {
    const digest = await publicDigest(env, now);
    const knowledge = await buildKnowledgeContext(env, q, { fetchPages: true });
    const personaAddon = personaId ? personaSystemAddon(getPersonaById(personaId)) : "";
    const result = await callProvider(env, {
      system: systemPrompt(digest, knowledge.block, personaAddon),
      user: q.slice(0, 1000),
    });
    await recordUsage(
      env,
      { promptTokens: result.promptTokens, completionTokens: result.completionTokens },
      now,
    );

    let reply = result.reply || "";
    if (!reply) {
      await bumpClosedCount(env);
      await saveUnknownQuestion(env, q, { groupId });
      return [unknownFallbackMessage()];
    }

    if (looksUnknown(reply)) {
      await bumpClosedCount(env);
      await saveUnknownQuestion(env, q, { groupId });
    }

    const warnLine = usage.spendTwd + estimateSpendTwd(result.promptTokens, result.completionTokens);
    const warnRatio = cfg.warnRatio ?? 0.8;
    if (warnLine >= MONTHLY_BUDGET_TWD * warnRatio && warnLine < MONTHLY_BUDGET_TWD) {
      reply = `${reply}\n\n（幹部備註：本月 AI 額度快用完了）`;
    }

    return [text(reply)];
  } catch (e) {
    console.error("banter 失敗", e.message);
    return [unknownFallbackMessage()];
  }
}

/** TODO(N2): cron / scheduled push to open banter — deferred this round. */
export function proactiveBanterNotImplemented() {
  return false;
}
