import { handleAccounting } from "./accounting.js";
import { handleAdmin } from "./admin.js";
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
import { handleEvents } from "./bot.js";
import { handleCheckin } from "./checkin.js";
import { renderLiffPage } from "./liff-page.js";
import { HttpError, isHttpError, verifySignature } from "./line.js";
import { handleMemberGet, handleMemberSubmit } from "./member.js";
import { renderMemberPage } from "./member-page.js";
import { renderPortalPage } from "./portal.js";
import { getPoints, recordCheckin } from "./sheet.js";
import { loadSessions } from "./sessions-util.js";

/** 部署指紋：用來確認手機打到的是這版 Worker，不是舊 host／cache */
const CTFG_BUILD = "bank-bal-45";

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-CTFG-Build": CTFG_BUILD,
      ...extra,
    },
  });
}

function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-CTFG-Build": CTFG_BUILD,
      ...extra,
    },
  });
}

function requireDiagToken(request, env) {
  const token = request.headers.get("x-manual-push-token") || "";
  if (!env.MANUAL_PUSH_TOKEN || token !== env.MANUAL_PUSH_TOKEN) {
    throw new HttpError(403, "forbidden");
  }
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
        return html(renderLiffPage(env, await loadSessions(env)));
      }
      if ((url.pathname === "/liff/member" || url.pathname === "/liff/member/") && request.method === "GET") {
        return html(renderMemberPage(env));
      }
      if (url.pathname === "/api/member/get" && request.method === "POST") {
        return json(await handleMemberGet(request, env));
      }
      if (url.pathname === "/api/member" && request.method === "POST") {
        return json(await handleMemberSubmit(request, env));
      }
      if (url.pathname === "/api/checkin" && request.method === "POST") {
        // 強制錯誤（僅 diag token）：證明 catch 不再回「系統忙碌」
        if (url.searchParams.get("forceError") === "1") {
          requireDiagToken(request, env);
          throw new Error("forced-checkin-error-for-diag");
        }
        return json(await handleCheckin(request, env));
      }
      // 營運診斷：驗證試算表／LIFF endpoint（需 MANUAL_PUSH_TOKEN）
      if (url.pathname === "/api/diag/sheet" && request.method === "POST") {
        requireDiagToken(request, env);
        let body = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        const action = String(body.action || "points");
        if (action === "checkin") {
          const data = await recordCheckin(env, {
            timestamp: new Date().toISOString(),
            sessionId: "diag",
            sessionName: "diag",
            sessionDate: "2099-01-01",
            name: "diag",
            phone3: "",
            userId: "diag",
            displayName: "diag",
            role: "單場",
          });
          return json({ ok: true, action: "checkin", build: CTFG_BUILD, host: url.host, data });
        }
        const data = await getPoints(env, "diag");
        return json({ ok: true, action: "points", build: CTFG_BUILD, host: url.host, data });
      }
      if (url.pathname === "/api/diag/liff" && request.method === "GET") {
        requireDiagToken(request, env);
        const token = env.LINE_CHANNEL_ACCESS_TOKEN;
        if (!token) throw new HttpError(503, "缺少 LINE_CHANNEL_ACCESS_TOKEN");
        const res = await fetch("https://api.line.me/liff/v1/apps", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const text = await res.text();
        let apps;
        try {
          apps = JSON.parse(text);
        } catch {
          throw new HttpError(502, `LIFF API 非 JSON（${res.status}）`);
        }
        if (!res.ok) throw new HttpError(502, `LIFF API ${res.status}: ${text.slice(0, 160)}`);
        const list = Array.isArray(apps) ? apps : apps?.apps || [];
        const mapped = list.map((a) => ({
          liffId: a.liffId || a.liff_id,
          view: a.view,
          description: a.description,
        }));
        return json({
          ok: true,
          build: CTFG_BUILD,
          workerHost: url.host,
          expectedEndpoint: `${url.origin}/liff`,
          apps: mapped,
        });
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
      if (url.pathname === "/health") return new Response("ok");
      if ((url.pathname === "/" || url.pathname === "") && request.method === "GET") {
        return new Response(renderPortalPage(), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      return new Response("not found", { status: 404 });
    } catch (e) {
      if (isHttpError(e)) return json({ error: e.message, build: CTFG_BUILD }, e.status);
      const msg = String(e?.message || e);
      console.error("未預期錯誤", { path: url.pathname, msg, stack: e?.stack });
      if (/試算表|SHEET_|sheet-timeout|AbortError/i.test(msg)) {
        return json({ error: "簽到寫入失敗，請稍後再試或找工作人員手寫簽到", build: CTFG_BUILD }, 503);
      }
      // 不再回「系統忙碌」——任何路徑都給可辨識文案＋build，方便對版
      const safe = msg.replace(/\s+/g, " ").slice(0, 160) || "未知錯誤";
      return json(
        {
          error: `服務異常（${url.pathname}）：${safe}`,
          build: CTFG_BUILD,
        },
        500
      );
    }
  }
};
