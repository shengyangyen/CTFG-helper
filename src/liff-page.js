export function renderLiffPage(env, allSessions) {
  const liffId = /^[\w-]{5,64}$/.test(env.LIFF_ID || "") ? env.LIFF_ID : "";
  const sessions = allSessions.map(({ id, name, date, speaker }) => ({ id, name, date, speaker }));
  const data = JSON.stringify({ liffId, sessions }).replace(/</g, "\<");
  return `<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>課程簽到｜中華益師益友協會</title>
<style>
  body{font-family:-apple-system,"Noto Sans TC","PingFang TC",sans-serif;margin:0;background:#f6f7f5;color:#222}
  main{max-width:420px;margin:0 auto;padding:24px 20px}
  h1{font-size:22px;margin:0 0 4px} .sub{color:#666;margin:0 0 20px;font-size:14px}
  label{display:block;font-weight:600;margin:16px 0 6px}
  select,input{width:100%;box-sizing:border-box;font-size:17px;padding:12px;border:1px solid #ccc;border-radius:10px;background:#fff}
  button{width:100%;margin-top:24px;font-size:18px;padding:14px;border:0;border-radius:12px;background:#06c755;color:#fff;font-weight:700}
  button:disabled{background:#9ad9b2}
  .msg{margin-top:16px;padding:14px;border-radius:10px;display:none;white-space:pre-line}
  .ok{background:#e7f8ee;color:#05683a;display:block} .err{background:#fdecec;color:#a11;display:block}
  .hint{font-size:13px;color:#888;font-weight:400}
  .roles{display:flex;gap:10px} .roles label{flex:1;margin:0;font-weight:600;border:1px solid #ccc;border-radius:10px;padding:12px;background:#fff;text-align:center}
  .roles input{width:auto;margin-right:6px} .roles label:has(input:checked){border-color:#06c755;background:#e7f8ee}
</style>
</head>
<body>
<main>
  <h1>課程簽到</h1>
  <p class="sub">中華益師益友協會</p>
  <p class="hint" id="build" style="margin:0 0 12px"></p>
  <form id="f">
    <label for="s">場次</label>
    <select id="s" required></select>
    <label for="n">姓名</label>
    <input id="n" maxlength="20" autocomplete="name" required placeholder="請填真實姓名">
    <label>身分</label>
    <div class="roles">
      <label><input type="radio" name="role" value="會員" required>會員</label>
      <label><input type="radio" name="role" value="單場" required>單場報名</label>
    </div>
    <label for="p">手機末三碼 <span class="hint">（選填，同名時辨識用）</span></label>
    <input id="p" inputmode="numeric" pattern="\\d{3}" maxlength="3" placeholder="例如 123">
    <button id="b" type="submit" disabled>載入中…</button>
  </form>
  <div id="m" class="msg"></div>
</main>
<script charset="utf-8" src="https://static.line-scdn.net/liff/edge/2/sdk.js"><\/script>
<script>
const DATA = ${data};
const $ = (id) => document.getElementById(id);
const show = (cls, t) => { const m = $('m'); m.className = 'msg ' + cls; m.textContent = t; };
function fillSessions(selected) {
  const sel = $('s');
  sel.innerHTML = '';
  sel.add(new Option('請選擇場次', ''));
  DATA.sessions.forEach(s => sel.add(new Option(s.date.replaceAll('-', '/') + ' ' + s.name + (s.speaker ? '（' + s.speaker + '）' : ''), s.id)));
  if (selected && DATA.sessions.some(s => s.id === selected)) { sel.value = selected; sel.disabled = true; }
}
async function main() {
  fillSessions(new URLSearchParams(location.search).get('s'));
  $('n').value = localStorage.getItem('checkin_name') || '';
  $('p').value = localStorage.getItem('checkin_phone3') || '';
  // 第一次要選身分；之後記住並預先勾好，仍可改
  const savedRole = localStorage.getItem('checkin_role');
  document.querySelectorAll('input[name=role]').forEach(r => { r.checked = r.value === savedRole; });
  // 顯示實際 host，方便確認不是打到 staging／舊站
  const buildEl = $('build');
  if (buildEl) buildEl.textContent = '連線：' + location.host;
  if (!DATA.liffId) { show('err', '簽到頁尚未設定 LIFF ID（測試版）'); return; }
  await liff.init({ liffId: DATA.liffId });
  // 從 liff.line.me/<ID>?s=... 進來時，參數要等 init 完成後才會出現在網址上
  fillSessions(new URLSearchParams(location.search).get('s'));
  if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
  $('b').disabled = false; $('b').textContent = '簽到';
}
$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = $('b'); b.disabled = true; b.textContent = '送出中…';
  show('', '');
  const roleEl = document.querySelector('input[name=role]:checked');
  let idToken = '';
  try { idToken = liff.getIDToken() || ''; } catch (_) {}
  if (!idToken) {
    show('err', '缺少登入資訊，請關閉後從 LINE 重新開啟簽到頁');
    b.disabled = false; b.textContent = '再試一次';
    return;
  }
  const payload = { sessionId: $('s').value, name: $('n').value.trim(), role: roleEl ? roleEl.value : '', phone3: $('p').value.trim(), idToken };
  try {
    const res = await fetch('/api/checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), cache: 'no-store' });
    const raw = await res.text();
    let r = null;
    try { r = raw ? JSON.parse(raw) : null; } catch (_) {}
    if (!res.ok) {
      const detail = (r && r.error) || raw.replace(/\\s+/g, ' ').slice(0, 160) || ('HTTP ' + res.status);
      const build = (r && r.build) ? (' [' + r.build + ']') : '';
      throw new Error(detail + build);
    }
    if (!r || !r.status) throw new Error('簽到回應格式錯誤');
    localStorage.setItem('checkin_name', payload.name);
    localStorage.setItem('checkin_phone3', payload.phone3);
    localStorage.setItem('checkin_role', payload.role);
    if (r.status === 'duplicate') show('ok', r.name + '，你已經簽到過「' + r.sessionName + '」了。\\n目前累積 ' + r.points + ' 點。');
    else show('ok', '✅ 簽到成功！\\n' + r.name + (r.role ? '（' + (r.role === '單場' ? '單場報名' : r.role) + '）' : '') + '｜' + r.sessionName + '\\n目前累積 ' + r.points + ' 點。');
    b.textContent = '已完成';
  } catch (err) {
    show('err', err.message || '簽到失敗'); b.disabled = false; b.textContent = '再試一次';
  }
});
main().catch(err => show('err', '開啟失敗：' + err.message));
<\/script>
</body>
</html>`;
}
