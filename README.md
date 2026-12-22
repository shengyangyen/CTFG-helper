# CTFG-helper（中華益師益友協會 LINE Bot）

Cloudflare Worker：簽到／會員／關鍵字回覆＋群組抬槓客服（試辦）。

線上正式版歷史錨點：Worker `trainergroup-line-bot` **version #16**（2026-12-05）。

## 本輪功能（staging 先測）

- `@機器人 上班` → 該群 **聊天模式 15 分鐘**（多人免 @）；`@機器人 下班` 手動結束；逾時用該人格退場台詞
- 群組 AI：時段 `windows[]`、一鍵 `killSwitch`、`allowGroupIds`、月用量 300 TWD、「請先付薪水」
- 進群／`memberJoined` 隱私告知；未知問題進 KV（TTL 7 天）；Admin 可看／刪
- 主動開聊：Admin「主動開聊」手動 push＋開 15 分鐘聊天模式（可續聊）；定時 Cron N2 仍預設關（`proactiveBanterEnabled` 固定 false）

## 開發

```bash
npm install
cp .env.example .dev.vars   # 填 secrets，勿 commit
npm run dev
npm run test:unit
```

## Staging 部署

```bash
# 建立獨立 KV 後把 id 填進 wrangler.toml env.staging
npx wrangler kv namespace create trainergroup-line-bot-staging-sessions
npm run deploy:staging

# secrets（逐個）
npx wrangler secret put LINE_CHANNEL_SECRET --env staging
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN --env staging
npx wrangler secret put SHEET_WEBAPP_URL --env staging
npx wrangler secret put SHEET_SHARED_SECRET --env staging
npx wrangler secret put ADMIN_PASSWORD --env staging
npx wrangler secret put OPENAI_API_KEY --env staging
```

Staging URL 預期：`https://trainergroup-line-bot-staging.trainergroup.workers.dev`

## Admin 開關

`/admin` 登入後管理目錄：

- `/admin/announce` 發公告：寫文字、上傳既有圖卡、預覽、先推測試群、確認後推正式群、台北時間排程
- `/admin/banter` 群組聊天：暫停開關、用名稱勾選測試群／正式群、聊天時段
- `/admin/faq` 常見問答表單
- 本月用量／未知問題列表（7 天）

12/27、12/30 既有圖卡與 ops 推播路徑維持不變：`/assets/1227-*`、`/assets/1230-*`、`/ops/1227-card-push`、`/ops/1230-card-push`。

## 系統入口（兩個獨立區塊）

- `/`：入口頁，分開呈現「LINE Bot 管理」與「協會帳務系統」
- LINE：`/admin`（管理密碼；不混入帳務連結）
- 帳務：`/accounting`（帳密＋角色；與 LINE cookie／密碼分開）
- **開第一位帳務 Admin**：無帳號時開 `/accounting` → bootstrap；密鑰＝`ACCOUNTING_BOOTSTRAP_SECRET` 或 `ADMIN_PASSWORD`
- 資料：`SESSIONS_KV` 鍵前綴 `acct:*`；憑證存 KV（小於約 4.5MB）
- 含 2027 預算種子、審核流、會費對帳／銀行明細骨架、補正／補登標記（匯入解析二期）

## Rollback 到 #16

1. Admin 勾一鍵關閉（立刻停 AI）
2. Cloudflare Dashboard → Workers → `trainergroup-line-bot` → Deployments → 部署 version **#16**（`8cf77c5f-febc-45c8-a135-cf921f98fa0a`）
3. 可選：輪替 `OPENAI_API_KEY`；刪 KV `banter:*`

**不要**在未核准時對 production 跑 `deploy:production`。

## 還原來源

原始碼自 CF Worker content/v2（#16 bundle）依 `// src/*` 切回多檔，再補抬槓模組。
