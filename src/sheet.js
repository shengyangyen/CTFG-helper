import { HttpError } from "./line.js";

const SHEET_TIMEOUT_MS = 20_000;
const SHEET_RETRIES = 1;

function sheetUrlMeta(url) {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname.slice(0, 48)}`;
  } catch {
    return "(invalid SHEET_WEBAPP_URL)";
  }
}

async function fetchSheetOnce(env, action, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("sheet-timeout"), SHEET_TIMEOUT_MS);
  try {
    let res = await fetch(env.SHEET_WEBAPP_URL, {
      method: "POST",
      // Apps Script 對 application/json 會有 CORS/轉址問題；用 text/plain 送 JSON 最穩
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret: env.SHEET_SHARED_SECRET, action, ...payload }),
      redirect: "manual",
      signal: controller.signal
    });
    for (let hop = 0; hop < 3 && res.status >= 300 && res.status < 400; hop++) {
      const location = res.headers.get("location");
      if (!location) break;
      res = await fetch(new URL(location, env.SHEET_WEBAPP_URL).toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal
      });
    }
    const text = await res.text();
    if (!res.ok) {
      throw new HttpError(503, `試算表回應 ${res.status}（${sheetUrlMeta(env.SHEET_WEBAPP_URL)}）`);
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      const preview = text.replace(/\s+/g, " ").slice(0, 120);
      console.error("試算表非 JSON", res.status, preview);
      throw new HttpError(503, "試算表回應格式錯誤，請稍後再試或找工作人員手寫簽到");
    }
    if (data?.error) throw new HttpError(503, `試算表錯誤：${data.error}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function callSheet(env, action, payload) {
  if (!env.SHEET_WEBAPP_URL) throw new HttpError(503, "尚未設定 SHEET_WEBAPP_URL");
  if (!env.SHEET_SHARED_SECRET) throw new HttpError(503, "尚未設定 SHEET_SHARED_SECRET");

  let lastErr;
  for (let attempt = 0; attempt <= SHEET_RETRIES; attempt++) {
    try {
      return await fetchSheetOnce(env, action, payload);
    } catch (e) {
      lastErr = e;
      if (e instanceof HttpError && e.status !== 503) throw e;
      const msg = String(e?.message || e);
      const abort = e?.name === "AbortError" || msg.includes("sheet-timeout");
      const retriable =
        abort ||
        e instanceof TypeError ||
        (e instanceof HttpError && /^試算表回應 5/.test(e.message));
      console.error("callSheet 失敗", { action, attempt, message: msg, retriable });
      if (!retriable || attempt === SHEET_RETRIES) break;
    }
  }
  if (lastErr instanceof HttpError) throw lastErr;
  const msg = String(lastErr?.message || lastErr);
  if (msg.includes("sheet-timeout") || lastErr?.name === "AbortError") {
    throw new HttpError(503, "試算表逾時，請稍後再試或找工作人員手寫簽到");
  }
  throw new HttpError(503, "試算表連線失敗，請稍後再試或找工作人員手寫簽到");
}

export function recordCheckin(env, record) {
  return callSheet(env, "checkin", { record });
}
export function getPoints(env, userId) {
  return callSheet(env, "points", { userId });
}
