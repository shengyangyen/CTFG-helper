/**
 * 主動開聊：開 15 分鐘聊天模式＋推一則可續聊的開場（非被動一句閃過）。
 * 排程自動 N2 仍可關；本模組供 Admin 手動／之後 Cron 呼叫。
 */

import { getPersonaById, personaIntroMessage, pickPersona } from "./banter-personas.js";
import {
  formatWindows,
  isInWindows,
  loadBanterConfig,
  startChatMode,
} from "./banter-store.js";
import { pushMessage } from "./line.js";
import { text } from "./messages.js";

/** 預設開場骨架：宣告在線＋話題鉤子＋邀請回覆 */
export function buildProactiveOpenerText({ persona, topicText = "" } = {}) {
  const name = persona?.name || "我";
  const custom = String(topicText || "").trim();
  const hook =
    custom ||
    `最近若你們在備課／帶課，有沒有哪一句開場或轉場，自己講完覺得「還行」但台下其實沒反應的？我這 15 分鐘都在，丟一句也行。`;

  const intro = persona
    ? personaIntroMessage(persona).split("\n")[0]
    : `嗨，我是${name}。`;

  return [
    intro,
    `我現在會在線大約 15 分鐘，想主動跟大家聊聊——直接回我就好，這段時間不必再 @。`,
    hook,
    `有空就接一下；沒看到也沒差，我先待這。`,
  ].join("\n");
}

/**
 * 開啟主動陪聊 session 並（可選）push。
 * @returns {Promise<{ ok: boolean, skipped?: string, dryRun?: boolean, groupId?: string, persona?: object, chatState?: object, messages?: object[], text?: string }>}
 */
export async function openProactiveBanter(
  env,
  { groupId, topicText = "", personaId = "", dryRun = false } = {},
  now = new Date(),
) {
  const gid = String(groupId || "").trim();
  if (!gid) return { ok: false, skipped: "missing_groupId" };

  const cfg = await loadBanterConfig(env);
  if (cfg.killSwitch) return { ok: false, skipped: "killSwitch", groupId: gid };
  if (!cfg.allowGroupIds.length || !cfg.allowGroupIds.includes(gid)) {
    return { ok: false, skipped: "not_allowlisted", groupId: gid };
  }
  if (!isInWindows(cfg.windows, now)) {
    return {
      ok: false,
      skipped: "outside_windows",
      groupId: gid,
      windows: formatWindows(cfg.windows),
    };
  }

  const persona = personaId ? getPersonaById(personaId) || pickPersona(cfg.forcePersonaId) : pickPersona(cfg.forcePersonaId);
  const opener = buildProactiveOpenerText({ persona, topicText });
  const messages = [text(opener)];
  const chatState = await startChatMode(env, gid, now, { personaId: persona.id });

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      groupId: gid,
      persona: { id: persona.id, name: persona.name },
      chatState,
      messages,
      text: opener,
    };
  }

  await pushMessage(env, gid, messages);
  return {
    ok: true,
    dryRun: false,
    groupId: gid,
    persona: { id: persona.id, name: persona.name },
    chatState,
    messages,
    text: opener,
  };
}
