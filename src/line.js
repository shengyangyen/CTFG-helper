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

/** Push to a user or group/room id. Counts against Messaging API push quota. */
export async function pushMessage(env, to, messages) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) throw new HttpError(503, "缺少 LINE_CHANNEL_ACCESS_TOKEN");
  if (!to) throw new HttpError(400, "缺少 push 目標");
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,
    },
    body: JSON.stringify({ to: String(to), messages: messages.slice(0, 5) }),
  });
  if (!res.ok) {
    const text2 = await res.text().catch(() => "");
    console.error("push 失敗", res.status, text2.slice(0, 300));
    throw new HttpError(502, `LINE push 失敗（${res.status}）`);
  }
  try {
    return await res.json();
  } catch {
    return { ok: true };
  }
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
  let data;
  try {
    data = await res.json();
  } catch {
    throw new HttpError(401, "登入驗證回應異常，請關閉簽到頁後重新開啟");
  }
  if (!data.sub) throw new HttpError(401, "無法辨識 LINE 帳號");
  return { userId: data.sub, displayName: data.name || "" };
}
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Bundler 偶爾複製 class 會讓 instanceof 失效；用 status／name 當備援。 */
export function isHttpError(e) {
  return e instanceof HttpError || (e != null && e.name === "HttpError" && typeof e.status === "number");
}
