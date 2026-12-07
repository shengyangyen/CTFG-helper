import { HttpError } from "./line.js";

const RICH_MENU_KV_KEY = "richmenu:default.png";
const RICH_MENU_CONTENT_TYPE = "image/png";
const RICH_MENU_LABELS = ["近期活動", "最近課程", "我的點數", "入會"];
const RICH_MENU_SPEC = {
  size: { width: 2500, height: 843 },
  selected: true,
  name: "協會一對一選單",
  chatBarText: "選單",
  areas: RICH_MENU_LABELS.map((text2, i) => ({
    bounds: { x: i * 625, y: 0, width: 625, height: 843 },
    action: { type: "message", text: text2 }
  }))
};
export async function lineJson(env, url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,
      ...init.headers || {}
    }
  });
  const raw = await res.text();
  let data = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {};
  }
  if (!res.ok) throw new HttpError(502, "圖文選單設定失敗，請稍後再試");
  return data;
}
export async function setupRichMenu(env) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) throw new HttpError(503, "尚未設定 LINE 通道");
  if (!env.SESSIONS_KV) throw new HttpError(503, "尚未設定場次儲存空間（KV）");
  const image = await env.SESSIONS_KV.get(RICH_MENU_KV_KEY, { type: "arrayBuffer" });
  if (!image) throw new HttpError(503, "找不到選單圖片");
  const created = await lineJson(env, "https://api.line.me/v2/bot/richmenu", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(RICH_MENU_SPEC)
  });
  const id = created.richMenuId;
  if (!id) throw new HttpError(502, "建立選單未回傳編號");
  const uploaded = await fetch(`https://api-data.line.me/v2/bot/richmenu/${encodeURIComponent(id)}/content`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,
      "Content-Type": RICH_MENU_CONTENT_TYPE
    },
    body: image
  });
  if (!uploaded.ok) {
    console.error("上傳選單圖片失敗", uploaded.status);
    throw new HttpError(502, "上傳選單圖片失敗");
  }
  await lineJson(env, `https://api.line.me/v2/bot/user/all/richmenu/${encodeURIComponent(id)}`, { method: "POST" });
  return { richMenuId: id };
}
