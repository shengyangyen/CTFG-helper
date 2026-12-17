import { handleAccounting } from "./accounting.js";
import { handleAdmin } from "./admin.js";
import {
  BIRTHDAY_ASSET_PATH,
  runBirthdayOneshot,
  serveBirthdayAsset,
} from "./birthday-oneshot.js";
import { handleEvents } from "./bot.js";
import { handleCheckin } from "./checkin.js";
import { renderLiffPage } from "./liff-page.js";
import { HttpError, isHttpError, verifySignature } from "./line.js";
import { handleMemberGet, handleMemberSubmit } from "./member.js";
import { renderMemberPage } from "./member-page.js";
import { renderPortalPage } from "./portal.js";
import { getPoints } from "./sheet.js";
import { loadSessions } from "./sessions-util.js";

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}

export default {
  async scheduled(event, env, ctx) {
    // Cron：30 0 8 12 *（UTC）＝台北 12/8 08:30；邏輯內再閘日期／sent／kill
    const work = runBirthdayOneshot(env, { force: false, dryRun: false });
    if (ctx?.waitUntil) ctx.waitUntil(work);
    else await work;
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/webhook" && request.method === "POST") {
        const raw = await request.text();
        const ok = await verifySignature(env.LINE_CHANNEL_SECRET, raw, request.headers.get("x-line-signature"));
        if (!ok) return new Response("invalid signature", { status: 401 });
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return new Response("bad json", { status: 400 });
        }
        const work = handleEvents(body.events, env);
        if (ctx?.waitUntil) ctx.waitUntil(work);
        else await work;
        return new Response("ok");
      }
      if (url.pathname === "/liff" && request.method === "GET") {
        return new Response(renderLiffPage(env, await loadSessions(env)), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      if ((url.pathname === "/liff/member" || url.pathname === "/liff/member/") && request.method === "GET") {
        return new Response(renderMemberPage(env), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
      }
      if (url.pathname === "/api/member/get" && request.method === "POST") {
        return json(await handleMemberGet(request, env), 200, { "Cache-Control": "no-store" });
      }
      if (url.pathname === "/api/member" && request.method === "POST") {
        return json(await handleMemberSubmit(request, env), 200, { "Cache-Control": "no-store" });
      }
      if (url.pathname === "/api/checkin" && request.method === "POST") {
        return json(await handleCheckin(request, env));
      }
      // 營運診斷：驗證試算表鏈（需 MANUAL_PUSH_TOKEN），勿對外公開
      if (url.pathname === "/api/diag/sheet" && request.method === "POST") {
        const token = request.headers.get("x-manual-push-token") || "";
        if (!env.MANUAL_PUSH_TOKEN || token !== env.MANUAL_PUSH_TOKEN) {
          return json({ error: "forbidden" }, 403);
        }
        const data = await getPoints(env, "diag");
        return json({ ok: true, action: "points", data });
      }
      if (url.pathname === "/api/sessions" && request.method === "GET") {
        return json((await loadSessions(env)).map(({ id, name, date, speaker }) => ({ id, name, date, speaker })));
      }
      if (url.pathname === "/accounting" || url.pathname.startsWith("/accounting/")) {
        return await handleAccounting(request, env, url);
      }
      if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
        return await handleAdmin(request, env, url);
      }
      if (request.method === "GET" && /^\/posters\/[A-Za-z0-9._-]+\.jpg$/.test(url.pathname)) {
        const headers = new Headers({
          "Content-Type": "image/jpeg",
          "Cache-Control": "public, max-age=86400"
        });
        if (env.ASSETS) {
          const res = await env.ASSETS.fetch(request);
          if (res.ok) return new Response(res.body, { status: 200, headers });
        }
        if (env.SESSIONS_KV) {
          const name = url.pathname.slice("/posters/".length);
          const buf = await env.SESSIONS_KV.get(`poster:${name}`, { type: "arrayBuffer" });
          if (buf) return new Response(buf, { status: 200, headers });
        }
        return new Response("not found", { status: 404 });
      }
      if (url.pathname === BIRTHDAY_ASSET_PATH && request.method === "GET") {
        const res = await serveBirthdayAsset(env);
        if (res) return res;
        return new Response("birthday asset not uploaded", { status: 404 });
      }
      if (url.pathname === "/health") return new Response("ok");
      if ((url.pathname === "/" || url.pathname === "") && request.method === "GET") {
        return new Response(renderPortalPage(), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      return new Response("not found", { status: 404 });
    } catch (e) {
      if (isHttpError(e)) return json({ error: e.message }, e.status);
      const msg = String(e?.message || e);
      console.error("未預期錯誤", msg, e?.stack);
      // 試算表／簽到鏈：明確文案，不要吞成系統忙碌
      if (/試算表|SHEET_|sheet-timeout|AbortError/i.test(msg)) {
        return json({ error: "簽到寫入失敗，請稍後再試或找工作人員手寫簽到" }, 503);
      }
      // /api/* 回傳可辨識錯誤（截短），避免 LIFF 只看到含糊「系統忙碌」
      if (url.pathname.startsWith("/api/")) {
        const safe = msg.replace(/\s+/g, " ").slice(0, 160) || "未知錯誤";
        return json({ error: `簽到服務異常：${safe}` }, 500);
      }
      return json({ error: "系統忙碌，請稍後再試或找工作人員手寫簽到" }, 500);
    }
  }
};
