export async function callSheet(env, action, payload) {
  if (!env.SHEET_WEBAPP_URL) throw new Error("尚未設定 SHEET_WEBAPP_URL");
  let res = await fetch(env.SHEET_WEBAPP_URL, {
    method: "POST",
    // Apps Script 對 application/json 會有 CORS/轉址問題；用 text/plain 送 JSON 最穩
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret: env.SHEET_SHARED_SECRET, action, ...payload }),
    redirect: "manual"
  });
  for (let hop = 0; hop < 3 && res.status >= 300 && res.status < 400; hop++) {
    const location = res.headers.get("location");
    if (!location) break;
    res = await fetch(new URL(location, env.SHEET_WEBAPP_URL).toString(), { method: "GET", redirect: "manual" });
  }
  if (!res.ok) throw new Error(`試算表回應 ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(`試算表錯誤：${data.error}`);
  return data;
}
export function recordCheckin(env, record) {
  return callSheet(env, "checkin", { record });
}
export function getPoints(env, userId) {
  return callSheet(env, "points", { userId });
}
