const enc = new TextEncoder();
export function base64FromBytes(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
}
export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function signBody(channelSecret, rawBody) {
  const key = await crypto.subtle.importKey("raw", enc.encode(channelSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  return base64FromBytes(sig);
}
export async function verifySignature(channelSecret, rawBody, signature) {
  if (!channelSecret || !signature) return false;
  const expected = await signBody(channelSecret, rawBody);
  return timingSafeEqual(expected, signature);
}
export async function replyMessage(env, replyToken, messages) {
  const res = await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`
    },
    body: JSON.stringify({ replyToken, messages: messages.slice(0, 5) })
  });
  if (!res.ok) {
    const text2 = await res.text().catch(() => "");
    console.error("reply 失敗", res.status, text2.slice(0, 300));
  }
  return res.ok;
}
export async function verifyIdToken(env, idToken) {
  if (!idToken) throw new HttpError(401, "缺少登入資訊，請從 LINE 內開啟簽到頁");
  const body = new URLSearchParams({ id_token: idToken, client_id: env.LINE_LOGIN_CHANNEL_ID || "" });
  const res = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!res.ok) throw new HttpError(401, "登入已過期，請關閉簽到頁後重新掃描 QR code");
  const data = await res.json();
  if (!data.sub) throw new HttpError(401, "無法辨識 LINE 帳號");
  return { userId: data.sub, displayName: data.name || "" };
}
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
};
