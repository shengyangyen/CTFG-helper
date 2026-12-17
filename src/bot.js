import { buildBanterReply, shouldSkipCasualBanter } from "./banter.js";
import {
  getPersonaById,
  personaIntroMessage,
  personaOutroMessage,
  pickPersona,
} from "./banter-personas.js";
import {
  clearChatMode,
  loadBanterConfig,
  markChatFarewellSent,
  rememberGroupId,
  resolveChatMode,
  startChatMode,
} from "./banter-store.js";
import { replyMessage } from "./line.js";
import {
  calendarMessage,
  chatModeFarewellMessage,
  chatModeManualEndIdleMessage,
  chatModeStartedMessage,
  checkinMessage,
  comingClassMessage,
  helpMessage,
  joinMessage,
  memberFormMessage,
  nextCourseMessage,
  pointsInGroupMessage,
  pointsMessage,
  privacyNoticeMessage,
  text,
  trainerRegisterMessage,
  upcomingMessage,
} from "./messages.js";
import { loadSessions } from "./sessions-util.js";
import { getPoints } from "./sheet.js";

const KEYWORDS = ["近期活動", "最近課程", "行事曆", "上課囉", "入會", "講師登記", "新會員", "簽到", "我的點數"];
const CHAT_START = "上班";
const CHAT_END = "下班";

function pack(messages, defer) {
  return { messages, defer };
}

export function mentionsBot(message) {
  return Boolean(message?.mention?.mentionees?.some((m) => m.isSelf === true));
}

export function stripMentions(message) {
  let t = message.text || "";
  const ms = [...message.mention?.mentionees || []].sort((a, b) => b.index - a.index);
  for (const m of ms) t = t.slice(0, m.index) + t.slice(m.index + m.length);
  return t.trim();
}

export function matchKeyword(t) {
  const sorted = [...KEYWORDS].sort((a, b) => b.length - a.length);
  return sorted.find((k) => t.includes(k)) || null;
}

export function oneOnOneKeywords(env) {
  return (env.ONE_ON_ONE_KEYWORDS ?? "我的點數,近期活動,入會,最近課程,新會員").split(",").map((s) => s.trim()).filter(Boolean);
}

function isExactPhrase(content, phrase) {
  const t = String(content || "").trim();
  return t === phrase || (t.startsWith(phrase) && t.replace(phrase, "").trim() === "");
}

function farewellForState(state) {
  const persona = getPersonaById(state?.personaId);
  const line = personaOutroMessage(persona, chatModeFarewellMessage().text);
  return text(line);
}

async function keywordReply(kw, { inGroup, src, env, now }) {
  switch (kw) {
    case "近期活動":
      return upcomingMessage(await loadSessions(env), now, env);
    case "行事曆":
      return calendarMessage(await loadSessions(env), now, env);
    case "上課囉":
      return comingClassMessage(await loadSessions(env), now, env);
    case "最近課程":
      return inGroup ? [helpMessage()] : nextCourseMessage(await loadSessions(env), now, env);
    case "入會":
      return [joinMessage({ detailed: !inGroup })];
    case "講師登記":
      return [trainerRegisterMessage()];
    case "新會員":
      return [memberFormMessage(env)];
    case "簽到":
      return [checkinMessage(env, await loadSessions(env), now)];
    case "我的點數": {
      if (inGroup) return [pointsInGroupMessage()];
      if (!src.userId) return [pointsMessage(null)];
      try {
        const r = await getPoints(env, src.userId);
        return [pointsMessage(r, r.name)];
      } catch (e) {
        console.error("查點數失敗", e.message);
        return [{ type: "text", text: "點數暫時查不到，請稍後再試。" }];
      }
    }
    default:
      return null;
  }
}

export async function buildReply(event, env, now = new Date()) {
  const src = event.source || {};
  const inGroup = src.type === "group" || src.type === "room";
  const groupId = inGroup ? (src.groupId || src.roomId || null) : null;

  if (inGroup && groupId) {
    // 不 await 失敗阻擋主流程；錯誤只打 log
    rememberGroupId(env, groupId, now).catch((e) => console.error("記住 groupId 失敗", e.message));
  }

  if (event.type === "join" || event.type === "memberJoined") {
    return pack(env.GROUP_JOIN_GREETING === "false" ? null : [privacyNoticeMessage()]);
  }

  if (event.type !== "message" || event.message?.type !== "text") return pack(null);
  if (event.deliveryContext?.isRedelivery) return pack(null);

  // —— 私訊：維持原關鍵字路徑，不開 AI ——
  if (!inGroup) {
    const content = (event.message.text || "").trim();
    const kw = matchKeyword(content);
    if (!kw || !oneOnOneKeywords(env).includes(kw)) return pack(null);
    return pack(await keywordReply(kw, { inGroup: false, src, env, now }));
  }

  // —— 群組 ——
  const mentioned = mentionsBot(event.message);
  const content = mentioned ? stripMentions(event.message) : (event.message.text || "").trim();

  const chat = await resolveChatMode(env, groupId, now);
  const pendingFarewell = Boolean(chat.expired && chat.state && !chat.state.farewellSent);
  const timeoutFarewell = pendingFarewell ? farewellForState(chat.state) : null;
  if (pendingFarewell) {
    await markChatFarewellSent(env, groupId, chat.state);
    await clearChatMode(env, groupId);
    // 純逾時＋沒 @：只回該人格退場台詞（不 push）；有 @ 則退場句與本則回覆一併 reply
    if (!mentioned) return pack([timeoutFarewell]);
  }

  const chatActive = chat.active;
  const withFarewell = (msgs) => (pendingFarewell ? [timeoutFarewell, ...(msgs || [])].slice(0, 5) : msgs);

  if (!mentioned && !chatActive) return pack(null);

  // 手動結束（需 @）：@我 下班
  if (mentioned && isExactPhrase(content, CHAT_END)) {
    if (chatActive) {
      const endMsg = farewellForState(chat.state);
      await clearChatMode(env, groupId);
      return pack([endMsg]);
    }
    return pack(withFarewell([chatModeManualEndIdleMessage()]));
  }

  // 開啟聊天模式（需 @）：@我 上班 → 隨機／強制抽人格 → 先自我介紹 → session 鎖定
  if (mentioned && isExactPhrase(content, CHAT_START)) {
    const cfg = await loadBanterConfig(env);
    const persona = pickPersona(cfg.forcePersonaId);
    await startChatMode(env, groupId, now, { personaId: persona.id });
    return pack(withFarewell([
      text(personaIntroMessage(persona)),
      chatModeStartedMessage(),
    ]));
  }

  // 關鍵字優先（聊天模式內免 @ 也可）
  const kw = matchKeyword(content);
  if (kw) return pack(withFarewell(await keywordReply(kw, { inGroup: true, src, env, now })));

  // 有 @ 或聊天模式中 → AI；白名單外靜默（有 @ 則給 help）
  // 聊天模式內未 @：低密度閒聊可挑答略過（重要問題仍答）
  if (mentioned || chatActive) {
    if (!content) return pack(withFarewell(mentioned ? [helpMessage()] : null));
    if (chatActive && !mentioned && shouldSkipCasualBanter(content, { mentioned: false })) {
      console.log(JSON.stringify({ tag: "banter_skip_casual", len: content.length }));
      return pack(withFarewell(null));
    }
    const personaId = chatActive ? chat.state?.personaId : undefined;
    const banter = await buildBanterReply(env, { content, groupId, personaId }, now);
    if (banter?.messages) return pack(withFarewell(banter.messages), banter.defer);
    return pack(withFarewell(mentioned ? [helpMessage()] : null), banter?.defer);
  }

  return pack(null);
}

export async function handleEvents(events, env, now = new Date()) {
  const results = [];
  for (const ev of events || []) {
    try {
      const t0 = Date.now();
      const { messages, defer } = await buildReply(ev, env, now);
      const buildMs = Date.now() - t0;
      if (messages && ev.replyToken) {
        const tReply = Date.now();
        await replyMessage(env, ev.replyToken, messages);
        const replyMs = Date.now() - tReply;
        if (defer) {
          try {
            await defer();
          } catch (e) {
            console.error("banter defer 失敗", e.message);
          }
        }
        console.log(JSON.stringify({ tag: "webhook_event_timing", buildMs, replyMs, totalMs: Date.now() - t0 }));
        results.push({ eventId: ev.webhookEventId, replied: true });
      } else {
        if (defer) {
          try {
            await defer();
          } catch (e) {
            console.error("banter defer 失敗", e.message);
          }
        }
        results.push({ eventId: ev.webhookEventId, replied: false });
      }
    } catch (e) {
      console.error("處理事件失敗", e.message);
      results.push({ eventId: ev.webhookEventId, replied: false, error: true });
    }
  }
  return results;
}
