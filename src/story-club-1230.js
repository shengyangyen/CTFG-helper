/**
 * 12/30 故事課之王：轉送既有圖卡＋原文文案。
 * 圖走 KV＋公開 GET（同 12/27）；不生圖、不改抬槓純文字路徑。
 * 本次只託管；ops 路由預留，呼叫端未核准前不要 push。
 */

import { pushMessage } from "./line.js";

export const STORY_CLUB_1230_KV_KEY = "asset:1230-story-club-card.png";
export const STORY_CLUB_1230_PREVIEW_KV_KEY = "asset:1230-story-club-card-preview.jpg";
export const STORY_CLUB_1230_ASSET_PATH = "/assets/1230-story-club-card.png";
export const STORY_CLUB_1230_PREVIEW_PATH = "/assets/1230-story-club-card-preview.jpg";
export const STORY_CLUB_1230_PUSH_PATH = "/ops/1230-card-push";
export const TEST_GROUP_ID = "C5ca8da7ac23ee35ad30c249e428f314d";
export const FORMAL_GROUP_ID = "C8026ee265f64fcdac369de53649f9e7c";

/** LINE previewImageUrl 上限 1 MB；原圖 PNG ~1.02MB，另備 JPEG preview。 */
export const LINE_PREVIEW_MAX_BYTES = 1_000_000;
export const LINE_ORIGINAL_MAX_BYTES = 10_000_000;

export const STORY_CLUB_1230_COPY = `12/30（三）晚上 19:30，邀請大家一起上線，共同參與《故事課之王》線上讀書會 📖

「即使人生挫賽了，也要為它找到值得獎賞的理由。」
年底了，給自己一個半小時，和一群人一起讀一本書。這場由楊嚴昇帶領，不用準備，邊聽邊聊就好。

🕢 12/30（三）19:30–21:00｜Zoom 線上
👉 活動通報名：https://www.accupass.com/event/2612140217067491576120
報名後，線上會議資訊會由活動通提供。

📚 想以協會會友價購買許榮哲老師《故事課之王》的朋友：
協會會友價 270 元／本（原價 380 元）

LINE 官方帳號：@yno2510t
中華益師益友協會`;

export function storyClub1230ImageUrls(env) {
  const base = String(env?.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return {
    originalContentUrl: `${base}${STORY_CLUB_1230_ASSET_PATH}`,
    previewImageUrl: `${base}${STORY_CLUB_1230_PREVIEW_PATH}`,
  };
}

/** 群組較好讀：先圖後文，報名連結留在最後一則。 */
export function buildStoryClub1230Messages(env, copy = STORY_CLUB_1230_COPY) {
  const urls = storyClub1230ImageUrls(env);
  return [
    {
      type: "image",
      originalContentUrl: urls.originalContentUrl,
      previewImageUrl: urls.previewImageUrl,
    },
    {
      type: "text",
      text: String(copy).slice(0, 5000),
    },
  ];
}

function assetContentType(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return "image/jpeg";
  if (u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return "image/png";
  return "application/octet-stream";
}

async function serveKvImage(env, kvKey) {
  if (!env?.SESSIONS_KV) return null;
  const buf = await env.SESSIONS_KV.get(kvKey, { type: "arrayBuffer" });
  if (!buf) return null;
  return new Response(buf, {
    status: 200,
    headers: {
      "Content-Type": assetContentType(buf),
      "Cache-Control": "public, max-age=86400",
    },
  });
}

export async function serveStoryClub1230Asset(env) {
  return serveKvImage(env, STORY_CLUB_1230_KV_KEY);
}

export async function serveStoryClub1230Preview(env) {
  return serveKvImage(env, STORY_CLUB_1230_PREVIEW_KV_KEY);
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bearerToken(request) {
  const h = String(request.headers.get("authorization") || "");
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
}

/**
 * Token 閘手動 push。預設只准測試群；正式群需 confirmFormal=true。
 * 本輪只託管圖卡，不要呼叫這條路由。
 */
export async function handleStoryClub1230Push(request, env) {
  const expected = String(env?.MANUAL_PUSH_TOKEN || "");
  if (!expected) {
    return { status: 503, body: { error: "缺少 MANUAL_PUSH_TOKEN" } };
  }
  if (!timingSafeEqualStr(bearerToken(request), expected)) {
    return { status: 401, body: { error: "unauthorized" } };
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const dryRun = Boolean(body?.dryRun);
  const confirmFormal = Boolean(body?.confirmFormal);
  const requested = String(body?.groupId || TEST_GROUP_ID).trim();
  if (requested !== TEST_GROUP_ID && requested !== FORMAL_GROUP_ID) {
    return { status: 400, body: { error: "groupId 不在允許清單" } };
  }
  if (requested === FORMAL_GROUP_ID && !confirmFormal) {
    return { status: 403, body: { error: "正式群需 confirmFormal=true" } };
  }

  const messages = buildStoryClub1230Messages(env);
  const urls = storyClub1230ImageUrls(env);
  if (dryRun) {
    return {
      status: 200,
      body: {
        ok: true,
        dryRun: true,
        groupId: requested,
        order: "image_then_text",
        imageUrl: urls.originalContentUrl,
        previewImageUrl: urls.previewImageUrl,
        text: STORY_CLUB_1230_COPY,
        messageCount: messages.length,
        pushCalls: 0,
      },
    };
  }

  const line = await pushMessage(env, requested, messages);
  return {
    status: 200,
    body: {
      ok: true,
      dryRun: false,
      groupId: requested,
      order: "image_then_text",
      imageUrl: urls.originalContentUrl,
      previewImageUrl: urls.previewImageUrl,
      text: STORY_CLUB_1230_COPY,
      messageCount: messages.length,
      pushCalls: 1,
      sentMessages: line?.sentMessages || [],
    },
  };
}
