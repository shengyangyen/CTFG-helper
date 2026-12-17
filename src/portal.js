/**
 * 公開入口頁：LINE Bot 管理區 與 協會帳務 兩個獨立區塊。
 * 不混在同一管理面；各自連到 /admin 與 /accounting。
 */

const FONT = `"Microsoft JhengHei","微軟正黑體","Noto Sans TC","PingFang TC",sans-serif`;

export function renderPortalPage() {
  return `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>中華益師益友協會｜系統入口</title>
<style>
:root{--ink:#1a221a;--muted:#5e6a5e;--line:#d5dcd4}
*{box-sizing:border-box}
body{margin:0;font-family:${FONT};color:var(--ink);min-height:100vh;
background:linear-gradient(165deg,#e8efe6 0%,#f5f7f4 45%,#eef2f8 100%)}
main{max-width:720px;margin:0 auto;padding:48px 20px 64px}
h1{font-size:28px;margin:0 0 8px;letter-spacing:.02em}
.lead{color:var(--muted);margin:0 0 32px;font-size:15px;line-height:1.55}
.blocks{display:grid;gap:20px}
@media(min-width:640px){.blocks{grid-template-columns:1fr 1fr;align-items:stretch}}
.block{display:flex;flex-direction:column;border-radius:16px;padding:22px 20px;border:1px solid var(--line);background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.04);min-height:220px}
.block.line{border-top:4px solid #06c755}
.block.acct{border-top:4px solid #1f6b4a}
.block h2{font-size:20px;margin:0 0 8px}
.block p{flex:1;margin:0 0 18px;color:var(--muted);font-size:14px;line-height:1.55}
.block a{display:inline-block;align-self:flex-start;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:12px;color:#fff}
.block.line a{background:#06c755}
.block.acct a{background:#1f6b4a}
.note{margin-top:28px;font-size:13px;color:var(--muted)}
.note code{font-size:12px;background:#eef1ee;padding:2px 6px;border-radius:6px}
</style></head><body><main>
<h1>中華益師益友協會</h1>
<p class="lead">兩個獨立系統，請選要進入的區塊。帳號與權限互不共用。</p>
<div class="blocks">
<section class="block line" aria-labelledby="line-title">
<h2 id="line-title">LINE Bot 管理</h2>
<p>簽到／活動、群組抬槓、FAQ、圖文選單等 LINE 相關管理。使用管理密碼登入。</p>
<a href="/admin">進入 LINE 管理區</a>
</section>
<section class="block acct" aria-labelledby="acct-title">
<h2 id="acct-title">協會帳務系統</h2>
<p>收支登錄、審核、會費／銀行對帳、預算儀表。使用帳務帳密登入（與 LINE 管理分開）。</p>
<a href="/accounting">進入帳務系統</a>
</section>
</div>
<p class="note">直連路徑：LINE <code>/admin</code>｜帳務 <code>/accounting</code>｜健康檢查 <code>/health</code>。LINE webhook 不受此頁影響。</p>
</main></body></html>`;
}
