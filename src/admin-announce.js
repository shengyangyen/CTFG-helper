/**
 * /admin/announce 畫面（營運者用，繁中、少術語）。
 */

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function numOrDash(v) {
  return Number.isInteger(v) ? String(v) : "讀不到";
}

function quotaCardHtml(quota) {
  const q = quota || {};
  const remainingLabel = q.unlimited ? "不限" : numOrDash(q.remaining);
  const test = q.test || {};
  const formal = q.formal || {};
  const blocks = [...new Set([test.blockReason, formal.blockReason].filter(Boolean))];
  const blockHtml = blocks.length
    ? blocks.map((t) => `<p class="quota-block">${esc(t)}</p>`).join("")
    : `<p class="sub">額度和人數都讀到了，而且這次扣額沒有超過剩餘額度。</p>`;
  return `<div class="card" id="quota-card" style="margin-top:16px">
<h2 style="margin-top:0">發送前先看額度</h2>
<p class="sub">${esc(q.algorithm || "發送前會先核對本月剩餘額度和目標群人數。")}</p>
<div class="quota-grid">
<div class="quota-stat"><span>本月 LINE 剩餘額度</span><b>${esc(remainingLabel)}</b></div>
<div class="quota-stat"><span>測試群人數</span><b>${esc(numOrDash(test.memberCount))}</b></div>
<div class="quota-stat"><span>正式群人數</span><b>${esc(numOrDash(formal.memberCount))}</b></div>
<div class="quota-stat"><span>這次測試群預估扣額</span><b>${esc(numOrDash(test.estimatedCost))}</b></div>
<div class="quota-stat"><span>這次正式群預估扣額</span><b>${esc(numOrDash(formal.estimatedCost))}</b></div>
</div>
${blockHtml}
<button type="button" class="gray" id="quota-refresh" style="width:100%">重新整理額度與人數</button>
</div>`;
}

export function announcePageBody(state) {
  const draft = state?.draft || {};
  const jobs = Array.isArray(state?.jobs) ? state.jobs : [];
  const quota = state?.quota || {};
  const testCanSend = quota.test?.canSend === true;
  const formalCanSend = quota.formal?.canSend === true;
  const jobRows = jobs.map((j) => {
    const cancel = j.status === "scheduled"
      ? `<button class="red" type="button" data-cancel="${esc(j.id)}">取消</button>`
      : "";
    return `<li><div class="meta"><b>${esc(j.sendAtTaipei)}｜${esc(j.groupName)}｜${esc(j.statusLabel)}</b>
<small>${j.hasImage ? "有圖卡＋" : ""}${esc(j.textPreview || "（無文字）")}${j.lastError ? `｜${esc(j.lastError)}` : ""}</small></div>${cancel}</li>`;
  }).join("") || "<li>目前沒有排程</li>";

  const imageBlock = draft.hasImage
    ? `<div class="preview-box"><img src="${esc(draft.previewPath || draft.previewImageUrl || draft.imageUrl)}" alt="圖卡預覽"><p class="sub">已上傳圖卡。發出時會先送圖，再送文字。</p>
<button type="button" class="gray" id="img-clear">拿掉這張圖</button></div>`
    : `<p class="sub">還沒上傳圖卡。可以只發文字，或先做好圖再上傳。系統不會幫你畫圖。</p>`;

  return `
<div class="card">
<p class="sub" style="margin:0 0 12px">依序做：寫文字 → 上傳圖卡（可省略）→ 預覽 → 先推測試群 → 確認後再推正式群。時間一律用台北時間。</p>
<ol class="steps">
<li>寫公告文字</li>
<li>上傳已做好的圖卡</li>
<li>預覽畫面</li>
<li>看本月剩餘額度、群組人數、這次預估扣額</li>
<li>先推到測試群</li>
<li>確認後再推正式群，或排時間自動送出</li>
</ol>
</div>

${quotaCardHtml(quota)}

<div class="card" style="margin-top:16px">
<label for="announce-text">公告文字</label>
<textarea id="announce-text" class="plain" rows="10" maxlength="5000" placeholder="把要貼到群組的文字貼在這裡">${esc(draft.text || "")}</textarea>
<button type="button" class="full" id="text-save">儲存文字</button>
<div id="text-msg"></div>
</div>

<div class="card" style="margin-top:16px">
<label for="announce-file">上傳圖卡 <span class="hint">JPG 或 PNG。系統不會產生圖片。</span></label>
<input id="announce-file" type="file" accept="image/png,image/jpeg">
<button type="button" class="full" id="img-upload">上傳這張圖</button>
<div id="img-msg"></div>
${imageBlock}
</div>

<div class="card" style="margin-top:16px" id="preview-card">
<h2 style="margin-top:0">預覽</h2>
<p class="sub">這裡只是畫面預覽，不會發到任何群組。</p>
<button type="button" class="gray" id="preview-btn" style="width:100%">產生預覽</button>
<div id="preview-view" class="preview-box" hidden></div>
<div id="preview-msg"></div>
</div>

<div class="card" style="margin-top:16px">
<h2 style="margin-top:0">先推測試群</h2>
<p class="sub">測試群名稱固定，不必填代碼。建議每次正式發送前都先走這一步。</p>
<p class="sub">${draft.testedCurrent ? `這則內容已在 ${esc(draft.testSentTaipei)} 推過測試群。` : "這則內容還沒推過測試群。"}</p>
<button type="button" class="full" id="push-test"${testCanSend ? "" : " disabled"}>推到測試群</button>
<div id="test-msg">${testCanSend ? "" : `<div class="msg err">${esc(quota.test?.blockReason || "現在還不能推測試群。")}</div>`}</div>
</div>

<div class="card" style="margin-top:16px">
<h2 style="margin-top:0">再推正式群</h2>
<p class="sub">正式群發出後，協會群裡的人都會看到。必須先成功推過同一則測試，並勾選確認。</p>
<label><input type="checkbox" id="confirm-formal"> 我確認要發到正式群</label>
<button type="button" class="full" id="push-formal"${formalCanSend ? "" : " disabled"}>推到正式群</button>
<div id="formal-msg">${formalCanSend ? "" : `<div class="msg err">${esc(quota.formal?.blockReason || "現在還不能推正式群。")}</div>`}</div>
</div>

<div class="card" style="margin-top:16px">
<h2 style="margin-top:0">排程送出</h2>
<p class="sub">選台北時間。到點後系統會自動送出。正式群一樣要先測過、並勾選確認。</p>
<label>要發到哪個群</label>
<div class="choice-row">
<label class="choice"><input type="radio" name="sched-group" value="test" checked> 測試群</label>
<label class="choice"><input type="radio" name="sched-group" value="formal"> 正式群</label>
</div>
<label for="sched-at">送出時間（台北）</label>
<input id="sched-at" type="datetime-local">
<label id="sched-confirm-wrap" hidden><input type="checkbox" id="sched-confirm"> 我確認這筆排程要發到正式群</label>
<button type="button" class="full" id="sched-save">加入排程</button>
<div id="sched-msg">${(!testCanSend && !formalCanSend) ? `<div class="msg err">${esc(quota.test?.blockReason || quota.formal?.blockReason || "現在還不能排程。")}</div>` : ""}</div>
<h2>目前排程</h2>
<ul class="list" id="job-list">${jobRows}</ul>
</div>

<script>
const show = (id, ok, text) => {
  const box = document.getElementById(id);
  box.className = 'msg ' + (ok ? 'ok' : 'err');
  box.textContent = text;
};
const postJson = async (url, body) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(r.error || '操作失敗，請稍後再試');
  return r;
};
const blobToJpegPreview = (file) => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    URL.revokeObjectURL(url);
    const maxSide = 1024;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    const scale = Math.min(1, maxSide / Math.max(w, h, 1));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const tryQ = (q) => {
      canvas.toBlob((blob) => {
        if (!blob) { reject(new Error('無法產生預覽圖')); return; }
        if (blob.size <= 900000 || q <= 0.5) resolve(blob);
        else tryQ(Math.max(0.5, q - 0.15));
      }, 'image/jpeg', q);
    };
    tryQ(0.82);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('這張圖讀不到，請換一張 JPG 或 PNG')); };
  img.src = url;
});

document.getElementById('text-save').onclick = async () => {
  try {
    await postJson('/admin/api/announce/draft', { text: document.getElementById('announce-text').value });
    show('text-msg', true, '文字已儲存。若內容有改，正式群要重新先測一次。');
  } catch (err) { show('text-msg', false, err.message); }
};

document.getElementById('img-upload').onclick = async () => {
  const file = document.getElementById('announce-file').files[0];
  if (!file) { show('img-msg', false, '請先選擇一張圖'); return; }
  if (file.size > 10 * 1000 * 1000) { show('img-msg', false, '圖卡太大了（超過 10 MB），請先縮小再上傳'); return; }
  try {
    const preview = await blobToJpegPreview(file);
    const fd = new FormData();
    fd.append('image', file, file.name || 'card.png');
    fd.append('preview', preview, 'preview.jpg');
    const res = await fetch('/admin/api/announce/upload', { method: 'POST', body: fd });
    const r = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(r.error || '上傳失敗');
    location.reload();
  } catch (err) { show('img-msg', false, err.message); }
};

const clearBtn = document.getElementById('img-clear');
if (clearBtn) clearBtn.onclick = async () => {
  if (!confirm('確定拿掉這張圖？文字會留著。')) return;
  try {
    await postJson('/admin/api/announce/clear-image', {});
    location.reload();
  } catch (err) { show('img-msg', false, err.message); }
};

document.getElementById('preview-btn').onclick = async () => {
  try {
    await postJson('/admin/api/announce/draft', { text: document.getElementById('announce-text').value });
    const r = await postJson('/admin/api/announce/preview', {});
    const view = document.getElementById('preview-view');
    view.hidden = false;
    view.innerHTML = ((r.previewPath || r.previewImageUrl) ? '<img src="' + (r.previewPath || r.previewImageUrl) + '" alt="預覽圖卡">' : '')
      + '<pre class="preview-text"></pre>';
    view.querySelector('.preview-text').textContent = r.text || '（沒有文字，只會送圖）';
    show('preview-msg', true, '這是預覽，還沒發到任何群組。');
  } catch (err) { show('preview-msg', false, err.message); }
};

document.getElementById('quota-refresh').onclick = () => location.reload();

document.getElementById('push-test').onclick = async () => {
  if (document.getElementById('push-test').disabled) {
    show('test-msg', false, ${JSON.stringify("現在還不能推測試群。")});
    return;
  }
  if (!confirm('確定要把目前內容推到「測試群」？')) return;
  try {
    await postJson('/admin/api/announce/draft', { text: document.getElementById('announce-text').value });
    const r = await postJson('/admin/api/announce/push-test', {});
    show('test-msg', true, '已推到測試群。請到測試群看過，沒問題再推正式群。');
    if (r.draft?.testedCurrent) location.reload();
  } catch (err) { show('test-msg', false, err.message); }
};

document.getElementById('push-formal').onclick = async () => {
  if (document.getElementById('push-formal').disabled) {
    show('formal-msg', false, ${JSON.stringify("現在還不能推正式群。")});
    return;
  }
  const confirmFormal = document.getElementById('confirm-formal').checked;
  if (!confirmFormal) { show('formal-msg', false, '要推正式群，請先勾選「我確認要發到正式群」'); return; }
  if (!confirm('最後確認：現在要發到「正式群」？發出後無法收回。')) return;
  try {
    await postJson('/admin/api/announce/draft', { text: document.getElementById('announce-text').value });
    await postJson('/admin/api/announce/push-formal', { confirmFormal: true });
    show('formal-msg', true, '已推到正式群。');
  } catch (err) { show('formal-msg', false, err.message); }
};

const quotaGate = ${JSON.stringify({
    testCanSend,
    formalCanSend,
    testReason: quota.test?.blockReason || "現在還不能排到測試群。",
    formalReason: quota.formal?.blockReason || "現在還不能排到正式群。",
  })};

const syncSchedConfirm = () => {
  const formal = document.querySelector('input[name="sched-group"]:checked')?.value === 'formal';
  document.getElementById('sched-confirm-wrap').hidden = !formal;
  const canSend = formal ? quotaGate.formalCanSend : quotaGate.testCanSend;
  document.getElementById('sched-save').disabled = !canSend;
  const box = document.getElementById('sched-msg');
  if (!canSend) {
    box.className = 'msg err';
    box.textContent = formal ? quotaGate.formalReason : quotaGate.testReason;
  } else if (box.dataset.quota === '1' || box.className.includes('err')) {
    box.className = '';
    box.textContent = '';
  }
  box.dataset.quota = canSend ? '0' : '1';
};
document.querySelectorAll('input[name="sched-group"]').forEach((el) => el.addEventListener('change', syncSchedConfirm));
syncSchedConfirm();

document.getElementById('sched-save').onclick = async () => {
  const groupKey = document.querySelector('input[name="sched-group"]:checked')?.value || 'test';
  const sendAtTaipei = document.getElementById('sched-at').value;
  const confirmFormal = document.getElementById('sched-confirm').checked;
  const canSend = groupKey === 'formal' ? quotaGate.formalCanSend : quotaGate.testCanSend;
  if (!canSend) {
    show('sched-msg', false, groupKey === 'formal' ? quotaGate.formalReason : quotaGate.testReason);
    return;
  }
  try {
    await postJson('/admin/api/announce/draft', { text: document.getElementById('announce-text').value });
    await postJson('/admin/api/announce/schedule', { groupKey, sendAtTaipei, confirmFormal });
    location.reload();
  } catch (err) { show('sched-msg', false, err.message); }
};

document.querySelectorAll('[data-cancel]').forEach((btn) => btn.addEventListener('click', async () => {
  if (!confirm('確定取消這筆排程？取消後到點不會送出。')) return;
  try {
    await postJson('/admin/api/announce/cancel', { id: btn.dataset.cancel });
    location.reload();
  } catch (err) { alert(err.message); }
}));
<\/script>`;
}
