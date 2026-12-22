/**
 * 協會帳務對帳系統 — 獨立於 /admin 與 LINE webhook。
 * 路由前綴 /accounting
 */
import {
  CHANNEL_LABELS,
  CHANNELS,
  DEFAULT_BUDGET_YEAR,
  DUES_STATUS_LABELS,
  IMPORT_SOURCES,
  LINE_STATUS,
  ROLE_LABELS,
  ROLES,
  SYSTEM_CUTOFF,
  TXN_STATUS,
  TXN_STATUS_LABELS,
  assertPassword,
  budgetProgress,
  canAdmin,
  canFinance,
  canHandler,
  canViewReports,
  countsTowardTotal,
  createUserRecord,
  ensureSeeded,
  findUser,
  getVoucher,
  hasBankBalance,
  loadAccounts,
  loadBooks,
  loadDues,
  loadImportBatches,
  loadImportLines,
  loadMeta,
  loadTxns,
  loadUsers,
  matchLineToTxn,
  newId,
  normalizeBook,
  normalizeDue,
  normalizeImportBatch,
  normalizeImportLine,
  normalizeTxnInput,
  parseOptionalMoney,
  pickReconBook,
  publicUser,
  putVoucher,
  saveAccounts,
  saveBooks,
  saveDues,
  saveImportBatches,
  saveImportLines,
  saveMeta,
  saveTxns,
  saveUsers,
  setUserPassword,
  verifyUserPassword,
} from "./accounting-store.js";
import { HttpError } from "./line.js";
import { taipeiDate } from "./util.js";

const COOKIE = "tg_acct";
const MAX_AGE = 14 * 24 * 3600;
const FONT = `"Microsoft JhengHei","微軟正黑體","Noto Sans TC","PingFang TC",sans-serif`;
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const html = (body, status = 200, headers = {}) =>
  new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
      ...headers,
    },
  });
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
const redirect = (to, headers = {}) => new Response(null, { status: 303, headers: { Location: to, ...headers } });

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function page(title, body) {
  return `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}｜協會帳務</title>
<style>
:root{--bg:#f3f5f2;--card:#fff;--ink:#1c241c;--muted:#667066;--line:#d7ddd6;--accent:#1f6b4a;--accent2:#e8f4ee;--warn:#8a5a00;--bad:#a11}
body{font-family:${FONT};margin:0;background:linear-gradient(180deg,#eef3ec 0%,var(--bg) 40%);color:var(--ink);font-size:16px;min-height:100vh}
main{max-width:920px;margin:0 auto;padding:20px 16px 56px}
h1{font-size:24px;margin:4px 0} h2{font-size:18px;margin:22px 0 8px} .sub{color:var(--muted);margin:0 0 14px;font-size:14px}
.card{background:var(--card);border-radius:14px;padding:16px;box-shadow:0 1px 3px rgba(0,0,0,.07);border:1px solid var(--line)}
label{display:block;font-weight:700;margin:12px 0 6px} .hint{font-weight:400;color:#888;font-size:13px}
input,select,textarea{width:100%;box-sizing:border-box;font:inherit;padding:11px;border:1px solid #c9d0c8;border-radius:10px;background:#fff}
button,.btn{display:inline-block;font:inherit;font-weight:700;padding:11px 16px;border:0;border-radius:11px;background:var(--accent);color:#fff;text-decoration:none;cursor:pointer}
button.full{width:100%;margin-top:14px} .btn.gray,button.gray{background:#e8ebe7;color:#333} button.red,.btn.red{background:#fdecec;color:var(--bad)}
.msg{margin-top:12px;padding:12px;border-radius:10px;white-space:pre-line} .err{background:#fdecec;color:var(--bad)} .ok{background:#e7f8ee;color:#05683a}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.nav{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 16px}
.nav a{font-size:13px;color:var(--accent);text-decoration:none;background:var(--accent2);padding:6px 10px;border-radius:999px}
.nav a.active{background:var(--accent);color:#fff}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px}
.stat b{display:block;font-size:22px;margin-top:4px} .stat span{color:var(--muted);font-size:13px}
.bank-hero{background:linear-gradient(135deg,#1f6b4a 0%,#2a8f63 55%,#1a5a3e 100%);color:#fff;border-radius:16px;padding:18px 20px;margin:0 0 16px;box-shadow:0 2px 8px rgba(31,107,74,.25)}
.bank-hero .label{font-size:13px;opacity:.9;letter-spacing:.04em}
.bank-hero .amt{font-size:34px;font-weight:800;margin:4px 0 2px;letter-spacing:.02em}
.bank-hero .meta{font-size:13px;opacity:.85}
.bank-hero.unset{background:var(--card);color:var(--ink);border:1px dashed var(--line);box-shadow:none}
.bank-hero.unset .amt{font-size:20px;font-weight:700;color:var(--muted)}
.bank-hero .bank-form{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-top:12px}
.bank-hero .bank-form label{margin:0;font-size:13px;color:inherit}
.bank-hero .bank-form input{width:auto;min-width:140px;max-width:220px}
.bank-hero.unset .bank-form label{color:var(--ink)}
table{width:100%;border-collapse:collapse;font-size:14px} th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:700} .tag{display:inline-block;font-size:11px;padding:2px 7px;border-radius:6px;background:#fff4d6;color:var(--warn);margin-right:4px}
.tag.green{background:#e7f8ee;color:#05683a} .tag.red{background:#fdecec;color:var(--bad)} .tag.blue{background:#e8f0ff;color:#1a4a9c}
.row2{display:grid;gap:10px;grid-template-columns:1fr 1fr} @media(max-width:640px){.row2{grid-template-columns:1fr}}
.bar{height:8px;background:#e6ebe4;border-radius:99px;overflow:hidden;margin-top:6px} .bar>i{display:block;height:100%;background:var(--accent)}
.check{display:flex;align-items:center;gap:8px;font-weight:600;margin:10px 0}
.check input{width:auto}
</style></head><body><main>${body}</main></body></html>`;
}

const NAV = [
  { id: "dash", path: "/accounting", title: "儀表板" },
  { id: "txns", path: "/accounting/txns", title: "收支登錄" },
  { id: "review", path: "/accounting/review", title: "審核" },
  { id: "dues", path: "/accounting/dues", title: "會費對帳" },
  { id: "bank", path: "/accounting/bank", title: "銀行／活動通" },
  { id: "accounts", path: "/accounting/accounts", title: "科目預算" },
  { id: "users", path: "/accounting/users", title: "帳號", adminOnly: true },
  { id: "password", path: "/accounting/password", title: "變更密碼" },
];

function shell(title, activeId, user, body) {
  const roles = (user?.roles || []).map((r) => ROLE_LABELS[r] || r).join("、");
  const nav = NAV.filter((n) => !n.adminOnly || canAdmin(user))
    .map((n) => `<a href="${n.path}" class="${n.id === activeId ? "active" : ""}">${esc(n.title)}</a>`)
    .join("");
  return page(
    title,
    `<div class="top"><div>
<p class="sub" style="margin:0">協會帳務對帳｜截止 ${esc(SYSTEM_CUTOFF)} 起新系統</p>
<h1>${esc(title)}</h1>
<p class="sub">${esc(user?.displayName || user?.username || "")}${roles ? `（${esc(roles)}）` : ""} · <a href="/accounting/password">變更密碼</a></p>
</div>
<form method="post" action="/accounting/logout"><button class="gray" type="submit">登出</button></form></div>
<nav class="nav" aria-label="帳務導覽">${nav}</nav>
${body}`,
  );
}

function passwordPage(user, { error = "", ok = "" } = {}) {
  return shell(
    "變更密碼",
    "password",
    user,
    `<div class="card" style="max-width:420px">
<p class="sub" style="margin-top:0">帳號 <b>${esc(user.username)}</b>。變更後請用新密碼登入；目前工作階段仍有效直到登出。</p>
<form method="post" action="/accounting/password">
<label>目前密碼</label><input name="currentPassword" type="password" required autocomplete="current-password" autofocus>
<label>新密碼</label><input name="newPassword" type="password" required autocomplete="new-password">
<label>確認新密碼</label><input name="newPassword2" type="password" required autocomplete="new-password">
<button class="full" type="submit">更新密碼</button>
</form>
${ok ? `<div class="msg ok">${esc(ok)}</div>` : ""}
${error ? `<div class="msg err">${esc(error)}</div>` : ""}
</div>`,
  );
}

/* ---------- session ---------- */

async function hmacHex(key, msg) {
  const enc2 = new TextEncoder();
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

function sessionSecret(env) {
  return env.ACCOUNTING_SESSION_SECRET || env.ADMIN_PASSWORD || "acct-dev-insecure";
}

async function makeSession(env, userId, now = Date.now()) {
  const exp = Math.floor(now / 1e3) + MAX_AGE;
  const sig = await hmacHex(sessionSecret(env), `acct:${userId}:${exp}`);
  return `${userId}.${exp}.${sig}`;
}

async function readSession(request, env, now = Date.now()) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)tg_acct=([^;]+)/);
  if (!m) return null;
  const parts = decodeURIComponent(m[1]).split(".");
  if (parts.length !== 3) return null;
  const [userId, exp, sig] = parts;
  if (Number(exp) < now / 1e3) return null;
  const expect = await hmacHex(sessionSecret(env), `acct:${userId}:${exp}`);
  if (!safeEqual(expect, sig)) return null;
  const users = await loadUsers(env);
  const user = users.find((u) => u.id === userId && u.active !== false);
  return user || null;
}

function setCookie(token) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/accounting; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
}
function clearCookie() {
  return `${COOKIE}=; Path=/accounting; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

function bootstrapSecret(env) {
  return env.ACCOUNTING_BOOTSTRAP_SECRET || env.ADMIN_PASSWORD || "";
}

/* ---------- pages ---------- */

function loginPage(error = "", { bootstrap = false } = {}) {
  if (bootstrap) {
    return page(
      "建立第一位 Admin",
      `<h1>建立第一位 Admin</h1>
<p class="sub">尚無帳務帳號。請輸入現有 Worker <code>ADMIN_PASSWORD</code>（或 <code>ACCOUNTING_BOOTSTRAP_SECRET</code>）以開第一個 Admin。</p>
<form class="card" method="post" action="/accounting/bootstrap">
<label>Bootstrap 密鑰</label><input name="bootstrapSecret" type="password" required autocomplete="off">
<label>Admin 帳號</label><input name="username" required maxlength="40" autocomplete="username" placeholder="admin">
<label>顯示名稱</label><input name="displayName" maxlength="40" placeholder="財務 Admin">
<label>密碼</label><input name="password" type="password" required autocomplete="new-password">
<label>確認密碼</label><input name="password2" type="password" required autocomplete="new-password">
<button class="full" type="submit">建立 Admin 並登入</button>
${error ? `<div class="msg err">${esc(error)}</div>` : ""}
</form>`,
    );
  }
  return page(
    "帳務登入",
    `<h1>協會帳務系統</h1><p class="sub">中華益師益友協會｜與 LINE Bot 管理區完全分開</p>
<form class="card" method="post" action="/accounting/login">
<label>帳號</label><input name="username" required autocomplete="username" autofocus>
<label>密碼</label><input name="password" type="password" required autocomplete="current-password">
<button class="full" type="submit">登入</button>
${error ? `<div class="msg err">${esc(error)}</div>` : ""}
<p class="sub" style="margin-top:14px">帳號由帳務 Admin 手動開立。第一位 Admin 請走 bootstrap。<br><a href="/">← 回系統入口</a>（LINE 管理在另一區塊）</p>
</form>`,
  );
}

function fmtMoney(n) {
  return Number(n || 0).toLocaleString("zh-TW");
}

function statusTag(status) {
  const label = TXN_STATUS_LABELS[status] || status;
  const cls = status === "rejected" ? "red" : countsTowardTotal(status) ? "green" : "";
  return `<span class="tag ${cls}">${esc(label)}</span>`;
}

function bankHero(user, books) {
  const book = pickReconBook(books);
  const canEdit = canFinance(user) || canAdmin(user);
  const set = hasBankBalance(book);
  if (set) {
    const meta = [
      book.asOfDate ? `基準日 ${esc(book.asOfDate)}` : "",
      book.locked ? "已鎖定" : "未鎖定",
      canEdit ? `<a href="/accounting/dues" style="color:inherit;text-decoration:underline;opacity:.95">會費對帳調整</a>` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return `<div class="bank-hero" id="bank-balance-top" data-bank-balance="${esc(String(book.bankBalance))}">
<div class="label">銀行餘額</div>
<div class="amt">NT$ ${fmtMoney(book.bankBalance)}</div>
<div class="meta">${meta}</div>
${
  canEdit
    ? `<form class="bank-form" id="bank-balance-form">
<label>更新餘額 <input name="bankBalance" type="number" step="1" value="${esc(String(book.bankBalance))}" required></label>
<button type="submit">儲存</button>
</form>
<div id="bank-balance-msg"></div>
<script>
document.getElementById('bank-balance-form').onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const res = await fetch('/accounting/api/bank-balance', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ bankBalance: fd.get('bankBalance') })
  });
  const r = await res.json();
  const msg = document.getElementById('bank-balance-msg');
  if (!res.ok) { msg.className='msg err'; msg.textContent=r.error||'失敗'; return; }
  location.reload();
};
<\/script>`
    : ""
}
</div>`;
  }
  const edit = canEdit
    ? `<form class="bank-form" id="bank-balance-form">
<label>銀行餘額 <input name="bankBalance" type="number" step="1" placeholder="待填入" required></label>
<label>基準日 <input name="asOfDate" type="date" value="${esc(book?.asOfDate || "")}"></label>
<button type="submit">儲存</button>
</form>
<p class="sub" style="margin:8px 0 0;opacity:.85">不預填數字；你提供金額後再存。亦可至「會費對帳」鎖定完整基準。</p>
<div id="bank-balance-msg"></div>
<script>
document.getElementById('bank-balance-form').onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = { bankBalance: fd.get('bankBalance') };
  const d = fd.get('asOfDate');
  if (d) body.asOfDate = d;
  const res = await fetch('/accounting/api/bank-balance', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  const r = await res.json();
  const msg = document.getElementById('bank-balance-msg');
  if (!res.ok) { msg.className='msg err'; msg.textContent=r.error||'失敗'; return; }
  location.reload();
};
<\/script>`
    : `<p class="sub" style="margin:8px 0 0">請帳務 Admin／財務在此或「會費對帳」設定，目前不顯示估算值。</p>`;
  return `<div class="bank-hero unset" id="bank-balance-top" data-bank-balance="">
<div class="label">銀行餘額</div>
<div class="amt">尚未設定</div>
${edit}
</div>`;
}

function dashPage(user, progress, books, dues, lines) {
  const locked = pickReconBook(books);
  const investDues = dues.filter((d) => d.status === "investigate").length;
  const unmatched = lines.filter((l) => l.status === "unmatched").length;
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const incP = pct(progress.incomeActual, progress.incomeBudget);
  const expP = pct(progress.expenseActual, progress.expenseBudget);
  const cashLabel =
    locked && locked.cashBalance != null ? `現金 ${fmtMoney(locked.cashBalance)}` : "現金未設定";
  const bankLabel = hasBankBalance(locked) ? `銀行 ${fmtMoney(locked.bankBalance)}` : "銀行未設定";
  return shell(
    "預算達成儀表",
    "dash",
    user,
    `${bankHero(user, books)}
<div class="grid">
<div class="stat"><span>${esc(String(progress.year))} 收入（實支）</span><b>${fmtMoney(progress.incomeActual)}</b>
<div class="bar"><i style="width:${incP}%"></i></div><span>預算 ${fmtMoney(progress.incomeBudget)}（${incP}%）</span></div>
<div class="stat"><span>${esc(String(progress.year))} 支出（實支）</span><b>${fmtMoney(progress.expenseActual)}</b>
<div class="bar"><i style="width:${expP}%"></i></div><span>預算 ${fmtMoney(progress.expenseBudget)}（${expP}%）</span></div>
<div class="stat"><span>對帳基準</span><b>${locked?.asOfDate ? esc(locked.asOfDate) : "未鎖定"}</b>
<span>${locked ? `${cashLabel}｜${bankLabel}` : "請於頂欄或會費對帳設定"}</span></div>
<div class="stat"><span>待查／未配對</span><b>${investDues} / ${unmatched}</b><span>會費待查｜銀行明細未配對</span></div>
</div>
<h2>科目達成</h2>
<div class="card" style="overflow:auto"><table>
<thead><tr><th>科目</th><th>預算</th><th>實支</th><th>待審</th><th></th></tr></thead>
<tbody>${progress.rows
      .map((r) => {
        const p = pct(r.actual, r.budgetAmount);
        return `<tr><td>${esc(r.name)}<br><span class="hint">${esc(r.moiCategory || "")}${r.isTemporary ? ' <span class="tag">臨時</span>' : ""}</span></td>
<td>${fmtMoney(r.budgetAmount)}</td><td>${fmtMoney(r.actual)}</td><td>${fmtMoney(r.pending)}</td>
<td style="min-width:90px"><div class="bar"><i style="width:${p}%"></i></div></td></tr>`;
      })
      .join("")}</tbody></table></div>
<p class="sub">僅「已撥款／已付款」計入總額；開帳餘額不計年度預算達成。補正／補登另標。</p>`,
  );
}

function txnFormAccounts(accounts, kind) {
  return accounts
    .filter((a) => a.kind === kind)
    .map((a) => `<option value="${esc(a.id)}">${esc(a.code)} ${esc(a.name)}</option>`)
    .join("");
}

function txnsPage(user, accounts, txns) {
  const today = taipeiDate();
  const rows = [...txns].reverse().slice(0, 80);
  const canWrite = canHandler(user);
  const form = canWrite
    ? `<div class="card">
<form id="txn-form">
<div class="row2">
<div><label>類型</label><select id="type"><option value="expense">支出</option><option value="income">收入</option></select></div>
<div><label>狀態</label><select id="status"><option value="pending">待審</option>${canFinance(user) ? '<option value="appropriated">已撥款</option><option value="paid">已付款</option>' : ""}</select></div>
</div>
<label>科目</label><select id="accountId">${txnFormAccounts(accounts, "expense")}</select>
<div class="row2">
<div><label>金額</label><input id="amount" type="number" min="1" step="1" required></div>
<div><label>經手人</label><input id="handlerName" value="${esc(user.displayName || user.username)}" maxlength="40"></div>
</div>
<div class="row2">
<div><label>登錄日</label><input id="registeredAt" type="date" value="${esc(today)}" required></div>
<div><label>實際花費／入帳日</label><input id="effectiveAt" type="date" value="${esc(today)}" required></div>
</div>
<div id="expense-fields">
<label>採購項目</label><input id="purchaseItem" maxlength="500">
<div class="row2">
<div><label>受款人／墊付</label><input id="payee" maxlength="200" placeholder="受款人或 OOO 墊付"></div>
<div class="check"><input id="isAdvance" type="checkbox"><label for="isAdvance" style="margin:0">墊付</label></div>
</div>
<label>墊付人 <span class="hint">勾選墊付時填</span></label><input id="advanceBy" maxlength="100">
<label>憑證（發票／收據；無則物品照＋查價）</label><input id="voucher" type="file" accept="image/*,application/pdf">
</div>
<div id="income-fields" style="display:none">
<div class="row2">
<div><label>對象類型</label><select id="partyType"><option value="member">會員</option><option value="non_member">非會員</option><option value="org">單位</option><option value="other">其他</option></select></div>
<div><label>入帳管道</label><select id="channel"><option value="cash">現金</option><option value="transfer">轉帳</option><option value="accupass">活動通</option></select></div>
</div>
<label>對象名稱 <span class="hint">必填</span></label><input id="partyName" maxlength="200" placeholder="會員姓名／單位">
<label>來源說明</label><input id="sourceNote" maxlength="500">
</div>
<label class="check"><input id="isCorrection" type="checkbox"> <span>補正／補登 <span class="hint">未走系統的銀行收支，之後可與明細配對</span></span></label>
<label>補正說明</label><input id="correctionNote" maxlength="500" placeholder="例如：2026/11 轉帳漏登">
<label>備註</label><textarea id="note" rows="2" maxlength="2000"></textarea>
<button class="full" type="submit" id="txn-save">送出登錄</button>
<div id="txn-msg"></div>
</form></div>
<script>
const accExpense = ${JSON.stringify(accounts.filter((a) => a.kind === "expense").map((a) => ({ id: a.id, code: a.code, name: a.name })))};
const accIncome = ${JSON.stringify(accounts.filter((a) => a.kind === "income").map((a) => ({ id: a.id, code: a.code, name: a.name })))};
function fillAcc(kind) {
  const sel = document.getElementById('accountId');
  const list = kind === 'income' ? accIncome : accExpense;
  sel.innerHTML = list.map(a => '<option value="'+a.id+'">'+a.code+' '+a.name+'</option>').join('');
  document.getElementById('expense-fields').style.display = kind === 'expense' ? '' : 'none';
  document.getElementById('income-fields').style.display = kind === 'income' ? '' : 'none';
}
document.getElementById('type').onchange = (e) => fillAcc(e.target.value);
document.getElementById('txn-form').onsubmit = async (e) => {
  e.preventDefault();
  const msg = document.getElementById('txn-msg');
  const btn = document.getElementById('txn-save');
  btn.disabled = true;
  try {
    const type = document.getElementById('type').value;
    const body = {
      type, accountId: document.getElementById('accountId').value,
      amount: document.getElementById('amount').value,
      status: document.getElementById('status').value,
      registeredAt: document.getElementById('registeredAt').value,
      effectiveAt: document.getElementById('effectiveAt').value,
      handlerName: document.getElementById('handlerName').value,
      note: document.getElementById('note').value,
      isCorrection: document.getElementById('isCorrection').checked,
      correctionNote: document.getElementById('correctionNote').value,
    };
    if (type === 'expense') {
      body.purchaseItem = document.getElementById('purchaseItem').value;
      body.payee = document.getElementById('payee').value;
      body.isAdvance = document.getElementById('isAdvance').checked;
      body.advanceBy = document.getElementById('advanceBy').value;
    } else {
      body.partyType = document.getElementById('partyType').value;
      body.partyName = document.getElementById('partyName').value;
      body.channel = document.getElementById('channel').value;
      body.sourceNote = document.getElementById('sourceNote').value;
    }
    const file = document.getElementById('voucher')?.files?.[0];
    let res;
    if (file) {
      const fd = new FormData();
      Object.entries(body).forEach(([k,v]) => fd.append(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v ?? '')));
      fd.append('voucher', file);
      res = await fetch('/accounting/api/txns', { method: 'POST', body: fd });
    } else {
      res = await fetch('/accounting/api/txns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '失敗');
    location.reload();
  } catch (err) {
    msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false;
  }
};
<\/script>`
    : `<div class="card"><p class="sub">你的角色無法登錄收支。</p></div>`;

  const table = `<h2>最近登錄</h2><div class="card" style="overflow:auto"><table>
<thead><tr><th>日</th><th>類型</th><th>科目／內容</th><th>金額</th><th>狀態</th></tr></thead>
<tbody>${rows
    .map((t) => {
      const acc = accounts.find((a) => a.id === t.accountId);
      const flags =
        (t.isCorrection ? '<span class="tag blue">補正</span>' : "") +
        (t.isOpeningBalance ? '<span class="tag">開帳</span>' : "") +
        (t.matchId ? '<span class="tag green">已配對</span>' : "");
      const detail =
        t.type === "income"
          ? `${esc(t.partyName)}｜${esc(CHANNEL_LABELS[t.channel] || t.channel || "")}`
          : esc(t.purchaseItem || t.payee || "");
      return `<tr><td>${esc(t.effectiveAt)}<br><span class="hint">${esc(t.handlerName || "")}</span></td>
<td>${t.type === "income" ? "收入" : "支出"} ${flags}</td>
<td>${esc(acc?.name || t.accountId)}<br><span class="hint">${detail}</span></td>
<td>${fmtMoney(t.amount)}</td><td>${statusTag(t.status)}</td></tr>`;
    })
    .join("") || "<tr><td colspan=5>尚無</td></tr>"}</tbody></table></div>`;

  return shell("收支登錄", "txns", user, `${form}${table}`);
}

function reviewPage(user, accounts, txns) {
  if (!canFinance(user)) {
    return shell("審核", "review", user, `<div class="card"><p class="sub">僅財務／Admin 可審核。</p></div>`);
  }
  const pending = txns.filter((t) => t.status === TXN_STATUS.pending && !t.isReadOnly);
  return shell(
    "財務審核",
    "review",
    user,
    `<div class="card" style="overflow:auto"><table>
<thead><tr><th>內容</th><th>金額</th><th>操作</th></tr></thead>
<tbody>${pending
      .map((t) => {
        const acc = accounts.find((a) => a.id === t.accountId);
        return `<tr data-id="${esc(t.id)}"><td>${esc(acc?.name || "")}｜${t.type === "income" ? "收入" : "支出"}
${t.isCorrection ? '<span class="tag blue">補正</span>' : ""}
<br><span class="hint">${esc(t.effectiveAt)}｜${esc(t.handlerName)}｜${esc(t.partyName || t.purchaseItem || t.payee || "")}</span></td>
<td>${fmtMoney(t.amount)}</td>
<td>
<button type="button" data-st="appropriated">已撥款</button>
<button type="button" data-st="paid">已付款</button>
<button type="button" class="red" data-st="rejected">不通過</button>
</td></tr>`;
      })
      .join("") || "<tr><td colspan=3>沒有待審</td></tr>"}</tbody></table></div>
<script>
document.querySelectorAll('[data-st]').forEach(btn => btn.onclick = async () => {
  const id = btn.closest('tr').dataset.id;
  const res = await fetch('/accounting/api/txns/status', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ id, status: btn.dataset.st }) });
  const r = await res.json();
  if (!res.ok) return alert(r.error || '失敗');
  location.reload();
});
<\/script>`,
  );
}

function duesPage(user, dues, books) {
  const canEdit = canFinance(user) || canAdmin(user);
  const book = books[0];
  return shell(
    "會員會費對帳",
    "dues",
    user,
    `<div class="card">
<h2 style="margin-top:0">對帳基準日（現金＋銀行鎖定）</h2>
<p class="sub">歷史爛帳清帳步驟 1：鎖定基準餘額後，開帳餘額／待查差額才有依據。</p>
<form id="book-form" class="row2">
<div><label>基準日</label><input id="asOfDate" type="date" value="${esc(book?.asOfDate || "2026-12-31")}" ${book?.locked ? "disabled" : ""}></div>
<div><label>現金餘額</label><input id="cashBalance" type="number" value="${esc(String(book?.cashBalance ?? ""))}" ${book?.locked ? "disabled" : ""}></div>
<div><label>銀行餘額</label><input id="bankBalance" type="number" value="${esc(String(book?.bankBalance ?? ""))}" ${book?.locked ? "disabled" : ""}></div>
<div><label>備註</label><input id="bookNote" value="${esc(book?.note || "")}" ${book?.locked ? "disabled" : ""}></div>
</form>
${canEdit && !book?.locked ? `<button type="button" id="book-lock">鎖定基準</button>` : book?.locked ? `<p class="ok msg" style="margin-top:10px">已鎖定 ${esc(book.asOfDate)}</p>` : ""}
<div id="book-msg"></div>
</div>
${canEdit ? `<div class="card" style="margin-top:12px">
<h2 style="margin-top:0">新增會費列（開帳／應收已收）</h2>
<div class="row2">
<div><label>會員代號</label><input id="memberKey"></div>
<div><label>姓名</label><input id="memberName"></div>
<div><label>年度</label><input id="dueYear" type="number" value="${DEFAULT_BUDGET_YEAR}"></div>
<div><label>費別</label><select id="feeType"><option value="join">入會費</option><option value="annual_general">常年會費－一般</option><option value="annual_plus">常年會費－Plus</option><option value="activity">活動</option></select></div>
<div><label>應收</label><input id="expectedAmount" type="number"></div>
<div><label>已收</label><input id="receivedAmount" type="number" value="0"></div>
</div>
<label>備註</label><input id="dueNote">
<button type="button" id="due-add" style="margin-top:10px">新增</button>
<p class="sub">差額≠0 且已收&gt;0 → 自動標「待查差額」。可另建開帳餘額收入（isOpeningBalance）。</p>
<div id="due-msg"></div>
</div>` : ""}
<h2>會費清單</h2>
<div class="card" style="overflow:auto"><table>
<thead><tr><th>會員</th><th>費別</th><th>應收</th><th>已收</th><th>差額</th><th>狀態</th></tr></thead>
<tbody>${dues
      .map(
        (d) => `<tr><td>${esc(d.memberName)}<br><span class="hint">${esc(d.memberKey)}</span></td>
<td>${esc(d.feeType)} ${d.year}</td><td>${fmtMoney(d.expectedAmount)}</td><td>${fmtMoney(d.receivedAmount)}</td>
<td>${fmtMoney(d.diff)}</td><td><span class="tag ${d.status === "investigate" ? "red" : d.status === "matched" ? "green" : ""}">${esc(DUES_STATUS_LABELS[d.status] || d.status)}</span></td></tr>`,
      )
      .join("") || "<tr><td colspan=6>尚無</td></tr>"}</tbody></table></div>
<script>
const canEdit = ${canEdit ? "true" : "false"};
if (canEdit && document.getElementById('book-lock')) {
  document.getElementById('book-lock').onclick = async () => {
    const body = {
      asOfDate: document.getElementById('asOfDate').value,
      cashBalance: document.getElementById('cashBalance').value,
      bankBalance: document.getElementById('bankBalance').value,
      note: document.getElementById('bookNote').value,
      locked: true,
    };
    const res = await fetch('/accounting/api/books', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    const r = await res.json();
    const msg = document.getElementById('book-msg');
    if (!res.ok) { msg.className='msg err'; msg.textContent=r.error||'失敗'; return; }
    location.reload();
  };
}
if (document.getElementById('due-add')) {
  document.getElementById('due-add').onclick = async () => {
    const body = {
      memberKey: document.getElementById('memberKey').value,
      memberName: document.getElementById('memberName').value,
      year: document.getElementById('dueYear').value,
      feeType: document.getElementById('feeType').value,
      expectedAmount: document.getElementById('expectedAmount').value,
      receivedAmount: document.getElementById('receivedAmount').value,
      note: document.getElementById('dueNote').value,
    };
    const res = await fetch('/accounting/api/dues', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    const r = await res.json();
    if (!res.ok) { document.getElementById('due-msg').className='msg err'; document.getElementById('due-msg').textContent=r.error||'失敗'; return; }
    location.reload();
  };
}
<\/script>`,
  );
}

function bankPage(user, batches, lines, txns, accounts) {
  const canEdit = canFinance(user) || canAdmin(user);
  const unmatched = lines.filter((l) => l.status === LINE_STATUS.unmatched);
  const corrections = txns.filter((t) => t.isCorrection);
  return shell(
    "銀行／活動通對帳",
    "bank",
    user,
    `<div class="card">
<p class="sub">匯入解析（CSV／銀行明細）列二期；初版可建批次＋手動明細行，再與系統交易／補正配對。</p>
${canEdit ? `<div class="row2">
<div><label>來源</label><select id="impSource"><option value="bank">銀行</option><option value="accupass">活動通</option></select></div>
<div><label>檔名／標籤</label><input id="impFilename" placeholder="2026-12 銀行流水.xlsx"></div>
</div>
<button type="button" id="imp-create" style="margin-top:8px">建立匯入批次（骨架）</button>
<div id="imp-msg"></div>
<hr style="border:none;border-top:1px solid #d7ddd6;margin:16px 0">
<h2 style="margin-top:0">手動加一筆明細</h2>
<div class="row2">
<div><label>批次</label><select id="lineBatch">${batches.map((b) => `<option value="${esc(b.id)}">${esc(b.source)}｜${esc(b.filename || b.id)}</option>`).join("") || "<option value=''>請先建立批次</option>"}</select></div>
<div><label>日期</label><input id="lineDate" type="date"></div>
<div><label>金額</label><input id="lineAmount" type="number"></div>
<div><label>摘要</label><input id="lineDesc"></div>
</div>
<button type="button" id="line-add" style="margin-top:8px">新增明細行</button>
` : ""}
</div>
<h2>匯入批次</h2>
<div class="card" style="overflow:auto"><table>
<thead><tr><th>來源</th><th>檔名</th><th>解析</th><th>行數</th></tr></thead>
<tbody>${batches
      .map(
        (b) =>
          `<tr><td>${esc(IMPORT_SOURCES[b.source] ? (b.source === "bank" ? "銀行" : "活動通") : b.source)}</td>
<td>${esc(b.filename)}</td><td>${esc(b.parseStatus)}<br><span class="hint">${esc(b.parseNote || "")}</span></td><td>${esc(String(b.lineCount || 0))}</td></tr>`,
      )
      .join("") || "<tr><td colspan=4>尚無</td></tr>"}</tbody></table></div>
<h2>未配對明細</h2>
<div class="card" style="overflow:auto"><table>
<thead><tr><th>日</th><th>金額</th><th>摘要</th><th>配對</th></tr></thead>
<tbody>${unmatched
      .map((l) => {
        const opts = txns
          .filter((t) => !t.matchId && Math.abs(t.amount) === Math.abs(l.amount))
          .concat(corrections.filter((t) => !t.matchId))
          .filter((t, i, arr) => arr.findIndex((x) => x.id === t.id) === i)
          .slice(0, 30)
          .map((t) => {
            const acc = accounts.find((a) => a.id === t.accountId);
            return `<option value="${esc(t.id)}">${esc(t.effectiveAt)} ${fmtMoney(t.amount)} ${esc(acc?.name || "")}${t.isCorrection ? "［補正］" : ""}</option>`;
          })
          .join("");
        return `<tr data-line="${esc(l.id)}"><td>${esc(l.txnDate)}</td><td>${fmtMoney(l.amount)}</td><td>${esc(l.description)}</td>
<td>${canEdit ? `<select data-match>${opts || "<option value=''>（無候選）</option>"}</select>
<button type="button" data-do-match>配對</button>` : "—"}</td></tr>`;
      })
      .join("") || "<tr><td colspan=4>無未配對</td></tr>"}</tbody></table></div>
<h2>補正／補登交易</h2>
<p class="sub">未走系統的銀行收支請在「收支登錄」勾選補正；此處列出供與明細配對。</p>
<div class="card" style="overflow:auto"><table>
<thead><tr><th>日</th><th>金額</th><th>說明</th><th>配對</th></tr></thead>
<tbody>${corrections
      .map((t) => {
        const acc = accounts.find((a) => a.id === t.accountId);
        return `<tr><td>${esc(t.effectiveAt)}</td><td>${fmtMoney(t.amount)}</td>
<td>${esc(acc?.name || "")}｜${esc(t.correctionNote || t.note || "")} ${statusTag(t.status)}</td>
<td>${t.matchId ? `<span class="tag green">已配對</span>` : '<span class="tag">未配對</span>'}</td></tr>`;
      })
      .join("") || "<tr><td colspan=4>尚無補正</td></tr>"}</tbody></table></div>
<script>
${canEdit ? `
document.getElementById('imp-create')?.addEventListener('click', async () => {
  const res = await fetch('/accounting/api/imports', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
    source: document.getElementById('impSource').value,
    filename: document.getElementById('impFilename').value,
  })});
  const r = await res.json();
  if (!res.ok) { document.getElementById('imp-msg').className='msg err'; document.getElementById('imp-msg').textContent=r.error||'失敗'; return; }
  location.reload();
});
document.getElementById('line-add')?.addEventListener('click', async () => {
  const res = await fetch('/accounting/api/import-lines', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
    batchId: document.getElementById('lineBatch').value,
    source: document.getElementById('impSource')?.value || 'bank',
    txnDate: document.getElementById('lineDate').value,
    amount: document.getElementById('lineAmount').value,
    description: document.getElementById('lineDesc').value,
  })});
  const r = await res.json();
  if (!res.ok) return alert(r.error||'失敗');
  location.reload();
});
document.querySelectorAll('[data-do-match]').forEach(btn => btn.onclick = async () => {
  const tr = btn.closest('tr');
  const lineId = tr.dataset.line;
  const txnId = tr.querySelector('[data-match]').value;
  if (!txnId) return alert('請選交易');
  const res = await fetch('/accounting/api/match', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ lineId, txnId })});
  const r = await res.json();
  if (!res.ok) return alert(r.error||'失敗');
  location.reload();
});
` : ""}
<\/script>`,
  );
}

function accountsPage(user, accounts) {
  const canEdit = canAdmin(user);
  return shell(
    "科目與預算",
    "accounts",
    user,
    `${canEdit ? `<div class="card">
<h2 style="margin-top:0">新增臨時計畫／科目</h2>
<div class="row2">
<div><label>類型</label><select id="accKind"><option value="expense">支出</option><option value="income">收入</option></select></div>
<div><label>代碼</label><input id="accCode" placeholder="E3-TMP1"></div>
<div><label>名稱</label><input id="accName"></div>
<div><label>內政部類</label><input id="accMoi" placeholder="業務費"></div>
<div><label>預算</label><input id="accBudget" type="number" value="0"></div>
<div><label>計畫名</label><input id="accPlan"></div>
</div>
<button type="button" id="acc-add" style="margin-top:8px">新增</button>
<div id="acc-msg"></div>
</div>` : ""}
<div class="card" style="margin-top:12px;overflow:auto"><table>
<thead><tr><th>代碼</th><th>名稱</th><th>類</th><th>預算</th></tr></thead>
<tbody>${accounts
      .map(
        (a) =>
          `<tr><td>${esc(a.code)}</td><td>${esc(a.name)}${a.isTemporary ? ' <span class="tag">臨時</span>' : ""}</td>
<td>${esc(a.moiCategory || "")}</td><td>${fmtMoney(a.budgetAmount)}</td></tr>`,
      )
      .join("")}</tbody></table></div>
<script>
document.getElementById('acc-add')?.addEventListener('click', async () => {
  const res = await fetch('/accounting/api/accounts', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
    kind: document.getElementById('accKind').value,
    code: document.getElementById('accCode').value,
    name: document.getElementById('accName').value,
    moiCategory: document.getElementById('accMoi').value,
    budgetAmount: document.getElementById('accBudget').value,
    planName: document.getElementById('accPlan').value,
    isTemporary: true,
  })});
  const r = await res.json();
  if (!res.ok) { document.getElementById('acc-msg').className='msg err'; document.getElementById('acc-msg').textContent=r.error||'失敗'; return; }
  location.reload();
});
<\/script>`,
  );
}

function usersPage(user, users) {
  if (!canAdmin(user)) {
    return shell("帳號", "users", user, `<div class="card"><p class="sub">僅 Admin。</p></div>`);
  }
  const roleChecks = Object.entries(ROLE_LABELS)
    .map(([k, lab]) => `<label class="check" style="display:inline-flex;margin-right:12px"><input type="checkbox" name="roles" value="${k}"> ${esc(lab)}</label>`)
    .join("");
  return shell(
    "帳號管理",
    "users",
    user,
    `<div class="card">
<h2 style="margin-top:0">開新帳號</h2>
<div class="row2">
<div><label>帳號</label><input id="uUser"></div>
<div><label>顯示名</label><input id="uName"></div>
<div><label>密碼</label><input id="uPass" type="password"></div>
</div>
<label>角色（可重疊）</label><div>${roleChecks}</div>
<button type="button" id="u-add" style="margin-top:10px">建立</button>
<div id="u-msg"></div>
</div>
<h2>現有帳號</h2>
<div class="card" style="overflow:auto"><table>
<thead><tr><th>帳號</th><th>角色</th><th></th></tr></thead>
<tbody>${users
      .map(
        (u) =>
          `<tr><td>${esc(u.displayName)}<br><span class="hint">${esc(u.username)}</span></td>
<td>${(u.roles || []).map((r) => esc(ROLE_LABELS[r] || r)).join("、")}</td>
<td>${u.active === false ? "停用" : "啟用"}</td></tr>`,
      )
      .join("")}</tbody></table></div>
<script>
document.getElementById('u-add').onclick = async () => {
  const roles = [...document.querySelectorAll('input[name=roles]:checked')].map(x => x.value);
  const res = await fetch('/accounting/api/users', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({
    username: document.getElementById('uUser').value,
    displayName: document.getElementById('uName').value,
    password: document.getElementById('uPass').value,
    roles,
  })});
  const r = await res.json();
  if (!res.ok) { document.getElementById('u-msg').className='msg err'; document.getElementById('u-msg').textContent=r.error||'失敗'; return; }
  location.reload();
};
<\/script>`,
  );
}

/* ---------- API helpers ---------- */

async function parseBody(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const fd = await request.formData();
    const obj = {};
    for (const [k, v] of fd.entries()) {
      if (v instanceof File) obj[k] = v;
      else if (v === "1" || v === "true") obj[k] = true;
      else if (v === "0" || v === "false") obj[k] = false;
      else obj[k] = v;
    }
    return obj;
  }
  if (ct.includes("application/json")) return request.json();
  const fd = await request.formData();
  return Object.fromEntries(fd.entries());
}

async function requireUser(request, env) {
  const user = await readSession(request, env);
  if (!user) throw new HttpError("請先登入", 401);
  return user;
}

/* ---------- router ---------- */

export async function handleAccounting(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/accounting";
  const method = request.method;

  // bootstrap
  if (path === "/accounting/bootstrap" && method === "POST") {
    const users = await loadUsers(env);
    if (users.length) return html(loginPage("已有帳號，請直接登入"), 400);
    if (!sameOrigin(request)) return html(loginPage("來源不符", { bootstrap: true }), 403);
    const body = await parseBody(request);
    const secret = bootstrapSecret(env);
    if (!secret || String(body.bootstrapSecret || "") !== secret) {
      return html(loginPage("Bootstrap 密鑰不對", { bootstrap: true }), 401);
    }
    if (String(body.password || "") !== String(body.password2 || "")) {
      return html(loginPage("兩次密碼不一致", { bootstrap: true }), 400);
    }
    if (!String(body.password || "")) {
      return html(loginPage("密碼不可為空", { bootstrap: true }), 400);
    }
    const admin = await createUserRecord({
      username: body.username,
      password: body.password,
      displayName: body.displayName || body.username,
      roles: [ROLES.admin, ROLES.finance, ROLES.handler, ROLES.chair],
    });
    await saveUsers(env, [admin]);
    await ensureSeeded(env);
    await saveMeta(env, { ...(await loadMeta(env)), bootstrapDone: true, seededYear: DEFAULT_BUDGET_YEAR });
    const token = await makeSession(env, admin.id);
    return redirect("/accounting", { "Set-Cookie": setCookie(token) });
  }

  if (path === "/accounting/login" && method === "POST") {
    if (!sameOrigin(request)) return html(loginPage("來源不符"), 403);
    const body = await parseBody(request);
    const users = await loadUsers(env);
    const u = findUser(users, body.username);
    if (!u || u.active === false || !(await verifyUserPassword(u, body.password))) {
      return html(loginPage("帳號或密碼錯誤"), 401);
    }
    await ensureSeeded(env);
    const token = await makeSession(env, u.id);
    return redirect("/accounting", { "Set-Cookie": setCookie(token) });
  }

  if (path === "/accounting/logout" && method === "POST") {
    return redirect("/accounting", { "Set-Cookie": clearCookie() });
  }

  if (path === "/accounting/password" && method === "POST") {
    const sessionUser = await readSession(request, env);
    if (!sessionUser) return html(loginPage("請先登入"), 401);
    if (!sameOrigin(request)) return html(passwordPage(sessionUser, { error: "來源不符" }), 403);
    const body = await parseBody(request);
    const all = await loadUsers(env);
    const idx = all.findIndex((u) => u.id === sessionUser.id);
    if (idx < 0) return html(loginPage("請先登入"), 401);
    const full = all[idx];
    if (!(await verifyUserPassword(full, body.currentPassword))) {
      return html(passwordPage(sessionUser, { error: "目前密碼不對" }), 401);
    }
    if (String(body.newPassword || "") !== String(body.newPassword2 || "")) {
      return html(passwordPage(sessionUser, { error: "兩次新密碼不一致" }), 400);
    }
    try {
      assertPassword(body.newPassword);
    } catch (e) {
      return html(passwordPage(sessionUser, { error: e.message || "密碼不可為空" }), 400);
    }
    if (String(body.newPassword) === String(body.currentPassword || "")) {
      return html(passwordPage(sessionUser, { error: "新密碼不可與目前密碼相同" }), 400);
    }
    all[idx] = await setUserPassword(full, body.newPassword);
    await saveUsers(env, all);
    return html(passwordPage(sessionUser, { ok: "密碼已更新。下次登入請使用新密碼。" }));
  }

  // voucher binary
  if (path.startsWith("/accounting/voucher/") && method === "GET") {
    const user = await readSession(request, env);
    if (!user) return new Response("login", { status: 401 });
    const vid = path.slice("/accounting/voucher/".length);
    const v = await getVoucher(env, vid);
    if (!v) return new Response("not found", { status: 404 });
    return new Response(v.buf, {
      headers: { "Content-Type": v.mime || "application/octet-stream", "Cache-Control": "private, max-age=3600" },
    });
  }

  const users = await loadUsers(env);
  const needBootstrap = users.length === 0;

  // public login / bootstrap gate
  if ((path === "/accounting" || path === "/accounting/login") && method === "GET") {
    const user = await readSession(request, env);
    if (!user) return html(loginPage("", { bootstrap: needBootstrap }));
    if (path === "/accounting/login") return redirect("/accounting");
  }

  // API + pages need auth (except above)
  let user = await readSession(request, env);
  if (!user) {
    if (path.startsWith("/accounting/api/")) return json({ error: "請先登入" }, 401);
    return html(loginPage("", { bootstrap: needBootstrap }), path === "/accounting" ? 200 : 401);
  }

  await ensureSeeded(env);

  /* ----- APIs ----- */
  if (path.startsWith("/accounting/api/") && method === "POST") {
    if (!sameOrigin(request)) return json({ error: "來源不符" }, 403);
    try {
      if (path === "/accounting/api/txns") {
        if (!canHandler(user)) return json({ error: "無權登錄" }, 403);
        const body = await parseBody(request);
        const vouchers = [];
        if (body.voucher instanceof File && body.voucher.size > 0) {
          if (body.voucher.size > 4.5 * 1024 * 1024) return json({ error: "憑證請小於 4.5MB（KV 限制）" }, 400);
          const bytes = await body.voucher.arrayBuffer();
          const meta = await putVoucher(env, {
            mime: body.voucher.type,
            bytes,
            name: body.voucher.name,
          });
          vouchers.push({ ...meta, kind: "invoice" });
        }
        const txn = normalizeTxnInput(
          { ...body, vouchers, isCorrection: Boolean(body.isCorrection), correctionNote: body.correctionNote || "" },
          { user },
        );
        // 補正預設仍待審，財務可過；開帳餘額標記可經 API 另傳
        if (body.isOpeningBalance) {
          txn.isOpeningBalance = true;
          txn.isReadOnly = true;
        }
        const txns = await loadTxns(env);
        txns.push(txn);
        await saveTxns(env, txns);
        return json({ ok: true, txn });
      }

      if (path === "/accounting/api/txns/status") {
        if (!canFinance(user)) return json({ error: "僅財務可審核" }, 403);
        const body = await parseBody(request);
        if (!TXN_STATUS[body.status]) return json({ error: "狀態無效" }, 400);
        const txns = await loadTxns(env);
        const i = txns.findIndex((t) => t.id === body.id);
        if (i < 0) return json({ error: "找不到交易" }, 404);
        if (txns[i].isReadOnly && !txns[i].isCorrection) return json({ error: "舊帳只讀" }, 400);
        txns[i] = {
          ...txns[i],
          status: body.status,
          reviewedBy: user.id,
          reviewedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await saveTxns(env, txns);
        return json({ ok: true, txn: txns[i] });
      }

      if (path === "/accounting/api/accounts") {
        if (!canAdmin(user)) return json({ error: "僅 Admin" }, 403);
        const body = await parseBody(request);
        const accounts = await loadAccounts(env);
        const acc = {
          id: newId("acc"),
          year: DEFAULT_BUDGET_YEAR,
          kind: body.kind === "income" ? "income" : "expense",
          code: String(body.code || "").trim(),
          name: String(body.name || "").trim(),
          moiCategory: String(body.moiCategory || "").trim(),
          budgetAmount: Math.round(Number(body.budgetAmount) || 0),
          isTemporary: true,
          planName: String(body.planName || "").trim(),
          note: "",
          createdAt: new Date().toISOString(),
        };
        if (!acc.code || !acc.name) return json({ error: "代碼與名稱必填" }, 400);
        accounts.push(acc);
        await saveAccounts(env, accounts);
        return json({ ok: true, account: acc });
      }

      if (path === "/accounting/api/users") {
        if (!canAdmin(user)) return json({ error: "僅 Admin" }, 403);
        const body = await parseBody(request);
        const list = await loadUsers(env);
        if (findUser(list, body.username)) return json({ error: "帳號已存在" }, 400);
        if (!String(body.password || "")) return json({ error: "密碼不可為空" }, 400);
        const nu = await createUserRecord({
          username: body.username,
          password: body.password,
          displayName: body.displayName,
          roles: body.roles || [],
        });
        if (!nu.roles.length) return json({ error: "至少選一個角色" }, 400);
        list.push(nu);
        await saveUsers(env, list);
        return json({ ok: true, user: publicUser(nu) });
      }

      if (path === "/accounting/api/bank-balance") {
        if (!canFinance(user) && !canAdmin(user)) return json({ error: "無權" }, 403);
        const body = await parseBody(request);
        const bankBalance = parseOptionalMoney(body.bankBalance);
        if (bankBalance == null) return json({ error: "請填銀行餘額（不預填；需你提供數字）" }, 400);
        const books = await loadBooks(env);
        const existing = pickReconBook(books);
        const asOfDate = String(body.asOfDate || existing?.asOfDate || taipeiDate()).slice(0, 10);
        const book = normalizeBook(
          {
            ...(existing || {}),
            asOfDate,
            cashBalance: existing ? existing.cashBalance : body.cashBalance,
            bankBalance,
            locked: existing ? existing.locked : false,
            lockedAt: existing?.lockedAt,
            lockedBy: existing?.lockedBy,
            note: existing?.note || body.note || "",
            id: existing?.id,
            createdAt: existing?.createdAt,
          },
          { user },
        );
        await saveBooks(env, [book, ...books.filter((b) => b.id !== book.id)]);
        return json({ ok: true, book });
      }

      if (path === "/accounting/api/books") {
        if (!canFinance(user) && !canAdmin(user)) return json({ error: "無權" }, 403);
        const body = await parseBody(request);
        const books = await loadBooks(env);
        if (books.some((b) => b.locked) && body.locked) {
          // 允許更新備註以外：初版僅一個鎖定簿
          return json({ error: "已有鎖定基準，初版不重複鎖定" }, 400);
        }
        const book = normalizeBook(body, { user });
        if (!book.asOfDate) return json({ error: "基準日必填" }, 400);
        await saveBooks(env, [book, ...books.filter((b) => b.id !== book.id)]);
        return json({ ok: true, book });
      }

      if (path === "/accounting/api/dues") {
        if (!canFinance(user) && !canAdmin(user)) return json({ error: "無權" }, 403);
        const body = await parseBody(request);
        const due = normalizeDue(body);
        if (!due.memberName) return json({ error: "姓名必填" }, 400);
        const dues = await loadDues(env);
        dues.push(due);
        await saveDues(env, dues);
        return json({ ok: true, due });
      }

      if (path === "/accounting/api/imports") {
        if (!canFinance(user) && !canAdmin(user)) return json({ error: "無權" }, 403);
        const body = await parseBody(request);
        const batch = normalizeImportBatch(body, { user });
        const batches = await loadImportBatches(env);
        batches.push(batch);
        await saveImportBatches(env, batches);
        return json({ ok: true, batch });
      }

      if (path === "/accounting/api/import-lines") {
        if (!canFinance(user) && !canAdmin(user)) return json({ error: "無權" }, 403);
        const body = await parseBody(request);
        if (!body.batchId) return json({ error: "需要 batchId" }, 400);
        const line = normalizeImportLine(body);
        const lines = await loadImportLines(env);
        lines.push(line);
        await saveImportLines(env, lines);
        const batches = await loadImportBatches(env);
        const bi = batches.findIndex((b) => b.id === line.batchId);
        if (bi >= 0) {
          batches[bi] = { ...batches[bi], lineCount: (batches[bi].lineCount || 0) + 1, parseStatus: "manual" };
          await saveImportBatches(env, batches);
        }
        return json({ ok: true, line });
      }

      if (path === "/accounting/api/match") {
        if (!canFinance(user) && !canAdmin(user)) return json({ error: "無權" }, 403);
        const body = await parseBody(request);
        const lines = await loadImportLines(env);
        const txns = await loadTxns(env);
        const li = lines.findIndex((l) => l.id === body.lineId);
        const ti = txns.findIndex((t) => t.id === body.txnId);
        if (li < 0 || ti < 0) return json({ error: "找不到明細或交易" }, 404);
        const { line, txn } = matchLineToTxn(lines[li], txns[ti]);
        lines[li] = line;
        txns[ti] = txn;
        await saveImportLines(env, lines);
        await saveTxns(env, txns);
        return json({ ok: true, line, txn });
      }

      return json({ error: "未知 API" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      return json({ error: e.message || "錯誤" }, 400);
    }
  }

  /* ----- pages ----- */
  const accounts = await loadAccounts(env);
  const txns = await loadTxns(env);
  const books = await loadBooks(env);
  const dues = await loadDues(env);
  const batches = await loadImportBatches(env);
  const lines = await loadImportLines(env);

  if (path === "/accounting" && method === "GET") {
    if (!canViewReports(user)) return html(shell("無權限", "dash", user, `<div class="card">角色不足</div>`), 403);
    const progress = budgetProgress(accounts, txns);
    return html(dashPage(user, progress, books, dues, lines));
  }
  if (path === "/accounting/txns" && method === "GET") return html(txnsPage(user, accounts, txns));
  if (path === "/accounting/review" && method === "GET") return html(reviewPage(user, accounts, txns));
  if (path === "/accounting/dues" && method === "GET") return html(duesPage(user, dues, books));
  if (path === "/accounting/bank" && method === "GET") return html(bankPage(user, batches, lines, txns, accounts));
  if (path === "/accounting/accounts" && method === "GET") return html(accountsPage(user, accounts));
  if (path === "/accounting/users" && method === "GET") return html(usersPage(user, users));
  if (path === "/accounting/password" && method === "GET") return html(passwordPage(user));

  return html(shell("找不到", "dash", user, `<div class="card"><p><a href="/accounting">回儀表板</a></p></div>`), 404);
}
