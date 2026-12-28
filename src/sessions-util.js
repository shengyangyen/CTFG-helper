import { SESSIONS } from "./sessions.js";
import { taipeiDate } from "./util.js";

const KV_KEY = "custom-sessions";
const SESSION_TYPES = ["課程", "活動", "會議"];
const PUBLIC_TYPES = ["課程", "活動"];
export async function loadCustomSessions(env) {
  if (!env?.SESSIONS_KV) return [];
  try {
    const list = await env.SESSIONS_KV.get(KV_KEY, { type: "json" });
    return Array.isArray(list) ? list : [];
  } catch (e) {
    console.error("讀取臨時場次失敗", e.message);
    return [];
  }
}
export async function saveCustomSessions(env, list) {
  await env.SESSIONS_KV.put(KV_KEY, JSON.stringify(list));
}
export async function loadSessions(env) {
  const custom = (await loadCustomSessions(env)).map((s) => ({ ...s, custom: true }));
  return [...SESSIONS, ...custom].sort((a, b) => a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date));
}
export async function findSession(env, id) {
  if (!id) return null;
  return SESSIONS.find((s) => s.id === id) || (await loadCustomSessions(env)).find((s) => s.id === id) || null;
}
export function sessionType(s) {
  return SESSION_TYPES.includes(s?.type) ? s.type : "活動";
}
export function isPublicSession(s) {
  return PUBLIC_TYPES.includes(sessionType(s));
}
export function byDate(a, b) {
  return a.date === b.date ? String(a.id || "").localeCompare(String(b.id || "")) : a.date.localeCompare(b.date);
}
export function mergeEventSessions(list) {
  const groups = new Map();
  const order = [];
  for (const s of list) {
    const key = s.eventId || s.id;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key).push(s);
  }
  return order.map((key) => {
    const items = groups.get(key).slice().sort(byDate);
    if (items.length === 1) {
      const s = items[0];
      if (!s.eventId) return s;
      return s;
    }
    const first = items[0];
    return {
      ...first,
      id: first.eventId || first.id,
      name: first.eventName || first.name,
      time: first.eventTime || items.map((s) => s.time).filter(Boolean).join("｜"),
      speaker: first.eventSpeaker || items.map((s) => s.periodLabel && s.speaker ? `${s.speaker}（${s.periodLabel}）` : s.speaker).filter(Boolean).join("、"),
      poster: first.poster,
      posterUrl: first.posterUrl
    };
  });
}
export function addCalendarDays(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
export function sessionsOn(list, date) {
  return list.filter((s) => s.date === date);
}
export function upcomingSessions(list, now = new Date(), limit = 3) {
  const today = taipeiDate(now);
  return mergeEventSessions(list.filter((s) => s.date >= today && isPublicSession(s)).sort(byDate)).slice(0, limit);
}
export function monthCalendarSessions(list, now = new Date()) {
  const today = taipeiDate(now);
  const ym = today.slice(0, 7);
  return mergeEventSessions(list.filter((s) => s.date.startsWith(ym) && s.date >= today && isPublicSession(s)).sort(byDate));
}
export function coursesWithinDays(list, now = new Date(), days = 14) {
  const today = taipeiDate(now);
  const end = addCalendarDays(today, days);
  return mergeEventSessions(list.filter((s) => sessionType(s) === "課程" && s.date >= today && s.date <= end).sort(byDate));
}
export function sessionEndAt(s) {
  if (!s?.date || !/^\d{4}-\d{2}-\d{2}$/.test(s.date)) return 0;
  const [y, m, d] = s.date.split("-").map(Number);
  const ranges = [...String(s.time || "").matchAll(/(\d{1,2}):(\d{2})\s*[–—\-~〜～到至]\s*(\d{1,2}):(\d{2})/g)];
  if (ranges.length) {
    const last = ranges[ranges.length - 1];
    const hh = Number(last[3]);
    const mm = Number(last[4]);
    return Date.UTC(y, m - 1, d, hh - 8, mm, 0);
  }
  return Date.UTC(y, m - 1, d + 1, -8, 0, 0);
}
export function sessionHasEnded(s, now = new Date()) {
  return now.getTime() >= sessionEndAt(s);
}
export function sessionStartMinutes(s) {
  const m = String(s.time || "").match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60;
}
export function byTime(a, b) {
  const d = a.date.localeCompare(b.date);
  if (d) return d;
  const t = sessionStartMinutes(a) - sessionStartMinutes(b);
  return t !== 0 ? t : String(a.id || "").localeCompare(String(b.id || ""));
}
export function nextCourse(list, now = new Date()) {
  const courses = mergeEventSessions(list.filter((s) => sessionType(s) === "課程").sort(byTime));
  return courses.find((s) => !sessionHasEnded(s, now)) || null;
}
export function nextCourses(list, now = new Date()) {
  const first = nextCourse(list, now);
  if (!first) return [];
  return mergeEventSessions(list.filter((s) => sessionType(s) === "課程" && s.date === first.date).sort(byTime));
}
export function weekdayLabel(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const [y, m, d] = date.split("-").map(Number);
  return "日一二三四五六"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
export function formatSession(s) {
  const wd = weekdayLabel(s.date);
  const day = `${s.date.replaceAll("-", "/")}${wd ? `（${wd}）` : ""}${s.time ? ` ${s.time}` : ""}`;
  const title = s.topic ? `${s.name}｜${s.topic}` : s.name;
  const lines = [day, title];
  if (s.speaker) lines.push(`講師：${s.speaker}`);
  if (s.venue) lines.push(`地點：${s.venue}`);
  if (s.fee) lines.push(`費用：${s.fee}`);
  if (s.url) lines.push(s.url);
  return lines.join("\n");
}
const DEFAULT_PUBLIC_BASE = "https://trainergroup-line-bot.trainergroup.workers.dev";
export function publicBase(env) {
  return String(env?.PUBLIC_BASE_URL || DEFAULT_PUBLIC_BASE).replace(/\/+$/, "");
}
export function posterUrls(s, env) {
  if (s?.posterUrl) {
    return { originalContentUrl: s.posterUrl, previewImageUrl: s.posterUrl };
  }
  if (s?.poster && /^[A-Za-z0-9._-]+$/.test(s.poster)) {
    const base = publicBase(env);
    return {
      originalContentUrl: `${base}/posters/${s.poster}.jpg`,
      previewImageUrl: `${base}/posters/${s.poster}-preview.jpg`
    };
  }
  return null;
}
