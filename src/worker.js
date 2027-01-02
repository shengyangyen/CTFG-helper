import { handleAccounting } from "./accounting.js";
import { handleAdmin } from "./admin.js";
import { ANNOUNCE_ASSET_PATH_RE, runDueAnnouncements, serveAnnounceAsset } from "./announce.js";
import { LINE_GROUP_MEMBERS_PATH, handleLineGroupMembersCount } from "./line-group-members.js";
import { LINE_QUOTA_PATH, handleLineQuota } from "./line-quota.js";
import {
  BIRTHDAY_ASSET_PATH,
  runBirthdayOneshot,
  serveBirthdayAsset,
} from "./birthday-oneshot.js";
import {
  TEACHER_BOOST_1227_ASSET_PATH,
  TEACHER_BOOST_1227_PREVIEW_PATH,
  TEACHER_BOOST_1227_PUSH_PATH,
  handleTeacherBoost1227Push,
  serveTeacherBoost1227Asset,
  serveTeacherBoost1227Preview,
} from "./teacher-boost-1227.js";
import {
  STORY_CLUB_1230_ASSET_PATH,
  STORY_CLUB_1230_PREVIEW_PATH,
  STORY_CLUB_1230_PUSH_PATH,
  handleStoryClub1230Push,
  serveStoryClub1230Asset,
  serveStoryClub1230Preview,
} from "./story-club-1230.js";
import { handleEvents } from "./bot.js";
import { handleCheckin } from "./checkin.js";
import { renderLiffPage } from "./liff-page.js";
import { HttpError, verifySignature } from "./line.js";
import { handleMemberGet, handleMemberSubmit } from "./member.js";
import { renderMemberPage } from "./member-page.js";
import { renderPortalPage } from "./portal.js";
import { loadSessions } from "./sessions-util.js";

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}

export default {
  async scheduled(event, env, ctx) {
    // 生日：30 0 8 12 *（UTC）＝台北 12/8 08:30；邏輯內再閘日期／sent／kill
    // 公告排程：每 5 分鐘檢查到期工作；不碰 12/27、12/30 既有 ops 路徑
    const work = Promise.all([
      runBirthdayOneshot(env, { force: false, dryRun: false }),
      runDueAnnouncements(env).catch((e) => {
        console.error("公告排程失敗", e.message);
        return { ok: false, error: e.message };
      }),
    ]);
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
        return new Response(renderLiffPage(env, await loadSessions(env)), { headers: { "Content-Type": "text/html; charset=utf-8" } });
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
      if (url.pathname === TEACHER_BOOST_1227_ASSET_PATH && request.method === "GET") {
        const res = await serveTeacherBoost1227Asset(env);
        if (res) return res;
        return new Response("1227 card asset not uploaded", { status: 404 });
      }
      if (url.pathname === TEACHER_BOOST_1227_PREVIEW_PATH && request.method === "GET") {
        const res = await serveTeacherBoost1227Preview(env);
        if (res) return res;
        return new Response("1227 card preview not uploaded", { status: 404 });
      }
      if (url.pathname === TEACHER_BOOST_1227_PUSH_PATH && request.method === "POST") {
        const result = await handleTeacherBoost1227Push(request, env);
        return json(result.body, result.status);
      }
      if (url.pathname === STORY_CLUB_1230_ASSET_PATH && request.method === "GET") {
        const res = await serveStoryClub1230Asset(env);
        if (res) return res;
        return new Response("1230 card asset not uploaded", { status: 404 });
      }
      if (url.pathname === STORY_CLUB_1230_PREVIEW_PATH && request.method === "GET") {
        const res = await serveStoryClub1230Preview(env);
        if (res) return res;
        return new Response("1230 card preview not uploaded", { status: 404 });
      }
      if (url.pathname === STORY_CLUB_1230_PUSH_PATH && request.method === "POST") {
        const result = await handleStoryClub1230Push(request, env);
        return json(result.body, result.status);
      }
      if (url.pathname === LINE_QUOTA_PATH && request.method === "GET") {
        const result = await handleLineQuota(request, env);
        return json(result.body, result.status);
      }
      if (url.pathname === LINE_GROUP_MEMBERS_PATH && request.method === "GET") {
        const result = await handleLineGroupMembersCount(request, env);
        return json(result.body, result.status);
      }
      if (request.method === "GET" && ANNOUNCE_ASSET_PATH_RE.test(url.pathname)) {
        const res = await serveAnnounceAsset(env, url.pathname);
        if (res) return res;
        return new Response("announce asset not found", { status: 404 });
      }
      if (url.pathname === "/health") return new Response("ok");
      if ((url.pathname === "/" || url.pathname === "") && request.method === "GET") {
        return new Response(renderPortalPage(), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      return new Response("not found", { status: 404 });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error("未預期錯誤", e.message);
      return json({ error: "系統忙碌，請稍後再試或找工作人員手寫簽到" }, 500);
    }
  }
};
