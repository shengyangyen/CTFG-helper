import { GENDERS, MEMBER_TYPES, PLANS, EDUCATIONS, INTENTS, PAY_METHODS } from "./member.js";

const PRIVACY_NOTICE = [
  "中華益師益友協會為辦理會員入會登記、會籍管理、會務通知與資料寄送、會費對帳及依法令規定之作業，蒐集你在本表填寫的姓名、性別、聯絡方式、出生日期、出生地、身分證字號、學歷、經歷、地址、繳費資料，以及你的 LINE 帳號識別碼與顯示名稱。",
  "資料只供協會理監事及經授權的會務人員在上述目的內使用，存放在協會管理的 Google 試算表，不會提供給第三人（法令要求者除外）。",
  "必填欄位不填，無法完成會員登記。你可以隨時請求查詢、更正或刪除資料，請洽協會信箱 ctfgroup21@gmail.com。"
];
export function renderMemberPage(env) {
  const liffId = /^[\w-]{5,64}$/.test(env.LIFF_ID || "") ? env.LIFF_ID : "";
  const data = JSON.stringify({
    liffId,
    opts: { GENDERS, MEMBER_TYPES, PLANS, EDUCATIONS, INTENTS, PAY_METHODS },
    privacy: PRIVACY_NOTICE
  }).replace(/</g, "\<");
  return `<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>會員資料填寫｜中華益師益友協會</title>
<style>
  *{box-sizing:border-box}
  body{font-family:-apple-system,"Noto Sans TC","PingFang TC",sans-serif;margin:0;background:#f6f7f5;color:#222}
  main{max-width:480px;margin:0 auto;padding:20px 18px 40px}
  h1{font-size:22px;margin:0 0 4px} .sub{color:#666;margin:0 0 14px;font-size:14px}
  h2{font-size:15px;color:#05683a;margin:28px 0 0;padding-bottom:6px;border-bottom:2px solid #06c755}
  label.l{display:block;font-weight:600;margin:16px 0 6px;font-size:15px}
  .req{color:#d33;margin-left:2px}
  .hint{font-size:12.5px;color:#888;font-weight:400;display:block;margin-top:2px}
  select,input[type=text],input[type=tel],input[type=email],input[type=number],input[type=date],textarea{width:100%;font-size:17px;padding:11px 12px;border:1px solid #ccc;border-radius:10px;background:#fff;font-family:inherit}
  textarea{min-height:92px;resize:vertical}
  .row{display:flex;gap:8px;align-items:center} .row input{flex:1;min-width:0;text-align:center} .row span{font-size:15px}
  .opts{display:flex;flex-direction:column;gap:8px}
  .opt{display:flex;align-items:flex-start;gap:8px;border:1px solid #ccc;border-radius:10px;padding:11px 12px;background:#fff;font-size:16px;line-height:1.4}
  .opt input{margin-top:4px;flex:none} .opt:has(input:checked){border-color:#06c755;background:#e7f8ee}
  .opts.two{flex-direction:row;gap:8px} .two .opt{flex:1;justify-content:center;padding:11px 6px;font-size:15px;white-space:nowrap}
  .notice{background:#fff8e1;border:1px solid #f0d78c;border-radius:10px;padding:12px;font-size:13.5px;line-height:1.6;margin-top:12px}
  .notice b{color:#8a5a00}
  .banner{background:#e8f1fd;border:1px solid #b8d2f5;border-radius:10px;padding:12px;font-size:14px;line-height:1.5;margin:10px 0;display:none}
  .pv{background:#fde8c8;color:#8a4b00;border-radius:10px;padding:10px 12px;font-size:13.5px;margin:0 0 12px;display:none}
  button{width:100%;margin-top:24px;font-size:18px;padding:14px;border:0;border-radius:12px;background:#06c755;color:#fff;font-weight:700}
  button:disabled{background:#9ad9b2}
  .msg{margin-top:16px;padding:14px;border-radius:10px;display:none;white-space:pre-line;line-height:1.5}
  .ok{background:#e7f8ee;color:#05683a;display:block} .err{background:#fdecec;color:#a11;display:block}
  .hide{display:none}
</style>
</head>
<body>
<main>
  <h1>會員資料填寫</h1>
  <p class="sub">中華益師益友協會｜已入會會員請填寫。標 <span class="req">*</span> 為必填。</p>
  <div id="pv" class="pv">預覽模式：沒有登入 LINE、不會送出任何資料。</div>
  <div id="banner" class="banner"></div>
  <form id="f" novalidate autocomplete="on">
    <h2>基本資料</h2>
    <label class="l" for="name">姓名<span class="req">*</span></label>
    <input id="name" type="text" maxlength="20" autocomplete="name" placeholder="請填真實姓名">
    <label class="l">性別<span class="req">*</span></label>
    <div class="opts two" id="gender"></div>
    <label class="l">出生（民國年／月／日）<span class="req">*</span></label>
    <div class="row">
      <span>民國</span><input id="by" type="number" inputmode="numeric" min="1" max="200" placeholder="年">
      <span>年</span><input id="bm" type="number" inputmode="numeric" min="1" max="12" placeholder="月">
      <span>月</span><input id="bd" type="number" inputmode="numeric" min="1" max="31" placeholder="日"><span>日</span>
    </div>
    <label class="l" for="birthplace">出生地<span class="req">*</span><span class="hint">例如：臺北市、嘉義縣</span></label>
    <input id="birthplace" type="text" maxlength="30">
    <label class="l" for="idn">身分證字號<span class="req">*</span><span class="hint" id="idHint">1 個英文字母＋9 個數字。僅供會務登記使用。</span></label>
    <input id="idn" type="text" maxlength="10" autocomplete="off" autocapitalize="characters" placeholder="英文字母＋9 位數字">
    <label class="l">學歷<span class="req">*</span></label>
    <select id="education"></select>

    <h2>聯絡方式</h2>
    <label class="l" for="phone">手機號碼<span class="req">*</span></label>
    <input id="phone" type="tel" inputmode="tel" maxlength="14" autocomplete="tel" placeholder="例如 0912345678">
    <label class="l" for="email">電子信箱<span class="req">*</span></label>
    <input id="email" type="email" inputmode="email" maxlength="100" autocomplete="email" placeholder="name@example.com">
    <label class="l" for="lineId">LINE ID<span class="req">*</span><span class="hint">LINE 不開放程式自動帶入。請到 LINE「設定→個人檔案→ID」查看後填寫。</span></label>
    <input id="lineId" type="text" maxlength="40" autocomplete="off" autocapitalize="off" placeholder="你的 LINE ID">
    <label class="l" for="fb">FB 帳號<span class="hint">選填，可貼個人檔案網址或名稱</span></label>
    <input id="fb" type="text" maxlength="200">
    <label class="l" for="address">會務資料寄送地址<span class="req">*</span></label>
    <input id="address" type="text" maxlength="200" autocomplete="street-address" placeholder="含縣市、路名、門牌號碼">

    <h2>會籍</h2>
    <label class="l">會員類別<span class="req">*</span><span class="hint">依協會章程分類</span></label>
    <select id="memberType"></select>
    <label class="l">年度方案／費用<span class="req">*</span></label>
    <div class="opts" id="plan"></div>
    <label class="l">參與會務意願<span class="req">*</span><span class="hint">依章程：參與會務會員具選舉權；不參與者不具選舉權。</span></label>
    <div class="opts" id="intent"></div>
    <label class="l" for="referrer">介紹人<span class="hint">選填</span></label>
    <input id="referrer" type="text" maxlength="30">

    <h2>繳費資料</h2>
    <label class="l">繳費方式<span class="req">*</span></label>
    <div class="opts two" id="payMethod"></div>
    <label class="l" for="payDate" id="payDateL">匯款日期<span class="req">*</span></label>
    <input id="payDate" type="date">
    <div id="last5Box">
      <label class="l" for="last5">匯款帳號後五碼<span class="req">*</span></label>
      <input id="last5" type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="5 個數字，例如 12345">
    </div>

    <h2>經歷與期待</h2>
    <label class="l" for="job">現職<span class="hint">選填</span></label>
    <input id="job" type="text" maxlength="100">
    <label class="l" for="experience">經歷<span class="hint">選填，可填多項或授課主題，一行一項</span></label>
    <textarea id="experience" maxlength="1000"></textarea>
    <label class="l" for="wish">你希望在益師中獲得什麼？<span class="hint">選填</span></label>
    <textarea id="wish" maxlength="500"></textarea>

    <div class="notice" id="privacy"></div>
    <label class="opt" style="margin-top:12px"><input type="checkbox" id="consent"><span>我已閱讀並同意上述個人資料蒐集說明<span class="req">*</span></span></label>

    <button id="b" type="submit" disabled>載入中…</button>
  </form>
  <div id="m" class="msg"></div>
</main>
<script charset="utf-8" src="https://static.line-scdn.net/liff/edge/2/sdk.js"><\/script>
<script>
const DATA = ${data};
const $ = (id) => document.getElementById(id);
const PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
const show = (cls, t) => { const m = $('m'); m.className = 'msg ' + cls; m.textContent = t; m.scrollIntoView({ block: 'nearest' }); };
let hasId = false;

function radios(boxId, name, list) {
  $(boxId).innerHTML = '';
  list.forEach((v) => {
    const l = document.createElement('label'); l.className = 'opt';
    const i = document.createElement('input'); i.type = 'radio'; i.name = name; i.value = v;
    const s = document.createElement('span'); s.textContent = v;
    l.append(i, s); $(boxId).append(l);
  });
}
function fillSelect(id, list, ph) {
  const s = $(id); s.innerHTML = ''; s.add(new Option(ph, ''));
  list.forEach((v) => s.add(new Option(v, v)));
}
const radioVal = (name) => { const e = document.querySelector('input[name=' + name + ']:checked'); return e ? e.value : ''; };
const setRadio = (name, v) => document.querySelectorAll('input[name=' + name + ']').forEach((r) => { r.checked = r.value === v; });

function syncPay() {
  const cash = radioVal('payMethod') === '現金';
  $('payDateL').firstChild.textContent = cash ? '付現日期' : '匯款日期';
  $('last5Box').classList.toggle('hide', cash);
}

function build() {
  const O = DATA.opts;
  radios('gender', 'gender', O.GENDERS);
  radios('plan', 'plan', O.PLANS);
  radios('intent', 'intent', O.INTENTS);
  radios('payMethod', 'payMethod', O.PAY_METHODS);
  fillSelect('education', O.EDUCATIONS, '請選擇');
  fillSelect('memberType', O.MEMBER_TYPES, '請選擇');
  $('privacy').innerHTML = '';
  DATA.privacy.forEach((t, i) => { const p = document.createElement('p'); p.style.margin = i ? '8px 0 0' : '0'; p.textContent = t; $('privacy').append(p); });
  $('payDate').max = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  document.querySelectorAll('input[name=payMethod]').forEach((r) => r.addEventListener('change', syncPay));
  syncPay();
}

function prefill(d) {
  const set = (id, v) => { if (v != null) $(id).value = v; };
  set('name', d.name); setRadio('gender', d.gender); set('phone', d.phone); set('email', d.email); set('lineId', d.lineId);
  set('fb', d.fbAccount); set('memberType', d.memberType); setRadio('plan', d.plan);
  set('by', d.birth.y); set('bm', d.birth.m); set('bd', d.birth.d); set('birthplace', d.birthplace);
  set('education', d.education); set('experience', d.experience); set('job', d.job); set('address', d.address);
  setRadio('intent', d.intent); set('referrer', d.referrer); set('wish', d.wish);
  setRadio('payMethod', d.payment.method); set('payDate', d.payment.date); set('last5', d.payment.last5);
  syncPay();
}

function collect() {
  return {
    name: $('name').value.trim(), gender: radioVal('gender'), phone: $('phone').value.trim(), email: $('email').value.trim(),
    lineId: $('lineId').value.trim(), fbAccount: $('fb').value.trim(), memberType: $('memberType').value, plan: radioVal('plan'),
    birth: { y: $('by').value.trim(), m: $('bm').value.trim(), d: $('bd').value.trim() }, birthplace: $('birthplace').value.trim(),
    idNumber: $('idn').value.trim().toUpperCase(), education: $('education').value, experience: $('experience').value.trim(),
    job: $('job').value.trim(), address: $('address').value.trim(), intent: radioVal('intent'), referrer: $('referrer').value.trim(),
    payment: { method: radioVal('payMethod'), date: $('payDate').value, last5: $('last5').value.trim() },
    wish: $('wish').value.trim(), consent: $('consent').checked,
  };
}

// 送出前的基本檢查（伺服器會再檢查一次）
function check(p) {
  if (!p.name) return '請填寫姓名';
  if (!p.gender) return '請選擇性別';
  if (!p.birth.y || !p.birth.m || !p.birth.d) return '請填寫出生民國年／月／日';
  if (!p.birthplace) return '請填寫出生地';
  if (!p.idNumber && !hasId) return '請填寫身分證字號';
  if (p.idNumber && !/^[A-Z][1289]\\d{8}$/.test(p.idNumber)) return '身分證字號格式不正確（1 個英文字母＋9 個數字）';
  if (!p.education) return '請選擇學歷';
  if (!/^09\\d{8}$/.test(p.phone.replace(/[\\s-]/g, ''))) return '手機號碼請填 10 碼，例如 0912345678';
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(p.email)) return '電子信箱格式不正確';
  if (!p.lineId) return '請填寫 LINE ID';
  if (!p.address) return '請填寫會務資料寄送地址';
  if (!p.memberType) return '請選擇會員類別';
  if (!p.plan) return '請選擇年度方案／費用';
  if (!p.intent) return '請選擇參與會務意願';
  if (!p.payment.method) return '請選擇繳費方式';
  if (!p.payment.date) return p.payment.method === '現金' ? '請填寫付現日期' : '請填寫匯款日期';
  if (p.payment.method === '匯款' && !/^\\d{5}$/.test(p.payment.last5)) return '匯款帳號後五碼請填 5 個數字';
  if (!p.consent) return '請勾選同意個人資料蒐集說明';
  return '';
}

async function main() {
  build();
  if (PREVIEW) {
    $('pv').style.display = 'block';
    if (new URLSearchParams(location.search).get('demo') === 'update') {
      $('banner').style.display = 'block';
      $('banner').textContent = '你在 2026/12/05 14:30 已填寫過。下面是上次的內容，修改後送出會更新原資料（不會多一筆）。身分證字號不需要修改就留空。';
      $('idHint').textContent = '已填寫過。不需要修改請留空。';
    }
    $('b').disabled = false; $('b').textContent = '送出';
    return;
  }
  if (!DATA.liffId) { show('err', '會員資料頁尚未設定 LIFF ID'); return; }
  await liff.init({ liffId: DATA.liffId });
  if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
  try {
    const res = await fetch('/api/member/get', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: liff.getIDToken() }) });
    const r = await res.json();
    if (res.ok && r.exists) {
      hasId = !!r.hasId; prefill(r.data);
      $('banner').style.display = 'block';
      $('banner').textContent = '你在 ' + String(r.updatedAt || '').replace('T', ' ').slice(0, 16).replaceAll('-', '/') + ' 已填寫過。下面是上次的內容，修改後送出會更新原資料（不會多一筆）。身分證字號不需要修改就留空。';
      if (hasId) $('idHint').textContent = '已填寫過。不需要修改請留空。';
    }
  } catch (e) { /* 讀不到舊資料不影響填寫新資料 */ }
  $('b').disabled = false; $('b').textContent = '送出';
}

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = collect();
  const bad = check(p);
  if (bad) { show('err', bad); return; }
  if (PREVIEW) { show('ok', '預覽模式：檢查通過，但沒有送出。'); return; }
  const b = $('b'); b.disabled = true; b.textContent = '送出中…';
  try {
    p.idToken = liff.getIDToken();
    const res = await fetch('/api/member', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || '送出失敗');
    show('ok', (r.status === 'updated' ? '✅ 已更新你的會員資料！' : '✅ 已收到你的會員資料！') + '\\n' + r.name + '，謝謝你。');
    b.textContent = '已完成';
    $('idn').value = '';
  } catch (err) {
    show('err', err.message); b.disabled = false; b.textContent = '再試一次';
  }
});
main().catch((err) => show('err', '開啟失敗：' + err.message));
<\/script>
</body>
</html>`;
}
