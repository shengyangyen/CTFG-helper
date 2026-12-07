/**
 * 一次性生日賀卡：2026-12-08 08:30（台北）→ push 正式群。
 * Cron（UTC）：30 0 8 12 *
 * 送出後標記 sent；killed／env 可緊急取消。不會每天亂推。
 */

import { pushMessage } from "./line.js";
import { taipeiParts } from "./banter-store.js";

export const BIRTHDAY_ONESHOT_KEY = "oneshot:birthday:2026-12-08";
export const BIRTHDAY_ASSET_KV_KEY = "asset:birthday-2026-12-08.png";
export const BIRTHDAY_ASSET_PATH = "/assets/birthday-2026-12-08.png";
export const BIRTHDAY_ONESHOT_DATE = "2026-12-08"; // Taipei calendar date
export const FORMAL_GROUP_ID = "C8026ee265f64fcdac369de53649f9e7c";
export const BIRTHDAY_NAMES = ["楊嚴昇", "徐鳳美", "陳芸琪"];

export function defaultBirthdayOneshotState() {
  return {
    enabled: true,
    killed: false,
    dryRun: false,
    sent: false,
    sentAt: null,
    groupId: FORMAL_GROUP_ID,
    names: [...BIRTHDAY_NAMES],
    lastError: null,
    updatedAt: null,
  };
}

export async function loadBirthdayOneshotState(env) {
  const base = defaultBirthdayOneshotState();
  if (!env?.SESSIONS_KV) return base;
  try {
    const raw = await env.SESSIONS_KV.get(BIRTHDAY_ONESHOT_KEY, { type: "json" });
    if (!raw || typeof raw !== "object") return base;
    return {
      ...base,
      ...raw,
      names: Array.isArray(raw.names) && raw.names.length ? raw.names.map(String) : base.names,
      groupId: String(raw.groupId || base.groupId),
      enabled: raw.enabled !== false,
      killed: Boolean(raw.killed),
      dryRun: Boolean(raw.dryRun),
      sent: Boolean(raw.sent),
    };
  } catch (e) {
    console.error("讀 birthday oneshot 失敗", e.message);
    return base;
  }
}

export async function saveBirthdayOneshotState(env, state) {
  const next = {
    ...defaultBirthdayOneshotState(),
    ...state,
    updatedAt: new Date().toISOString(),
  };
  await env.SESSIONS_KV.put(BIRTHDAY_ONESHOT_KEY, JSON.stringify(next));
  return next;
}

/** Taipei ymd === 2026-12-08 and local hour:minute within ±1 of 08:30 */
export function isBirthdayOneshotWindow(now = new Date()) {
  const p = taipeiParts(now);
  if (`${p.year}-${p.month}-${p.day}` !== BIRTHDAY_ONESHOT_DATE) return false;
  const mins = p.hour * 60 + p.minute;
  const target = 8 * 60 + 30;
  return Math.abs(mins - target) <= 1;
}

export function birthdayImageUrl(env) {
  const base = String(env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return `${base}${BIRTHDAY_ASSET_PATH}`;
}

export function birthdayBlessingText(names = BIRTHDAY_NAMES) {
  const list = names.join("、");
  return `🎂 生日快樂

親愛的 ${list}：

今天想代表中華益師益友協會，誠心祝福你們生日快樂。
謝謝你們一路以來的付出與陪伴；願新的一歲身心安好、所願漸漸成真，也願益師這條路上，我們繼續彼此溫暖、一起向前。

中華益師益友協會 敬上`;
}

export function buildBirthdayMessages(env, names = BIRTHDAY_NAMES) {
  const url = birthdayImageUrl(env);
  return [
    {
      type: "image",
      originalContentUrl: url,
      previewImageUrl: url,
    },
    {
      type: "text",
      text: birthdayBlessingText(names).slice(0, 5000),
    },
  ];
}

function isStagingEnv(env) {
  return String(env.PUBLIC_BASE_URL || "").includes("staging");
}

/**
 * @param {{ force?: boolean, dryRun?: boolean }} opts
 * force：略過時間窗（僅 Admin 手動／測試）
 * dryRun：組訊息但不 push
 */
export async function runBirthdayOneshot(env, opts = {}) {
  const force = Boolean(opts.force);
  const dryRunOpt = Boolean(opts.dryRun);
  const now = opts.now instanceof Date ? opts.now : new Date();
  const state = await loadBirthdayOneshotState(env);

  if (String(env.BIRTHDAY_ONESHOT_KILL || "").toLowerCase() === "true" || state.killed) {
    return { ok: false, skipped: "killed", state };
  }
  if (!state.enabled) return { ok: false, skipped: "disabled", state };
  if (state.sent && !force) return { ok: false, skipped: "already_sent", state };
  if (!force && !isBirthdayOneshotWindow(now)) {
    return { ok: false, skipped: "outside_window", state, taipei: taipeiParts(now) };
  }

  // staging 排程不自動推正式群（避免誤推）；Admin force+dryRun 可預覽
  if (isStagingEnv(env) && !force) {
    return { ok: false, skipped: "staging_no_auto_push", state };
  }

  const groupId = String(state.groupId || FORMAL_GROUP_ID);
  if (groupId !== FORMAL_GROUP_ID && !force) {
    // 硬閘：非 force 時只准正式群
    return { ok: false, skipped: "group_mismatch", state, groupId };
  }

  const names = state.names?.length ? state.names : BIRTHDAY_NAMES;
  const messages = buildBirthdayMessages(env, names);
  const dryRun = dryRunOpt || state.dryRun;

  if (dryRun) {
    console.log("birthday oneshot dry-run", { groupId, names, image: birthdayImageUrl(env) });
    return {
      ok: true,
      dryRun: true,
      groupId,
      names,
      messageCount: messages.length,
      pushCalls: 0,
      imageUrl: birthdayImageUrl(env),
      text: birthdayBlessingText(names),
      state,
    };
  }

  try {
    await pushMessage(env, groupId, messages);
    const next = await saveBirthdayOneshotState(env, {
      ...state,
      sent: true,
      sentAt: now.toISOString(),
      lastError: null,
    });
    console.log("birthday oneshot sent", { groupId, names });
    return {
      ok: true,
      dryRun: false,
      groupId,
      names,
      messageCount: messages.length,
      pushCalls: 1,
      imageUrl: birthdayImageUrl(env),
      text: birthdayBlessingText(names),
      state: next,
    };
  } catch (e) {
    const next = await saveBirthdayOneshotState(env, {
      ...state,
      lastError: String(e.message || e).slice(0, 300),
    });
    console.error("birthday oneshot 失敗", e.message);
    return { ok: false, error: e.message, state: next };
  }
}

function birthdayAssetContentType(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return "image/jpeg";
  if (u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return "image/png";
  return "image/png";
}

export async function serveBirthdayAsset(env) {
  if (!env?.SESSIONS_KV) return null;
  const buf = await env.SESSIONS_KV.get(BIRTHDAY_ASSET_KV_KEY, { type: "arrayBuffer" });
  if (!buf) return null;
  return new Response(buf, {
    status: 200,
    headers: {
      "Content-Type": birthdayAssetContentType(buf),
      "Cache-Control": "public, max-age=86400",
    },
  });
}
