/** KV helpers for group banter config / usage / unknowns / chat-mode. */

export const BANTER_CONFIG_KEY = "banter:config";
export const MONTHLY_BUDGET_TWD = 300;
export const DEFAULT_WARN_RATIO = 0.8;
export const CHAT_MODE_MS = 15 * 60 * 1000;
export const CHAT_MODE_KV_TTL_SEC = 20 * 60;
export const UNKNOWN_TTL_SEC = 7 * 24 * 3600;

const DOW_LABELS = ["日", "一", "二", "三", "四", "五", "六"];

export function defaultBanterConfig() {
  return {
    killSwitch: true,
    windows: [],
    allowGroupIds: [],
    /** 允許 banter 參考的 https URL（白名單）；空＝禁止引用外部網頁 */
    allowedReferenceUrls: [],
    warnRatio: DEFAULT_WARN_RATIO,
    // N2 定時主動開聊：本輪不做，開關預設關
    proactiveBanterEnabled: false,
    /** Admin 強制測試人格 id；空＝開 session 時隨機 */
    forcePersonaId: "",
    closedCount: 0,
    abuseCount: 0,
    updatedAt: null,
  };
}

export async function loadBanterConfig(env) {
  const base = defaultBanterConfig();
  if (!env?.SESSIONS_KV) return base;
  try {
    const raw = await env.SESSIONS_KV.get(BANTER_CONFIG_KEY, { type: "json" });
    if (!raw || typeof raw !== "object") return base;
    return {
      ...base,
      ...raw,
      windows: Array.isArray(raw.windows) ? raw.windows : [],
      allowGroupIds: Array.isArray(raw.allowGroupIds) ? raw.allowGroupIds.map(String) : [],
      allowedReferenceUrls: Array.isArray(raw.allowedReferenceUrls)
        ? raw.allowedReferenceUrls.map(String)
        : [],
      warnRatio: typeof raw.warnRatio === "number" ? raw.warnRatio : DEFAULT_WARN_RATIO,
      killSwitch: Boolean(raw.killSwitch),
      proactiveBanterEnabled: Boolean(raw.proactiveBanterEnabled),
      forcePersonaId: raw.forcePersonaId != null ? String(raw.forcePersonaId) : "",
      closedCount: Number(raw.closedCount) || 0,
      abuseCount: Number(raw.abuseCount) || 0,
    };
  } catch (e) {
    console.error("讀 banter config 失敗", e.message);
    return base;
  }
}

export async function saveBanterConfig(env, config) {
  const next = {
    ...defaultBanterConfig(),
    ...config,
    windows: Array.isArray(config.windows) ? config.windows : [],
    allowGroupIds: Array.isArray(config.allowGroupIds) ? config.allowGroupIds.map(String) : [],
    allowedReferenceUrls: Array.isArray(config.allowedReferenceUrls)
      ? config.allowedReferenceUrls.map(String)
      : [],
    updatedAt: new Date().toISOString(),
  };
  await env.SESSIONS_KV.put(BANTER_CONFIG_KEY, JSON.stringify(next));
  return next;
}

/** Asia/Taipei wall-clock parts. */
export function taipeiParts(now = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const map = {};
  for (const p of fmt.formatToParts(now)) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    dow: weekdayMap[map.weekday] ?? 0,
    hour: Number(map.hour),
    minute: Number(map.minute),
    ym: `${map.year}-${map.month}`,
    ymd: `${map.year}-${map.month}-${map.day}`,
    hm: `${map.hour}:${map.minute}`,
  };
}

function parseHm(hm) {
  const m = String(hm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function normalizeWindow(w) {
  const dow = Number(w?.dow);
  const start = String(w?.start || "").trim();
  const end = String(w?.end || "").trim();
  if (!Number.isInteger(dow) || dow < 0 || dow > 6) return null;
  if (parseHm(start) == null || parseHm(end) == null) return null;
  if (parseHm(end) <= parseHm(start)) return null;
  return { dow, start, end };
}

export function isInWindows(windows, now = new Date()) {
  if (!Array.isArray(windows) || !windows.length) return false;
  const p = taipeiParts(now);
  const mins = p.hour * 60 + p.minute;
  return windows.some((w) => {
    const n = normalizeWindow(w);
    if (!n || n.dow !== p.dow) return false;
    const a = parseHm(n.start);
    const b = parseHm(n.end);
    return mins >= a && mins < b;
  });
}

export function formatWindows(windows) {
  if (!windows?.length) return "（尚未設定時段）";
  return windows
    .map((w) => {
      const n = normalizeWindow(w);
      if (!n) return null;
      return `週${DOW_LABELS[n.dow]} ${n.start}–${n.end}`;
    })
    .filter(Boolean)
    .join("、");
}

function usageKey(ym) {
  return `banter:usage:${ym}`;
}

export async function loadUsage(env, ym) {
  const empty = { ym, promptTokens: 0, completionTokens: 0, calls: 0, spendTwd: 0 };
  if (!env?.SESSIONS_KV) return empty;
  try {
    const raw = await env.SESSIONS_KV.get(usageKey(ym), { type: "json" });
    if (!raw || typeof raw !== "object") return empty;
    return {
      ym,
      promptTokens: Number(raw.promptTokens) || 0,
      completionTokens: Number(raw.completionTokens) || 0,
      calls: Number(raw.calls) || 0,
      spendTwd: Number(raw.spendTwd) || 0,
    };
  } catch {
    return empty;
  }
}

/** Rough gpt-4o-mini USD→TWD estimate. */
export function estimateSpendTwd(promptTokens, completionTokens) {
  const usd = (promptTokens / 1e6) * 0.15 + (completionTokens / 1e6) * 0.6;
  return Math.round(usd * 32 * 1000) / 1000;
}

export async function recordUsage(env, { promptTokens = 0, completionTokens = 0 }, now = new Date()) {
  if (!env?.SESSIONS_KV) return null;
  const ym = taipeiParts(now).ym;
  const cur = await loadUsage(env, ym);
  const next = {
    ym,
    promptTokens: cur.promptTokens + promptTokens,
    completionTokens: cur.completionTokens + completionTokens,
    calls: cur.calls + 1,
    spendTwd: 0,
  };
  next.spendTwd = estimateSpendTwd(next.promptTokens, next.completionTokens);
  await env.SESSIONS_KV.put(usageKey(ym), JSON.stringify(next));
  return next;
}

export async function bumpClosedCount(env) {
  const cfg = await loadBanterConfig(env);
  cfg.closedCount = (Number(cfg.closedCount) || 0) + 1;
  return saveBanterConfig(env, cfg);
}

export async function bumpAbuseCount(env) {
  const cfg = await loadBanterConfig(env);
  cfg.abuseCount = (Number(cfg.abuseCount) || 0) + 1;
  return saveBanterConfig(env, cfg);
}

function unknownKey(id) {
  return `banter:unknown:${id}`;
}

export async function saveUnknownQuestion(env, question, meta = {}) {
  if (!env?.SESSIONS_KV) return null;
  const id = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
  const item = {
    id,
    question: String(question || "").slice(0, 500),
    groupId: meta.groupId || null,
    at: new Date().toISOString(),
  };
  await env.SESSIONS_KV.put(unknownKey(id), JSON.stringify(item), { expirationTtl: UNKNOWN_TTL_SEC });
  return item;
}

export async function listUnknownQuestions(env, limit = 50) {
  if (!env?.SESSIONS_KV) return [];
  const list = await env.SESSIONS_KV.list({ prefix: "banter:unknown:", limit: Math.min(limit, 100) });
  const items = [];
  for (const k of list.keys || []) {
    try {
      const v = await env.SESSIONS_KV.get(k.name, { type: "json" });
      if (v) items.push(v);
    } catch {
      /* skip */
    }
  }
  items.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  return items;
}

export async function deleteUnknownQuestion(env, id) {
  if (!env?.SESSIONS_KV || !id) return;
  await env.SESSIONS_KV.delete(unknownKey(id));
}

function chatKey(groupId) {
  return `banter:chat:${groupId}`;
}

export async function getChatMode(env, groupId) {
  if (!env?.SESSIONS_KV || !groupId) return null;
  try {
    return (await env.SESSIONS_KV.get(chatKey(groupId), { type: "json" })) || null;
  } catch {
    return null;
  }
}

/**
 * @param {{ personaId?: string }} [opts]
 */
export async function startChatMode(env, groupId, now = new Date(), opts = {}) {
  const startedAt = now.getTime();
  const expiresAt = startedAt + CHAT_MODE_MS;
  const personaId = opts.personaId != null ? String(opts.personaId) : "";
  const state = {
    startedAt,
    expiresAt,
    farewellSent: false,
    ...(personaId ? { personaId } : {}),
  };
  await env.SESSIONS_KV.put(chatKey(groupId), JSON.stringify(state), {
    expirationTtl: CHAT_MODE_KV_TTL_SEC,
  });
  return state;
}

export async function clearChatMode(env, groupId) {
  if (!env?.SESSIONS_KV || !groupId) return;
  await env.SESSIONS_KV.delete(chatKey(groupId));
}

export async function markChatFarewellSent(env, groupId, state) {
  if (!env?.SESSIONS_KV || !groupId || !state) return;
  const next = { ...state, farewellSent: true };
  const remainMs = Math.max(0, (state.expiresAt || 0) + 5 * 60 * 1000 - Date.now());
  const ttl = Math.max(60, Math.ceil(remainMs / 1000));
  await env.SESSIONS_KV.put(chatKey(groupId), JSON.stringify(next), { expirationTtl: ttl });
  return next;
}

/**
 * Resolve chat-mode status for a group.
 * Non-sliding 15-min window from start.
 */
export async function resolveChatMode(env, groupId, now = new Date()) {
  const state = await getChatMode(env, groupId);
  if (!state) return { active: false, expired: false, state: null };
  if (now.getTime() < Number(state.expiresAt || 0)) {
    return { active: true, expired: false, state };
  }
  return { active: false, expired: true, state };
}

const RECENT_GROUP_TTL_SEC = 7 * 24 * 3600;
const RECENT_GROUP_PREFIX = "banter:last-group:";

/** 只存 groupId（不含 userId／訊息內容），供白名單設定用。 */
export async function rememberGroupId(env, groupId, now = new Date()) {
  if (!env?.SESSIONS_KV || !groupId) return;
  const id = String(groupId);
  // 拒絕明顯不像 LINE group/room id 的值
  if (!/^[CRU][0-9a-f]{32}$/i.test(id) && !/^[A-Za-z0-9_-]{10,64}$/.test(id)) return;
  const at = now.toISOString();
  const key = `${RECENT_GROUP_PREFIX}${now.getTime()}-${id.slice(-6)}`;
  await env.SESSIONS_KV.put(key, JSON.stringify({ groupId: id, at }), {
    expirationTtl: RECENT_GROUP_TTL_SEC,
  });
  // 也打一行 log（Observability）；勿含個資
  console.log(`groupId ${id}`);
}

export async function listRecentGroupIds(env, limit = 20) {
  if (!env?.SESSIONS_KV) return [];
  const list = await env.SESSIONS_KV.list({ prefix: RECENT_GROUP_PREFIX, limit: 100 });
  const raw = [];
  for (const k of list.keys || []) {
    try {
      const v = await env.SESSIONS_KV.get(k.name, { type: "json" });
      if (v?.groupId) raw.push({ groupId: String(v.groupId), at: v.at || null });
    } catch {
      /* skip */
    }
  }
  raw.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  const items = [];
  const seen = new Set();
  for (const row of raw) {
    if (seen.has(row.groupId)) continue;
    seen.add(row.groupId);
    items.push(row);
    if (items.length >= limit) break;
  }
  return items;
}
