/**
 * 12/27 講師功力加持日：轉送既有圖卡＋原文文案。
 * 圖走 KV＋公開 GET（同生日／海報）；不生圖、不改抬槓純文字路徑。
 */

import { pushMessage } from "./line.js";

export const TEACHER_BOOST_1227_KV_KEY = "asset:1227-teacher-boost-card.png";
export const TEACHER_BOOST_1227_PREVIEW_KV_KEY = "asset:1227-teacher-boost-card-preview.jpg";
export const TEACHER_BOOST_1227_ASSET_PATH = "/assets/1227-teacher-boost-card.png";
export const TEACHER_BOOST_1227_PREVIEW_PATH = "/assets/1227-teacher-boost-card-preview.jpg";
export const TEACHER_BOOST_1227_PUSH_PATH = "/ops/1227-card-push";
export const TEST_GROUP_ID = "C5ca8da7ac23ee35ad30c249e428f314d";
export const FORMAL_GROUP_ID = "C8026ee265f64fcdac369de53649f9e7c";

/** LINE previewImageUrl 上限 1 MB；原圖 PNG ~997KB，另備 JPEG preview。 */
export const LINE_PREVIEW_MAX_BYTES = 1_000_000;
export const LINE_ORIGINAL_MAX_BYTES = 10_000_000;

export const TEACHER_BOOST_1227_COPY = `各位老師好：

這個星期日 12/27，邀請大家一起進入協會教室，參加「講師功力加持日」。

📅 12/27（日）09:00–17:30
📍 台北市忠孝西路一段72號8樓之14（協會教室）

☀️ 上午｜孫育芝老師
由線上讀書會強化講師組織力與引導力：怎麼排流程、怎麼提問、怎麼讓學員願意開口。

🌤️ 下午｜徐鳳美老師
從幽默元素強化講師運課力與感染力：讓氣氛鬆下來，內容更容易被聽進去。

一整天和夥伴坐在同一個教室裡交流，帶走幾個回到自己課堂上就能用的做法，也讓彼此在台上更能發揮影響力。

👉 請填寫報名表單：
https://docs.google.com/forms/d/1nVNkyIm9rlyag9LnhnEySBDu8cbLE8yqOR8Oo1hdJVM/viewform

填寫時若有任何問題，歡迎私訊 LINE 官方帳號 @yno2510t。
期待 12/27 在教室見到大家！

中華益師益友協會`;

export function teacherBoost1227ImageUrls(env) {
  const base = String(env?.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return {
    originalContentUrl: `${base}${TEACHER_BOOST_1227_ASSET_PATH}`,
    previewImageUrl: `${base}${TEACHER_BOOST_1227_PREVIEW_PATH}`,
  };
}

/** 群組較好讀：先圖後文，報名連結留在最後一則。 */
export function buildTeacherBoost1227Messages(env, copy = TEACHER_BOOST_1227_COPY) {
  const urls = teacherBoost1227ImageUrls(env);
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

export async function serveTeacherBoost1227Asset(env) {
  return serveKvImage(env, TEACHER_BOOST_1227_KV_KEY);
}

export async function serveTeacherBoost1227Preview(env) {
  return serveKvImage(env, TEACHER_BOOST_1227_PREVIEW_KV_KEY);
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
 * Token 閘手動 push。預設只准測試群；正式群需 confirmFormal=true（今晚 20:00 才用）。
 */
export async function handleTeacherBoost1227Push(request, env) {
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

  const messages = buildTeacherBoost1227Messages(env);
  const urls = teacherBoost1227ImageUrls(env);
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
        text: TEACHER_BOOST_1227_COPY,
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
      text: TEACHER_BOOST_1227_COPY,
      messageCount: messages.length,
      pushCalls: 1,
      sentMessages: line?.sentMessages || [],
    },
  };
}
