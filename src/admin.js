import {
  ensurePolicyFaqItems,
  loadFaqItems,
  normalizeFaqItem,
  normalizeReferenceUrls,
  saveFaqItems,
} from "./banter-knowledge.js";
import {
  MONTHLY_BUDGET_TWD,
  deleteUnknownQuestion,
  formatWindows,
  listRecentGroupIds,
  listUnknownQuestions,
  loadBanterConfig,
  loadUsage,
  normalizeWindow,
  saveBanterConfig,
  taipeiParts,
} from "./banter-store.js";
import { listBanterPersonas, getPersonaById } from "./banter-personas.js";
import { openProactiveBanter } from "./proactive-banter.js";
import {
  BIRTHDAY_NAMES,
  FORMAL_GROUP_ID,
  birthdayBlessingText,
  birthdayImageUrl,
  loadBirthdayOneshotState,
  runBirthdayOneshot,
  saveBirthdayOneshotState,
} from "./birthday-oneshot.js";
import { HttpError } from "./line.js";
import { liffUrl } from "./messages.js";
import { qrMatrix, qrSvg } from "./qr.js";
import { setupRichMenu } from "./richmenu.js";
import {
  findSession,
  loadCustomSessions,
  loadSessions,
  saveCustomSessions,
} from "./sessions-util.js";

const COOKIE = "tg_admin";
const MAX_AGE = 30 * 24 * 3600;
const enc2 = new TextEncoder();
const FONT = `"Microsoft JhengHei","微軟正黑體","Noto Sans TC","PingFang TC",sans-serif`;
const ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Admin 模組目錄。之後可在 env／KV 掛 per-page 密碼（authEnvKey），
 * 由 requireModuleAccess 擴充，不必改路由結構。
 */
export const ADMIN_MODULES = [
  {
    id: "checkin",
    path: "/admin/checkin",
    title: "簽到／活動",
    hint: "新增場次、QR、活動列表",
    authEnvKey: "ADMIN_PAGE_CHECKIN_PASSWORD",
  },
  {
    id: "banter",
    path: "/admin/banter",
    title: "群組抬槓",
    hint: "一鍵關閉、groupId 白名單、時段、用量",
    authEnvKey: "ADMIN_PAGE_BANTER_PASSWORD",
  },
  {
    id: "faq",
    path: "/admin/faq",
    title: "協會知識庫 FAQ",
    hint: "關鍵字／問題、標準答、類別、啟用",
    authEnvKey: "ADMIN_PAGE_FAQ_PASSWORD",
  },
  {
    id: "references",
    path: "/admin/references",
    title: "允許參考網站",
    hint: "官網＋講師個人頁（幹部逐一加 https）；空白＝禁止外部網頁",
    authEnvKey: "ADMIN_PAGE_REFERENCES_PASSWORD",
  },
  {
    id: "unknown",
    path: "/admin/unknown",
    title: "未知問題／工具",
    hint: "近 7 天未知問題、圖文選單",
    authEnvKey: "ADMIN_PAGE_UNKNOWN_PASSWORD",
  },
];

async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc2.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc2.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function makeToken(env, now = Date.now()) {
  const exp = Math.floor(now / 1e3) + MAX_AGE;
  return `${exp}.${await hmacHex(env.ADMIN_PASSWORD, `admin:${exp}`)}`;
}
async function isLoggedIn(request, env, now = Date.now()) {
  if (!env.ADMIN_PASSWORD) return false;
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)tg_admin=([0-9]+)\.([0-9a-f]{64})/);
  if (!m) return false;
  if (Number(m[1]) < now / 1e3) return false;
  return safeEqual(await hmacHex(env.ADMIN_PASSWORD, `admin:${m[1]}`), m[2]);
}
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

/**
 * 全域登入＋預留 per-page 密碼掛點。
 * 目前：有 ADMIN_PASSWORD cookie 即通過。
 * 之後：若 env[module.authEnvKey] 有值，可再驗 `tg_admin_page_<id>` cookie。
 */
async function requireModuleAccess(request, env, moduleId, now = Date.now()) {
  const mod = ADMIN_MODULES.find((m) => m.id === moduleId) || null;
  if (!(await isLoggedIn(request, env, now))) {
    return { ok: false, module: mod, reason: "login" };
  }
  // TODO(per-page-auth): if (mod?.authEnvKey && env[mod.authEnvKey]) verify page cookie
  return { ok: true, module: mod };
}

const html = (body, status = 200, headers = {}) => new Response(body, {
  status,
  headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin", ...headers },
});
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const redirect = (to, headers = {}) => new Response(null, { status: 303, headers: { Location: to, ...headers } });

function page(title, body) {
  return `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}｜中華益師益友協會</title>
<style>
body{font-family:${FONT};margin:0;background:#f6f7f5;color:#222;font-size:17px}
main{max-width:640px;margin:0 auto;padding:20px 16px 48px}
h1{font-size:24px;margin:8px 0 4px} h2{font-size:18px;margin:20px 0 8px} .sub{color:#666;margin:0 0 16px;font-size:14px}
.card{background:#fff;border-radius:14px;padding:16px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
label{display:block;font-weight:700;margin:14px 0 6px} .hint{font-weight:400;color:#888;font-size:14px}
input,select{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #ccc;border-radius:10px;background:#fff}
button,.btn{display:inline-block;font:inherit;font-weight:700;padding:12px 18px;border:0;border-radius:12px;background:#06c755;color:#fff;text-decoration:none;cursor:pointer}
button.full{width:100%;margin-top:20px} .btn.gray,button.gray{background:#e9ecea;color:#333} button.red{background:#fdecec;color:#a11}
.msg{margin-top:12px;padding:12px;border-radius:10px;white-space:pre-line} .err{background:#fdecec;color:#a11} .ok{background:#e7f8ee;color:#05683a}
ul.list{list-style:none;padding:0;margin:0} ul.list li{background:#fff;border-radius:12px;padding:12px 14px;margin:8px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.meta{flex:1;min-width:200px} .meta b{display:block} .meta small{color:#777} .tag{font-size:12px;background:#fff4d6;color:#8a5a00;border-radius:6px;padding:2px 6px;margin-left:6px}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.nav-mods{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 16px}
.nav-mods a{font-size:13px;color:#05683a;text-decoration:none;background:#e7f8ee;padding:6px 10px;border-radius:999px}
.nav-mods a.active{background:#05683a;color:#fff}
.mod-grid{display:grid;gap:12px;margin-top:8px}
.mod-link{display:block;background:#fff;border-radius:14px;padding:16px;box-shadow:0 1px 3px rgba(0,0,0,.08);text-decoration:none;color:inherit}
.mod-link:hover{outline:2px solid #cfead9}
.mod-link b{display:block;font-size:18px;margin-bottom:4px}
.mod-link span{color:#666;font-size:14px}
textarea.plain{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #ccc;border-radius:10px}
.crumb{font-size:14px;margin:0 0 8px}.crumb a{color:#05683a;text-decoration:none}
</style></head><body><main>${body}</main></body></html>`;
}

function navHtml(activeId) {
  return `<nav class="nav-mods" aria-label="管理模組">${ADMIN_MODULES.map((m) =>
    `<a href="${m.path}" class="${m.id === activeId ? "active" : ""}">${esc(m.title)}</a>`,
  ).join("")}<a href="/admin">目錄</a></nav>`;
}

function shell(title, activeId, body, { showLogout = true } = {}) {
  const top = `<div class="top"><div><p class="crumb"><a href="/admin">管理目錄</a>${activeId ? ` ／ ${esc(title)}` : ""}</p>
<h1>${esc(title)}</h1><p class="sub">中華益師益友協會</p></div>
${showLogout ? `<form method="post" action="/admin/logout"><button class="gray" type="submit">登出</button></form>` : ""}</div>
${activeId ? navHtml(activeId) : ""}`;
  return page(title, `${top}${body}`);
}

function loginPage(error, nextPath = "/admin") {
  const next = esc(nextPath || "/admin");
  return page("LINE 管理登入", `<h1>LINE Bot 管理登入</h1><p class="sub">中華益師益友協會｜與帳務系統分開</p>
<form class="card" method="post" action="/admin/login">
<input type="hidden" name="next" value="${next}">
<label for="pw">管理密碼</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
<button class="full" type="submit">登入</button>
${error ? `<div class="msg err">${esc(error)}</div>` : ""}
<p class="sub" style="margin-top:16px">之後可為各子頁另設密碼（結構已預留）。<br><a href="/">← 回系統入口</a></p>
</form>`);
}

function indexPage() {
  const links = ADMIN_MODULES.map((m) =>
    `<a class="mod-link" href="${m.path}"><b>${esc(m.title)}</b><span>${esc(m.hint)}</span></a>`,
  ).join("");
  return shell("LINE Bot 管理目錄", null, `<div class="mod-grid">${links}</div>
<p class="sub" style="margin-top:16px">此區僅 LINE Bot 相關模組。協會帳務請走獨立入口 <a href="/">系統入口</a> →「協會帳務系統」（路徑 <code>/accounting</code>），帳號與本區密碼分開。</p>`);
}

function checkinPage(sessions, today) {
  const upcoming = sessions.filter((s) => s.date >= today);
  const past = sessions.filter((s) => s.date < today);
  const row = (s) => `<li><div class="meta"><b>${esc(s.name)}${s.custom ? '<span class="tag">臨時</span>' : ""}${s.type ? `<span class="tag">${esc(s.type)}</span>` : ""}</b>
<small>${esc(s.date.replaceAll("-", "/"))}${s.speaker ? `｜${esc(s.speaker)}` : ""}｜代碼 ${esc(s.id)}</small></div>
<a class="btn gray" href="/admin/print?id=${encodeURIComponent(s.id)}">QR</a>
${s.custom ? `<button class="red" type="button" data-del="${esc(s.id)}" data-name="${esc(s.name)}">刪除</button>` : ""}</li>`;
  return shell("簽到／活動", "checkin", `
<form class="card" id="f">
<label for="name">活動名稱</label><input id="name" maxlength="40" required placeholder="例如：三月讀書會">
<label for="date">日期</label><input id="date" type="date" required value="${esc(today)}">
<label for="type">類型</label>
<select id="type">
<option value="課程">課程（會出現在「上課囉」）</option>
<option value="活動" selected>活動</option>
<option value="會議">會議（不會出現在行事曆或上課囉）</option>
</select>
<label for="speaker">講師 <span class="hint">（選填）</span></label><input id="speaker" maxlength="20">
<label for="url">報名網址 <span class="hint">（選填，例如活動通連結；有填才會顯示在「近期活動」等回覆）</span></label><input id="url" type="url" maxlength="300" placeholder="https://">
<label for="posterUrl">海報網址 <span class="hint">（選填，需為 https 圖片；會隨課程回覆一起送出）</span></label><input id="posterUrl" type="url" maxlength="300" placeholder="https://">
<button class="full" id="b" type="submit">產生簽到 QR</button>
<div id="m"></div>
</form>
<h2>即將舉行（${upcoming.length}）</h2>
<ul class="list">${upcoming.map(row).join("") || "<li>沒有</li>"}</ul>
<h2>已結束（${past.length}）</h2>
<ul class="list">${past.slice().reverse().map(row).join("") || "<li>沒有</li>"}</ul>
<script>
const m = document.getElementById('m');
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = document.getElementById('b'); b.disabled = true; b.textContent = '產生中…';
  const v = (id) => document.getElementById(id).value.trim();
  try {
    const res = await fetch('/admin/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v('name'), date: v('date'), type: document.getElementById('type').value, speaker: v('speaker'), url: v('url'), posterUrl: v('posterUrl') }) });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '新增失敗');
    location.href = '/admin/print?id=' + encodeURIComponent(r.session.id) + '&new=1';
  } catch (err) { m.className = 'msg err'; m.textContent = err.message; b.disabled = false; b.textContent = '產生簽到 QR'; }
});
document.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', async () => {
  if (!confirm('確定刪除「' + btn.dataset.name + '」？\\n刪除後這個 QR 就不能簽到了（已簽到的紀錄會留在試算表）。')) return;
  const res = await fetch('/admin/api/sessions/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: btn.dataset.del }) });
  if (res.ok) location.reload(); else alert((await res.json()).error || '刪除失敗');
}));
<\/script>`);
}

function banterPage(cfg, usage, recentGroups) {
  const windowsJson = JSON.stringify(cfg.windows || []).replace(/</g, "\\u003c");
  const allowText = esc((cfg.allowGroupIds || []).join("\n"));
  const recentRows = recentGroups.map((g) => `<li><div class="meta"><b><code>${esc(g.groupId)}</code></b><small>${esc(g.at || "")}</small></div></li>`).join("") || "<li>尚無（請在目標群傳一則訊息後重新整理）</li>";
  const personas = listBanterPersonas();
  const forceId = String(cfg.forcePersonaId || "");
  const personaOpts = [`<option value="">（隨機）</option>`]
    .concat(
      personas.map(
        (p) =>
          `<option value="${esc(p.id)}"${forceId === p.id ? " selected" : ""}>${esc(p.name)} — ${esc(p.blurb)}</option>`,
      ),
    )
    .join("");
  const personaList = personas
    .map((p) => `<li><div class="meta"><b>${esc(p.name)}</b>（<code>${esc(p.id)}</code>）<small>${esc(p.blurb)}</small></div></li>`)
    .join("");
  const allowOpts = (cfg.allowGroupIds || [])
    .map((id) => `<option value="${esc(id)}">${esc(id)}</option>`)
    .join("");
  return shell("群組抬槓", "banter", `
<div class="card" id="banter-card">
<p class="sub" style="margin:0 0 12px">聊天模式：群內 @我＋「上班」開 15 分鐘；@我＋「下班」手動結束。開場<strong>隨機抽一種人格並先自我介紹</strong>，同 session 鎖定到下班／逾時（逾時用該人格退場台詞）。主動開聊：下方按鈕會<strong>開 15 分鐘 session＋push 可續聊開場</strong>（不是被動一句閃過）。時段為台北時間。</p>
<label><input type="checkbox" id="killSwitch" ${cfg.killSwitch ? "checked" : ""}> 一鍵關閉（勾選＝不打 AI，回「現在不在服務時段」）</label>
<p class="sub">本月用量：約 ${esc(String(usage.spendTwd ?? 0))} / ${MONTHLY_BUDGET_TWD} TWD（${esc(String(usage.calls ?? 0))} 次呼叫）｜答不出 ${esc(String(cfg.closedCount ?? 0))}｜冷處理 ${esc(String(cfg.abuseCount ?? 0))}</p>
<p class="sub">目前時段字串：${esc(formatWindows(cfg.windows || []))}</p>
<label>六種抬槓人格</label>
<ul class="list" style="margin:8px 0 12px">${personaList}</ul>
<label for="forcePersonaId">強制測試人格（選了之後，下次「上班」／主動開聊固定用該人格；測完請改回隨機）</label>
<select id="forcePersonaId">${personaOpts}</select>
<label>最近出現的 groupId（只存 ID，TTL 7 天）</label>
<ul class="list" style="margin:8px 0 12px">${recentRows}</ul>
<label for="allowGroupIds">白名單 groupId（一行一個；空白＝全關 AI）</label>
<textarea id="allowGroupIds" class="plain" rows="3">${allowText}</textarea>
<label>時段（多段）</label>
<div id="windows"></div>
<script type="application/json" id="windows-init">${windowsJson}</script>
<button type="button" class="gray" id="add-window">＋新增時段</button>
<button type="button" class="full" id="banter-save">儲存抬槓設定</button>
<div id="banter-msg"></div>
</div>
<div class="card" id="proactive-card" style="margin-top:16px">
<p class="sub" style="margin:0 0 12px"><b>主動開聊（手動）</b>：對白名單群 push 開場＋立刻進入 15 分鐘聊天模式，大家可免 @ 續聊。會消耗 LINE 推播額度。</p>
<label for="proactive-group">目標 groupId</label>
<select id="proactive-group">${allowOpts || '<option value="">（請先存白名單）</option>'}</select>
<label for="proactive-topic">話題／鉤子（可空＝用預設續聊問句）</label>
<textarea id="proactive-topic" class="plain" rows="4" placeholder="例：想聊課堂幽默…（可含連結）"></textarea>
<label style="margin-top:8px"><input type="checkbox" id="proactive-dry"> dryRun（只組文＋開 session 狀態預覽，不 push）</label>
<button type="button" class="full" id="proactive-go" style="margin-top:10px">送出主動開聊</button>
<div id="proactive-msg"></div>
</div>
<script>
const DOW = ['日','一','二','三','四','五','六'];
const winBox = document.getElementById('windows');
function winRow(w) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0';
  wrap.innerHTML = '<select data-k="dow">' + DOW.map((l,i) => '<option value="'+i+'"'+(Number(w.dow)===i?' selected':'')+'>週'+l+'</option>').join('') + '</select>'
    + '<input data-k="start" type="time" value="'+(w.start||'13:00')+'">'
    + '<span>～</span>'
    + '<input data-k="end" type="time" value="'+(w.end||'17:00')+'">'
    + '<button type="button" class="red" data-rm>刪</button>';
  wrap.querySelector('[data-rm]').onclick = () => wrap.remove();
  return wrap;
}
try {
  const init = JSON.parse(document.getElementById('windows-init').textContent || '[]');
  (init.length ? init : []).forEach(w => winBox.appendChild(winRow(w)));
} catch (e) {}
document.getElementById('add-window').onclick = () => winBox.appendChild(winRow({ dow: 6, start: '13:00', end: '17:00' }));
document.getElementById('banter-save').onclick = async () => {
  const box = document.getElementById('banter-msg');
  const windows = [...winBox.querySelectorAll(':scope > div')].map(row => ({
    dow: Number(row.querySelector('[data-k=dow]').value),
    start: row.querySelector('[data-k=start]').value,
    end: row.querySelector('[data-k=end]').value,
  }));
  const allowGroupIds = document.getElementById('allowGroupIds').value.split(/\\n+/).map(s => s.trim()).filter(Boolean);
  const forcePersonaId = document.getElementById('forcePersonaId').value || '';
  try {
    const res = await fetch('/admin/api/banter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ killSwitch: document.getElementById('killSwitch').checked, windows, allowGroupIds, forcePersonaId })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '儲存失敗');
    box.className = 'msg ok'; box.textContent = '已儲存抬槓設定' + (forcePersonaId ? '（強制人格：' + forcePersonaId + '）' : '（人格：隨機）') + '。';
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
document.getElementById('proactive-go').onclick = async () => {
  const box = document.getElementById('proactive-msg');
  const groupId = document.getElementById('proactive-group').value.trim();
  const topicText = document.getElementById('proactive-topic').value.trim();
  const dryRun = document.getElementById('proactive-dry').checked;
  const forcePersonaId = document.getElementById('forcePersonaId').value || '';
  if (!groupId) { box.className = 'msg err'; box.textContent = '請選 groupId'; return; }
  if (!dryRun && !confirm('確定要對此群 push 主動開聊？（會開 15 分鐘聊天模式）')) return;
  try {
    const res = await fetch('/admin/api/banter/proactive-open', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, topicText, dryRun, personaId: forcePersonaId })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || r.skipped || '失敗');
    box.className = 'msg ok';
    box.textContent = (r.dryRun ? '[dryRun] ' : '已推播。') + '人格=' + (r.persona?.name || '') + '\\n\\n' + (r.text || '');
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
<\/script>`);
}

function faqPage(faqItems) {
  const faqJson = JSON.stringify(faqItems || []).replace(/</g, "\\u003c");
  return shell("協會知識庫 FAQ", "faq", `
<div class="card" id="faq-card">
<p class="sub" style="margin:0 0 12px">抬槓前依關鍵字／問題命中注入標準答。最多 200 條。活動／地點為必知；可依課名適度行銷推測但須標明「細節以當場公告為準」。不知就說不知；禁止金額／個資；只准用 FAQ 與「允許參考網站」。</p>
<script type="application/json" id="faq-init">${faqJson}</script>
<div id="faq-list"></div>
<button type="button" class="gray" id="faq-add">＋新增 FAQ</button>
<button type="button" class="full" id="faq-save">儲存知識庫</button>
<div id="faq-msg"></div>
</div>
<script>
const faqBox = document.getElementById('faq-list');
function faqRow(item) {
  const wrap = document.createElement('div');
  wrap.className = 'card';
  wrap.style.cssText = 'margin:10px 0;padding:12px;box-shadow:none;border:1px solid #e5e7e5';
  wrap.dataset.id = item.id || '';
  wrap.innerHTML = '<label>問題</label><input data-k="question" maxlength="200" value="">'
    + '<label>關鍵字 <span class="hint">逗號分隔</span></label><input data-k="keywords" maxlength="200" value="" placeholder="報名,入會">'
    + '<label>標準答</label><textarea data-k="answer" rows="3" maxlength="2000" style="width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #ccc;border-radius:10px"></textarea>'
    + '<label>類別</label><input data-k="category" maxlength="40" value="">'
    + '<label style="margin-top:10px"><input type="checkbox" data-k="enabled"> 啟用</label>'
    + '<button type="button" class="red" data-rm style="margin-top:8px">刪除此條</button>';
  wrap.querySelector('[data-k=question]').value = item.question || '';
  wrap.querySelector('[data-k=keywords]').value = Array.isArray(item.keywords) ? item.keywords.join(',') : (item.keywords || '');
  wrap.querySelector('[data-k=answer]').value = item.answer || '';
  wrap.querySelector('[data-k=category]').value = item.category || '一般';
  wrap.querySelector('[data-k=enabled]').checked = item.enabled !== false;
  wrap.querySelector('[data-rm]').onclick = () => wrap.remove();
  return wrap;
}
try {
  const initFaq = JSON.parse(document.getElementById('faq-init').textContent || '[]');
  (initFaq.length ? initFaq : []).forEach(it => faqBox.appendChild(faqRow(it)));
} catch (e) {}
document.getElementById('faq-add').onclick = () => faqBox.appendChild(faqRow({ category: '一般', enabled: true, keywords: [], question: '', answer: '' }));
document.getElementById('faq-save').onclick = async () => {
  const box = document.getElementById('faq-msg');
  const items = [...faqBox.querySelectorAll(':scope > div')].map(row => ({
    id: row.dataset.id || undefined,
    question: row.querySelector('[data-k=question]').value.trim(),
    keywords: row.querySelector('[data-k=keywords]').value.trim(),
    answer: row.querySelector('[data-k=answer]').value.trim(),
    category: row.querySelector('[data-k=category]').value.trim() || '一般',
    enabled: row.querySelector('[data-k=enabled]').checked,
  }));
  try {
    const res = await fetch('/admin/api/banter/faq', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '儲存失敗');
    box.className = 'msg ok'; box.textContent = '已儲存知識庫（' + (r.items?.length || 0) + ' 條）。';
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
<\/script>`);
}

function referencesPage(cfg) {
  const refUrlText = esc((cfg.allowedReferenceUrls || []).join("\n"));
  return shell("允許參考網站", "references", `
<div class="card" id="refurl-card">
<p class="sub" style="margin:0 0 12px">與群組 groupId 白名單不同：這裡只管「能不能參考網頁」。政策：協會網站 <b>trainergroup.org</b>，以及<strong>協會講師名單中的講師個人網頁</strong>（供學員問專長）。講師個人頁請幹部在此<strong>逐一加入 https</strong>，不要自動爬未知網域。預設常含官網／Accupass／Google Forms；一行一個 https。</p>
<label for="allowedReferenceUrls">允許參考的網站</label>
<textarea id="allowedReferenceUrls" class="plain" rows="8" placeholder="https://trainergroup.org/&#10;https://講師個人頁.example/">${refUrlText}</textarea>
<button type="button" class="full" id="refurl-save">儲存允許參考網站</button>
<div id="refurl-msg"></div>
</div>
<script>
document.getElementById('refurl-save').onclick = async () => {
  const box = document.getElementById('refurl-msg');
  const allowedReferenceUrls = document.getElementById('allowedReferenceUrls').value.split(/\\n+/).map(s => s.trim()).filter(Boolean);
  try {
    const res = await fetch('/admin/api/banter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowedReferenceUrls })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '儲存失敗');
    box.className = 'msg ok'; box.textContent = '已儲存允許參考網站（' + (r.config?.allowedReferenceUrls?.length || 0) + ' 筆）。';
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
<\/script>`);
}

function unknownPage(unknowns, birthday) {
  const unknownRows = unknowns.map((u) => `<li><div class="meta"><b>${esc(u.question || "")}</b><small>${esc(u.at || "")}${u.groupId ? `｜${esc(u.groupId)}` : ""}</small></div>
<button class="red" type="button" data-unk="${esc(u.id)}">刪除</button></li>`).join("") || "<li>目前沒有（TTL 7 天）</li>";
  const b = birthday || {};
  const names = (b.names || BIRTHDAY_NAMES).join("、");
  return shell("未知問題／工具", "unknown", `
<div class="card" id="birthday-card">
<p class="sub" style="margin:0 0 8px"><b>一次性生日賀卡</b>（2026-12-08 08:30 台北 → 正式群）</p>
<p class="sub">對象：${esc(names)}｜群組 <code>${esc(b.groupId || FORMAL_GROUP_ID)}</code></p>
<p class="sub">狀態：enabled=${esc(String(b.enabled !== false))}｜killed=${esc(String(Boolean(b.killed)))}｜sent=${esc(String(Boolean(b.sent)))}${b.sentAt ? `｜sentAt=${esc(b.sentAt)}` : ""}${b.lastError ? `｜err=${esc(b.lastError)}` : ""}</p>
<label><input type="checkbox" id="bday-killed" ${b.killed ? "checked" : ""}> 緊急取消（勾選＝Cron 不推播）</label>
<label style="margin-top:8px"><input type="checkbox" id="bday-dry" ${b.dryRun ? "checked" : ""}> dryRun（只組訊息、不 push）</label>
<button type="button" class="full" id="bday-save">儲存生日開關</button>
<button type="button" class="gray" id="bday-preview" style="margin-top:10px;width:100%">預覽（dry-run，不推正式群）</button>
<div id="bday-msg"></div>
</div>
<h2>未知問題（近 7 天）</h2>
<ul class="list" id="unknown-list">${unknownRows}</ul>
<div class="card" style="margin-top:16px">
<p class="sub" style="margin:0 0 12px">把一對一聊天室下方的選單設成四格：近期活動、最近課程、我的點數、入會。按下去就會以使用者身分送出該指令。</p>
<button type="button" id="richmenu-btn" class="gray">設定為預設選單</button>
<div id="richmenu-msg"></div>
</div>
<script>
document.getElementById('bday-save').onclick = async () => {
  const box = document.getElementById('bday-msg');
  try {
    const res = await fetch('/admin/api/birthday-oneshot', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ killed: document.getElementById('bday-killed').checked, dryRun: document.getElementById('bday-dry').checked })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '儲存失敗');
    box.className = 'msg ok'; box.textContent = '已儲存生日開關。';
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
document.getElementById('bday-preview').onclick = async () => {
  const box = document.getElementById('bday-msg');
  try {
    const res = await fetch('/admin/api/birthday-oneshot/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '預覽失敗');
    box.className = 'msg ok';
    box.textContent = 'dry-run OK\\n圖：' + (r.imageUrl || '') + '\\n\\n' + (r.text || '');
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};

document.querySelectorAll('[data-unk]').forEach(btn => btn.addEventListener('click', async () => {
  const res = await fetch('/admin/api/banter/unknown/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: btn.dataset.unk }) });
  if (res.ok) location.reload(); else alert((await res.json()).error || '刪除失敗');
}));
document.getElementById('richmenu-btn').addEventListener('click', async () => {
  if (!confirm('確定要把官方帳號的預設圖文選單換成這一版？')) return;
  const btn = document.getElementById('richmenu-btn');
  const box = document.getElementById('richmenu-msg');
  btn.disabled = true;
  try {
    const res = await fetch('/admin/api/richmenu', { method: 'POST' });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '設定失敗');
    box.className = 'msg ok';
    box.textContent = '已設為預設選單（編號 ' + r.richMenuId + '）。';
  } catch (err) {
    box.className = 'msg err';
    box.textContent = err.message;
    btn.disabled = false;
  }
});
<\/script>`);
}

function printPage(s, url, isNew) {
  const { size, bits } = qrMatrix(url);
  const data = JSON.stringify({ name: s.name, date: s.date, speaker: s.speaker || "", id: s.id, size, bits }).replace(/</g, "\\u003c");
  return page(`${s.name} 簽到 QR`, `<style>@media print{.noprint{display:none}body{background:#fff}main{padding:0}}
.poster{background:#fff;text-align:center;padding:24px 12px;border-radius:14px} .poster .org{color:#555;font-size:20px;font-weight:700}
.poster .t{font-size:30px;font-weight:700;margin:6px 0} .poster .d{color:#444;font-size:19px;font-weight:700} .poster svg{width:100%;max-width:420px;height:auto;margin:12px auto;display:block}
.poster .how{color:#06a04a;font-size:19px;font-weight:700} .actions{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0}</style>
<div class="noprint"><a href="/admin/checkin">← 回簽到／活動</a> · <a href="/admin">目錄</a>${isNew ? '<div class="msg ok">✅ 已新增，現在就可以簽到。</div>' : ""}</div>
<div class="poster"><div class="org">中華益師益友協會</div><div class="t">${esc(s.name)} 簽到</div>
<div class="d">${esc(s.date.replaceAll("-", "/"))}${s.speaker ? `｜${esc(s.speaker)}` : ""}</div>
${qrSvg(url)}<div class="how">用 LINE 掃描 → 填姓名 → 完成簽到</div></div>
<div class="actions noprint"><button id="dl" type="button">下載 PNG</button><button class="gray" type="button" onclick="print()">列印</button></div>
<p class="sub noprint">場次代碼：${esc(s.id)}<br>簽到網址：${esc(url)}</p>
<script>
const Q = ${data};
document.getElementById('dl').addEventListener('click', async () => {
  const W = 1000, H = 1400, F = ${JSON.stringify(FONT)};
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'top';
  const fit = (t, size, weight) => { let s = size; do { g.font = weight + ' ' + s + 'px ' + F; s -= 2; } while (g.measureText(t).width > W - 60 && s > 20); };
  g.fillStyle = '#555'; fit('中華益師益友協會', 44, 'bold'); g.fillText('中華益師益友協會', W / 2, 40);
  const title = Q.name + ' 簽到'; g.fillStyle = '#222'; fit(title, 76, 'bold'); g.fillText(title, W / 2, 110);
  const sub = Q.date.replaceAll('-', '/') + (Q.speaker ? '｜' + Q.speaker : ''); g.fillStyle = '#444'; fit(sub, 44, 'bold'); g.fillText(sub, W / 2, 215);
  const n = Q.size + 4, cell = Math.floor(900 / n), x0 = (W - cell * n) / 2, y0 = 290 + (900 - cell * n) / 2;
  g.fillStyle = '#000';
  for (let r = 0; r < Q.size; r++) for (let k = 0; k < Q.size; k++) if (Q.bits[r * Q.size + k] === '1') g.fillRect(x0 + (k + 2) * cell, y0 + (r + 2) * cell, cell, cell);
  g.fillStyle = '#06a04a'; fit('用 LINE 掃描 → 填姓名 → 完成簽到', 46, 'bold'); g.fillText('用 LINE 掃描 → 填姓名 → 完成簽到', W / 2, 1210);
  const a = document.createElement('a'); a.download = Q.id + '_' + Q.name + '_簽到QR.png'; a.href = c.toDataURL('image/png'); a.click();
});
<\/script>`);
}

function validateSession(body) {
  const name = String(body?.name ?? "").trim().replace(/\s+/g, " ");
  const date = String(body?.date ?? "").trim();
  const speaker = String(body?.speaker ?? "").trim().replace(/\s+/g, " ");
  const url = String(body?.url ?? "").trim();
  const posterUrl = String(body?.posterUrl ?? "").trim();
  const type = String(body?.type ?? "活動").trim();
  if (!name) throw new HttpError(400, "請填活動名稱");
  if (name.length > 40) throw new HttpError(400, "活動名稱最多 40 個字");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || (new Date(`${date}T00:00:00Z`)).toISOString().slice(0, 10) !== date) throw new HttpError(400, "日期格式不對");
  if (!["課程", "活動", "會議"].includes(type)) throw new HttpError(400, "類型請選課程、活動或會議");
  if (speaker.length > 20) throw new HttpError(400, "講師最多 20 個字");
  if (url && !/^https:\/\/[^\s<>"]+$/.test(url)) throw new HttpError(400, "報名網址要以 https:// 開頭");
  if (posterUrl && !/^https:\/\/[^\s<>"]+$/.test(posterUrl)) throw new HttpError(400, "海報網址要以 https:// 開頭");
  return { name, date, type, speaker, url, posterUrl };
}
function newSessionId(date) {
  const rnd = crypto.getRandomValues(new Uint8Array(4));
  return `E${date.replaceAll("-", "")}-${[...rnd].map((b) => ID_CHARS[b % ID_CHARS.length]).join("")}`;
}

function safeNextPath(raw) {
  const s = String(raw || "/admin");
  if (!s.startsWith("/admin") || s.startsWith("//") || s.includes("://")) return "/admin";
  return s.slice(0, 200);
}

export async function handleAdmin(request, env, url, now = new Date()) {
  if (!env.ADMIN_PASSWORD) return html(page("管理頁未啟用", "<h1>管理頁尚未啟用</h1><p>還沒設定管理密碼。</p>"), 503);
  const path = url.pathname.replace(/\/+$/, "") || "/admin";
  const today = new Date(now.getTime() + 8 * 3600 * 1e3).toISOString().slice(0, 10);

  if (path === "/admin/login" && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const pw = String(form?.get("password") ?? "");
    const next = safeNextPath(form?.get("next"));
    if (!safeEqual(await hmacHex("pw", pw), await hmacHex("pw", env.ADMIN_PASSWORD))) {
      await new Promise((r) => setTimeout(r, 800));
      return html(loginPage("密碼不對，請再試一次", next), 401);
    }
    return redirect(next, { "Set-Cookie": `${COOKIE}=${await makeToken(env, now.getTime())}; Path=/admin; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict` });
  }
  if (path === "/admin/logout" && request.method === "POST") {
    return redirect("/admin", { "Set-Cookie": `${COOKIE}=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  }

  const authed = await isLoggedIn(request, env, now.getTime());
  if (!authed) {
    if (path.startsWith("/admin/api/")) return json({ error: "請先登入" }, 401);
    return html(loginPage("", path.startsWith("/admin/") ? path : "/admin"), path === "/admin" ? 200 : 401);
  }

  if (path === "/admin" && request.method === "GET") {
    return html(indexPage());
  }

  if (path === "/admin/checkin" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "checkin", now.getTime());
    if (!gate.ok) return html(loginPage("", path), 401);
    return html(checkinPage(await loadSessions(env), today));
  }
  if (path === "/admin/banter" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "banter", now.getTime());
    if (!gate.ok) return html(loginPage("", path), 401);
    const config = await loadBanterConfig(env);
    const usage = await loadUsage(env, taipeiParts(now).ym);
    const recentGroups = await listRecentGroupIds(env, 20);
    return html(banterPage(config, usage, recentGroups));
  }
  if (path === "/admin/faq" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "faq", now.getTime());
    if (!gate.ok) return html(loginPage("", path), 401);
    return html(faqPage(await ensurePolicyFaqItems(env)));
  }
  if (path === "/admin/references" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "references", now.getTime());
    if (!gate.ok) return html(loginPage("", path), 401);
    return html(referencesPage(await loadBanterConfig(env)));
  }
  if (path === "/admin/unknown" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "unknown", now.getTime());
    if (!gate.ok) return html(loginPage("", path), 401);
    const birthday = await loadBirthdayOneshotState(env);
    return html(unknownPage(await listUnknownQuestions(env, 50), birthday));
  }

  if (path === "/admin/print" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "checkin", now.getTime());
    if (!gate.ok) return html(loginPage("", "/admin/checkin"), 401);
    const s = await findSession(env, url.searchParams.get("id"));
    if (!s) return html(page("找不到場次", '<h1>找不到這個場次</h1><p><a href="/admin/checkin">回簽到／活動</a></p>'), 404);
    return html(printPage(s, liffUrl(env, s.id), url.searchParams.get("new") === "1"));
  }

  if (path.startsWith("/admin/api/") && request.method === "POST") {
    if (!sameOrigin(request)) return json({ error: "來源不符" }, 403);
    if (path === "/admin/api/richmenu") {
      try {
        const result = await setupRichMenu(env);
        return json({ ok: true, richMenuId: result.richMenuId });
      } catch (e) {
        if (e instanceof HttpError) return json({ error: e.message }, e.status);
        console.error("設定圖文選單失敗", e.message);
        return json({ error: "設定圖文選單失敗，請稍後再試" }, 502);
      }
    }
    if (!env.SESSIONS_KV) return json({ error: "尚未設定場次儲存空間（KV）" }, 503);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "資料格式錯誤" }, 400);
    }
    if (path === "/admin/api/banter") {
      const prev = await loadBanterConfig(env);
      const next = {
        ...prev,
        proactiveBanterEnabled: false,
      };
      if ("killSwitch" in body) next.killSwitch = Boolean(body.killSwitch);
      if (Array.isArray(body.windows)) {
        const windows = body.windows.map(normalizeWindow).filter(Boolean);
        if (body.windows.length && !windows.length) {
          return json({ error: "時段格式不對（需週幾＋開始＜結束）" }, 400);
        }
        next.windows = windows;
      }
      if (Array.isArray(body.allowGroupIds)) {
        next.allowGroupIds = body.allowGroupIds
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 50);
      }
      if (Array.isArray(body.allowedReferenceUrls)) {
        next.allowedReferenceUrls = normalizeReferenceUrls(body.allowedReferenceUrls);
      }
      if ("forcePersonaId" in body) {
        const rawId = String(body.forcePersonaId || "").trim();
        if (rawId && !getPersonaById(rawId)) {
          return json({ error: "未知的人格 id" }, 400);
        }
        next.forcePersonaId = rawId;
      }
      const saved = await saveBanterConfig(env, next);
      return json({ ok: true, config: saved, personas: listBanterPersonas() });
    }
    if (path === "/admin/api/banter/faq") {
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length > 200) return json({ error: "FAQ 最多 200 條" }, 400);
      const normalized = rawItems
        .map((x) => normalizeFaqItem(x, { id: x?.id }))
        .filter(Boolean);
      if (rawItems.length && !normalized.length) {
        return json({ error: "每條需有標準答，且關鍵字或問題至少填一項" }, 400);
      }
      const items = await saveFaqItems(env, normalized);
      return json({ ok: true, items });
    }
    if (path === "/admin/api/banter/proactive-open") {
      await ensurePolicyFaqItems(env);
      const groupId = String(body?.groupId || "").trim();
      const topicText = String(body?.topicText || "").trim();
      const dryRun = Boolean(body?.dryRun);
      const personaId = String(body?.personaId || "").trim();
      try {
        const result = await openProactiveBanter(env, { groupId, topicText, dryRun, personaId }, now);
        if (!result.ok) {
          return json(
            { error: result.skipped || "主動開聊失敗", skipped: result.skipped, windows: result.windows || null },
            400,
          );
        }
        return json({
          ok: true,
          dryRun: Boolean(result.dryRun),
          groupId: result.groupId,
          persona: result.persona,
          text: result.text,
          chatState: result.chatState,
        });
      } catch (e) {
        console.error("proactive-open 失敗", e.message);
        return json({ error: e.message || "主動開聊失敗" }, 502);
      }
    }
    if (path === "/admin/api/banter/unknown/delete") {
      await deleteUnknownQuestion(env, String(body?.id ?? ""));
      return json({ ok: true });
    }
    if (path === "/admin/api/birthday-oneshot") {
      const prev = await loadBirthdayOneshotState(env);
      const next = await saveBirthdayOneshotState(env, {
        ...prev,
        killed: "killed" in body ? Boolean(body.killed) : prev.killed,
        dryRun: "dryRun" in body ? Boolean(body.dryRun) : prev.dryRun,
        enabled: "enabled" in body ? Boolean(body.enabled) : prev.enabled,
        // 固定正式群與三人，避免 Admin 誤改
        groupId: FORMAL_GROUP_ID,
        names: [...BIRTHDAY_NAMES],
      });
      return json({ ok: true, state: next, previewText: birthdayBlessingText(next.names), imageUrl: birthdayImageUrl(env) });
    }
    if (path === "/admin/api/birthday-oneshot/preview") {
      const result = await runBirthdayOneshot(env, { force: true, dryRun: true });
      return json({
        ok: Boolean(result.ok),
        dryRun: true,
        skipped: result.skipped || null,
        groupId: result.groupId || FORMAL_GROUP_ID,
        names: result.names || BIRTHDAY_NAMES,
        imageUrl: result.imageUrl || birthdayImageUrl(env),
        text: result.text || birthdayBlessingText(),
        messageCount: result.messageCount || 2,
        pushCalls: 0,
        state: result.state || null,
      });
    }
    if (path === "/admin/api/sessions") {
      const input = validateSession(body);
      const list = await loadCustomSessions(env);
      if (list.length >= 500) return json({ error: "臨時場次太多，請先刪除舊的" }, 400);
      const session = { id: newSessionId(input.date), ...input, createdAt: now.toISOString() };
      if (!session.speaker) delete session.speaker;
      if (!session.url) delete session.url;
      if (!session.posterUrl) delete session.posterUrl;
      list.push(session);
      await saveCustomSessions(env, list);
      return json({ session, liffUrl: liffUrl(env, session.id) });
    }
    if (path === "/admin/api/sessions/delete") {
      const id = String(body?.id ?? "");
      const list = await loadCustomSessions(env);
      const next = list.filter((s) => s.id !== id);
      if (next.length === list.length) return json({ error: "只能刪除臨時場次" }, 400);
      await saveCustomSessions(env, next);
      return json({ ok: true });
    }
  }
  return html(page("找不到頁面", '<h1>找不到頁面</h1><p><a href="/admin">回管理目錄</a></p>'), 404);
}
