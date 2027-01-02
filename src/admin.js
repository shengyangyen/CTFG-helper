import {
  ensurePolicyFaqItems,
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
import { announcePageBody } from "./admin-announce.js";
import {
  announceConsoleState,
  cancelAnnounceJob,
  clearAnnounceImage,
  listAnnounceJobs,
  loadAnnounceDraft,
  loadAnnounceQuotaBoard,
  previewAnnounce,
  pushAnnounceFormal,
  pushAnnounceTest,
  saveAnnounceCopy,
  scheduleAnnounce,
  storeAnnounceImages,
} from "./announce.js";
import { HttpError } from "./line.js";
import { liffUrl } from "./messages.js";
import {
  allowIdsFromOperatorKeys,
  extraAllowIds,
  groupName,
  operatorKeysFromAllowIds,
  resolveGroupKey,
} from "./operator-groups.js";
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
    id: "announce",
    path: "/admin/announce",
    title: "發公告",
    hint: "寫文字、上傳圖卡、預覽、先測後發、排程",
    authEnvKey: "ADMIN_PAGE_ANNOUNCE_PASSWORD",
  },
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
    title: "群組聊天",
    hint: "開關、哪些群可聊、聊天時段",
    authEnvKey: "ADMIN_PAGE_BANTER_PASSWORD",
  },
  {
    id: "faq",
    path: "/admin/faq",
    title: "常見問答",
    hint: "大家可能會問的問題，以及建議怎麼回答",
    authEnvKey: "ADMIN_PAGE_FAQ_PASSWORD",
  },
  {
    id: "references",
    path: "/admin/references",
    title: "允許參考網站",
    hint: "機器人回答時可以參考的網頁",
    authEnvKey: "ADMIN_PAGE_REFERENCES_PASSWORD",
  },
  {
    id: "unknown",
    path: "/admin/unknown",
    title: "未知問題／工具",
    hint: "近 7 天答不出的問題、圖文選單",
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
input[type=checkbox],input[type=radio]{width:auto;min-width:18px;height:18px;padding:0;margin:0;flex:0 0 auto}
label:has(> input[type=checkbox]),label:has(> input[type=radio]){display:flex;align-items:flex-start;gap:8px;font-weight:700}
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
.steps{margin:0;padding-left:22px;color:#444;line-height:1.7}
.preview-box{margin-top:12px}
.preview-box img{max-width:100%;border-radius:12px;display:block;margin:8px 0}
.preview-text{white-space:pre-wrap;font:inherit;background:#f6f7f5;padding:12px;border-radius:10px}
.choice-row{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0 4px}
.choice{display:flex;align-items:center;gap:8px;font-weight:700;background:#f6f7f5;border-radius:10px;padding:10px 12px}
.choice input{width:auto}
.quota-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:12px 0}
.quota-stat{background:#f6f7f5;border-radius:12px;padding:12px}
.quota-stat b{display:block;font-size:22px;margin-top:4px}
.quota-stat span{color:#666;font-size:13px}
.quota-block{background:#fdecec;color:#a11;border-radius:10px;padding:10px 12px;margin:8px 0}
button:disabled,button.full:disabled{background:#cfd4d1;color:#5c6560;opacity:1;cursor:not-allowed}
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
  return page("管理登入", `<h1>協會 LINE 管理登入</h1><p class="sub">中華益師益友協會｜與帳務系統分開</p>
<form class="card" method="post" action="/admin/login">
<input type="hidden" name="next" value="${next}">
<label for="pw">管理密碼</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
<button class="full" type="submit">登入</button>
${error ? `<div class="msg err">${esc(error)}</div>` : ""}
<p class="sub" style="margin-top:16px">登入後可以發公告、開關群組聊天、編輯常見問答。<br><a href="/">← 回系統入口</a></p>
</form>`);
}

function indexPage() {
  const links = ADMIN_MODULES.map((m) =>
    `<a class="mod-link" href="${m.path}"><b>${esc(m.title)}</b><span>${esc(m.hint)}</span></a>`,
  ).join("");
  return shell("管理目錄", null, `<p class="sub">請選要做的事。日常最常用的是「發公告」。</p><div class="mod-grid">${links}</div>
<p class="sub" style="margin-top:16px">協會帳務請走 <a href="/">系統入口</a> 的「協會帳務系統」，帳號與這裡分開。</p>`);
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
  const allowKeys = operatorKeysFromAllowIds(cfg.allowGroupIds || []);
  const extras = extraAllowIds(cfg.allowGroupIds || []);
  const recentNamed = recentGroups.map((g) => {
    const named = groupName(g.groupId);
    const label = named === "未命名群組" ? "最近出現的其他群" : named;
    return `<li><div class="meta"><b>${esc(label)}</b><small>${esc(g.at || "")}</small></div></li>`;
  }).join("") || "<li>尚無（請在目標群傳一則訊息後重新整理）</li>";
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
    .map((p) => `<li><div class="meta"><b>${esc(p.name)}</b><small>${esc(p.blurb)}</small></div></li>`)
    .join("");
  const allowOpts = [
    allowKeys.includes("test") ? `<option value="test">測試群</option>` : "",
    allowKeys.includes("formal") ? `<option value="formal">正式群</option>` : "",
  ].join("");
  const extraNote = extras.length
    ? `<p class="sub">另外還有 ${extras.length} 個未命名群組維持原本開關，這頁不會拿掉。</p>`
    : "";
  return shell("群組聊天", "banter", `
<div class="card" id="banter-card">
<p class="sub" style="margin:0 0 12px">群組裡跟機器人說「上班」，會開始約 15 分鐘聊天；說「下班」可提前結束。時間一律用台北時間。機器人只回文字，不會畫圖。</p>
<label><input type="checkbox" id="killSwitch" ${cfg.killSwitch ? "checked" : ""}> 暫停群組聊天（勾選後，機器人暫時不聊天）</label>
<p class="sub">本月聊天用量：約 ${esc(String(usage.spendTwd ?? 0))} / ${MONTHLY_BUDGET_TWD} 元（${esc(String(usage.calls ?? 0))} 次）｜答不出 ${esc(String(cfg.closedCount ?? 0))} 次｜先不回 ${esc(String(cfg.abuseCount ?? 0))} 次</p>
<p class="sub">目前聊天時段：${esc(formatWindows(cfg.windows || []))}</p>
<label>哪些群可以聊天</label>
<div class="choice-row">
<label class="choice"><input type="checkbox" id="allow-test" ${allowKeys.includes("test") ? "checked" : ""}> 測試群</label>
<label class="choice"><input type="checkbox" id="allow-formal" ${allowKeys.includes("formal") ? "checked" : ""}> 正式群</label>
</div>
<p class="sub">兩個都不勾＝全部暫停聊天。不必填群組代碼。</p>
${extraNote}
<label>最近有訊息的群</label>
<ul class="list" style="margin:8px 0 12px">${recentNamed}</ul>
<label>聊天時段（可設多段）</label>
<div id="windows"></div>
<script type="application/json" id="windows-init">${windowsJson}</script>
<button type="button" class="gray" id="add-window">＋新增時段</button>
<details style="margin-top:16px">
<summary>進階：聊天角色（平常可略過）</summary>
<label>目前可用的聊天角色</label>
<ul class="list" style="margin:8px 0 12px">${personaList}</ul>
<label for="forcePersonaId">測試時固定用某個角色（測完請改回隨機）</label>
<select id="forcePersonaId">${personaOpts}</select>
</details>
<button type="button" class="full" id="banter-save">儲存聊天設定</button>
<div id="banter-msg"></div>
</div>
<div class="card" id="proactive-card" style="margin-top:16px">
<p class="sub" style="margin:0 0 12px"><b>主動開聊</b>：讓機器人先在選定的群說一句開場，接著 15 分鐘內大家可以直接聊。會用到 LINE 推播額度。這一步只傳文字，不傳圖卡。</p>
<label for="proactive-group">要開聊的群</label>
<select id="proactive-group">${allowOpts || '<option value="">（請先勾選可聊天的群並儲存）</option>'}</select>
<label for="proactive-topic">想聊的主題（可空白，系統會用預設問句）</label>
<textarea id="proactive-topic" class="plain" rows="4" placeholder="例如：想聊聊課堂上怎麼帶氣氛"></textarea>
<label style="margin-top:8px"><input type="checkbox" id="proactive-dry"> 只預覽，先不要真的發出</label>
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
  const allowGroupKeys = [];
  if (document.getElementById('allow-test').checked) allowGroupKeys.push('test');
  if (document.getElementById('allow-formal').checked) allowGroupKeys.push('formal');
  const forcePersonaId = document.getElementById('forcePersonaId').value || '';
  try {
    const res = await fetch('/admin/api/banter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ killSwitch: document.getElementById('killSwitch').checked, windows, allowGroupKeys, forcePersonaId })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '儲存失敗');
    box.className = 'msg ok'; box.textContent = '已儲存聊天設定。';
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
document.getElementById('proactive-go').onclick = async () => {
  const box = document.getElementById('proactive-msg');
  const groupKey = document.getElementById('proactive-group').value.trim();
  const topicText = document.getElementById('proactive-topic').value.trim();
  const dryRun = document.getElementById('proactive-dry').checked;
  const forcePersonaId = document.getElementById('forcePersonaId').value || '';
  if (!groupKey) { box.className = 'msg err'; box.textContent = '請先選擇要開聊的群'; return; }
  const groupLabel = groupKey === 'formal' ? '正式群' : '測試群';
  if (!dryRun && !confirm('確定要在「' + groupLabel + '」主動開聊？接下來約 15 分鐘大家可以直接聊。')) return;
  try {
    const res = await fetch('/admin/api/banter/proactive-open', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupKey, topicText, dryRun, personaId: forcePersonaId })
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || r.skipped || '這次沒送成功，請稍後再試');
    box.className = 'msg ok';
    box.textContent = (r.dryRun ? '這是預覽，還沒發出。\\n\\n' : '已在' + groupLabel + '開聊。\\n\\n') + (r.text || '');
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
<\/script>`);
}

function faqPage(faqItems) {
  const faqJson = JSON.stringify(faqItems || []).replace(/</g, "\\u003c");
  return shell("常見問答", "faq", `
<div class="card" id="faq-card">
<p class="sub" style="margin:0 0 12px">把大家常問的問題寫在這裡。機器人回答時會優先用這些內容。最多 200 條。不知道的事就說不知道，不要寫金額或個資。</p>
<script type="application/json" id="faq-init">${faqJson}</script>
<div id="faq-list"></div>
<button type="button" class="gray" id="faq-add">＋新增一條</button>
<button type="button" class="full" id="faq-save">儲存常見問答</button>
<div id="faq-msg"></div>
</div>
<script>
const faqBox = document.getElementById('faq-list');
function faqRow(item) {
  const wrap = document.createElement('div');
  wrap.className = 'card';
  wrap.style.cssText = 'margin:10px 0;padding:12px;box-shadow:none;border:1px solid #e5e7e5';
  wrap.dataset.id = item.id || '';
  wrap.innerHTML = '<label>大家可能會問</label><input data-k="question" maxlength="200" value="">'
    + '<label>搜尋用關鍵字 <span class="hint">用逗號分開，例如：報名,入會</span></label><input data-k="keywords" maxlength="200" value="" placeholder="報名,入會">'
    + '<label>建議怎麼回答</label><textarea data-k="answer" rows="3" maxlength="2000" style="width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #ccc;border-radius:10px"></textarea>'
    + '<label>分類</label><input data-k="category" maxlength="40" value="">'
    + '<label style="margin-top:10px"><input type="checkbox" data-k="enabled"> 使用這條</label>'
    + '<button type="button" class="red" data-rm style="margin-top:8px">刪除這條</button>';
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
    box.className = 'msg ok'; box.textContent = '已儲存常見問答（' + (r.items?.length || 0) + ' 條）。';
  } catch (err) { box.className = 'msg err'; box.textContent = err.message; }
};
<\/script>`);
}

function referencesPage(cfg) {
  const refUrlText = esc((cfg.allowedReferenceUrls || []).join("\n"));
  return shell("允許參考網站", "references", `
<div class="card" id="refurl-card">
<p class="sub" style="margin:0 0 12px">這裡決定機器人回答時可以參考哪些網頁。請一行貼一個網址，而且要以 https:// 開頭。協會官網和講師公開頁可以加；不認識的網站不要加。全部空白＝不參考任何外部網頁。</p>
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
  const unknownRows = unknowns.map((u) => `<li><div class="meta"><b>${esc(u.question || "")}</b><small>${esc(u.at || "")}${u.groupId ? `｜${esc(groupName(u.groupId))}` : ""}</small></div>
<button class="red" type="button" data-unk="${esc(u.id)}">刪除</button></li>`).join("") || "<li>目前沒有（TTL 7 天）</li>";
  const b = birthday || {};
  const names = (b.names || BIRTHDAY_NAMES).join("、");
  return shell("未知問題／工具", "unknown", `
<div class="card" id="birthday-card">
<p class="sub" style="margin:0 0 8px"><b>一次性生日賀卡</b>（2026-12-08 08:30 台北 → 正式群）</p>
<p class="sub">對象：${esc(names)}｜正式群</p>
<p class="sub">狀態：${b.killed ? "已取消" : b.sent ? "已送出" : "尚未送出"}${b.sentAt ? `｜${esc(b.sentAt)}` : ""}${b.lastError ? `｜${esc(b.lastError)}` : ""}</p>
<label><input type="checkbox" id="bday-killed" ${b.killed ? "checked" : ""}> 緊急取消（勾選後不會自動送出）</label>
<label style="margin-top:8px"><input type="checkbox" id="bday-dry" ${b.dryRun ? "checked" : ""}> 只預覽，先不要真的發出</label>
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
    box.textContent = '這是預覽，還沒發出。\\n\\n' + (r.text || '');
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

  if (path === "/admin/announce" && request.method === "GET") {
    const gate = await requireModuleAccess(request, env, "announce", now.getTime());
    if (!gate.ok) return html(loginPage("", path), 401);
    const draft = await loadAnnounceDraft(env);
    const jobs = await listAnnounceJobs(env);
    const quota = await loadAnnounceQuotaBoard(env);
    return html(shell("發公告", "announce", announcePageBody(announceConsoleState(env, draft, jobs, quota))));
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
    if (!env.SESSIONS_KV) return json({ error: "目前沒辦法存資料，請稍後再試" }, 503);
    if (path === "/admin/api/announce/upload") {
      try {
        const form = await request.formData();
        const image = form.get("image");
        const preview = form.get("preview");
        if (!image || typeof image.arrayBuffer !== "function") {
          return json({ error: "請選擇一張圖卡" }, 400);
        }
        const original = await image.arrayBuffer();
        const previewBuf = preview && typeof preview.arrayBuffer === "function"
          ? await preview.arrayBuffer()
          : null;
        const draft = await storeAnnounceImages(env, { original, preview: previewBuf });
        return json({ ok: true, draft: announceConsoleState(env, draft, []).draft });
      } catch (e) {
        if (e instanceof HttpError) return json({ error: e.message }, e.status);
        console.error("上傳圖卡失敗", e.message);
        return json({ error: "上傳失敗，請稍後再試" }, 502);
      }
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "資料格式錯誤" }, 400);
    }
    if (path.startsWith("/admin/api/announce/")) {
      try {
        if (path === "/admin/api/announce/draft") {
          const draft = await saveAnnounceCopy(env, body?.text);
          return json({ ok: true, draft: announceConsoleState(env, draft, []).draft });
        }
        if (path === "/admin/api/announce/clear-image") {
          const draft = await clearAnnounceImage(env);
          return json({ ok: true, draft: announceConsoleState(env, draft, []).draft });
        }
        if (path === "/admin/api/announce/preview") {
          return json(await previewAnnounce(env));
        }
        if (path === "/admin/api/announce/quota") {
          return json({ ok: true, quota: await loadAnnounceQuotaBoard(env) });
        }
        if (path === "/admin/api/announce/push-test") {
          return json(await pushAnnounceTest(env, now));
        }
        if (path === "/admin/api/announce/push-formal") {
          return json(await pushAnnounceFormal(env, { confirmFormal: Boolean(body?.confirmFormal) }, now));
        }
        if (path === "/admin/api/announce/schedule") {
          const job = await scheduleAnnounce(env, body, now);
          return json({ ok: true, job });
        }
        if (path === "/admin/api/announce/cancel") {
          const job = await cancelAnnounceJob(env, String(body?.id || ""));
          return json({ ok: true, job });
        }
        return json({ error: "找不到這個操作" }, 404);
      } catch (e) {
        if (e instanceof HttpError) return json({ error: e.message }, e.status);
        console.error("公告操作失敗", e.message);
        return json({ error: "這次沒完成，請稍後再試" }, 502);
      }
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
          return json({ error: "時段請選星期，而且結束時間要晚於開始時間" }, 400);
        }
        next.windows = windows;
      }
      if (Array.isArray(body.allowGroupKeys)) {
        next.allowGroupIds = allowIdsFromOperatorKeys(body.allowGroupKeys, prev.allowGroupIds).slice(0, 50);
      } else if (Array.isArray(body.allowGroupIds)) {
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
          return json({ error: "找不到這個聊天角色" }, 400);
        }
        next.forcePersonaId = rawId;
      }
      const saved = await saveBanterConfig(env, next);
      return json({ ok: true, config: saved, personas: listBanterPersonas() });
    }
    if (path === "/admin/api/banter/faq") {
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length > 200) return json({ error: "常見問答最多 200 條" }, 400);
      const normalized = rawItems
        .map((x) => normalizeFaqItem(x, { id: x?.id }))
        .filter(Boolean);
      if (rawItems.length && !normalized.length) {
        return json({ error: "每一條都要寫「建議怎麼回答」，而且問題或關鍵字至少填一項" }, 400);
      }
      const items = await saveFaqItems(env, normalized);
      return json({ ok: true, items });
    }
    if (path === "/admin/api/banter/proactive-open") {
      await ensurePolicyFaqItems(env);
      const named = resolveGroupKey(body?.groupKey || body?.groupId);
      const groupId = named?.id || String(body?.groupId || "").trim();
      const topicText = String(body?.topicText || "").trim();
      const dryRun = Boolean(body?.dryRun);
      const personaId = String(body?.personaId || "").trim();
      if (!groupId) return json({ error: "請先選擇要開聊的群" }, 400);
      try {
        const result = await openProactiveBanter(env, { groupId, topicText, dryRun, personaId }, now);
        if (!result.ok) {
          return json(
            { error: result.skipped || "這次沒辦法開聊，請稍後再試", skipped: result.skipped, windows: result.windows || null },
            400,
          );
        }
        return json({
          ok: true,
          dryRun: Boolean(result.dryRun),
          groupId: result.groupId,
          groupName: named?.name || groupName(result.groupId),
          persona: result.persona,
          text: result.text,
          chatState: result.chatState,
        });
      } catch (e) {
        console.error("proactive-open 失敗", e.message);
        return json({ error: "這次沒辦法開聊，請稍後再試" }, 502);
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
