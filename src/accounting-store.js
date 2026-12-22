/**
 * 協會帳務對帳 — KV 資料層（acct:*）
 * 歷史爛帳：開帳餘額／待查差額／銀行・活動通匯入配對預留。
 */

export const ACCT_PREFIX = "acct:";
export const KEYS = {
  users: "acct:users",
  accounts: "acct:accounts",
  txns: "acct:txns",
  books: "acct:recon-books",
  dues: "acct:member-dues",
  imports: "acct:import-batches",
  lines: "acct:import-lines",
  meta: "acct:meta",
};

export const ROLES = Object.freeze({
  admin: "admin",
  chair: "chair",
  finance: "finance",
  handler: "handler",
});

export const ROLE_LABELS = Object.freeze({
  admin: "Admin",
  chair: "理事長",
  finance: "財務",
  handler: "經手人",
});

export const TXN_STATUS = Object.freeze({
  pending: "pending",
  appropriated: "appropriated",
  paid: "paid",
  rejected: "rejected",
});

export const TXN_STATUS_LABELS = Object.freeze({
  pending: "待審",
  appropriated: "已撥款",
  paid: "已付款",
  rejected: "不通過",
});

/** 僅已撥款／已付款進總額 */
export function countsTowardTotal(status) {
  return status === TXN_STATUS.appropriated || status === TXN_STATUS.paid;
}

export const CHANNELS = Object.freeze({
  cash: "cash",
  transfer: "transfer",
  accupass: "accupass",
});

export const CHANNEL_LABELS = Object.freeze({
  cash: "現金",
  transfer: "轉帳",
  accupass: "活動通",
});

export const PARTY_TYPES = Object.freeze({
  member: "member",
  non_member: "non_member",
  org: "org",
  other: "other",
});

export const DUES_STATUS = Object.freeze({
  open: "open",
  matched: "matched",
  investigate: "investigate",
});

export const DUES_STATUS_LABELS = Object.freeze({
  open: "未結",
  matched: "已對上",
  investigate: "待查差額",
});

export const IMPORT_SOURCES = Object.freeze({
  bank: "bank",
  accupass: "accupass",
});

export const LINE_STATUS = Object.freeze({
  unmatched: "unmatched",
  matched: "matched",
  ignored: "ignored",
  investigate: "investigate",
});

/** 新系統啟用日：此前舊帳只讀、不改總額 */
export const SYSTEM_CUTOFF = "2027-01-01";
export const DEFAULT_BUDGET_YEAR = 2027;

const enc = new TextEncoder();

function id(prefix = "id") {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return `${prefix}_${[...b].map((x) => x.toString(36).padStart(2, "0")).join("").slice(0, 12)}`;
}

export function newId(prefix) {
  return id(prefix);
}

async function getJson(env, key, fallback) {
  if (!env?.SESSIONS_KV) return fallback;
  try {
    const raw = await env.SESSIONS_KV.get(key, { type: "json" });
    return raw ?? fallback;
  } catch (e) {
    console.error("acct getJson", key, e.message);
    return fallback;
  }
}

async function putJson(env, key, value) {
  if (!env?.SESSIONS_KV) throw new Error("SESSIONS_KV 未綁定");
  await env.SESSIONS_KV.put(key, JSON.stringify(value));
  return value;
}

export async function loadMeta(env) {
  return getJson(env, KEYS.meta, { seededYear: null, bootstrapDone: false });
}

export async function saveMeta(env, meta) {
  return putJson(env, KEYS.meta, { ...meta, updatedAt: new Date().toISOString() });
}

/* ---------- users ---------- */

export async function loadUsers(env) {
  const data = await getJson(env, KEYS.users, { users: [] });
  return Array.isArray(data.users) ? data.users : [];
}

export async function saveUsers(env, users) {
  return putJson(env, KEYS.users, { users, updatedAt: new Date().toISOString() });
}

export function findUser(users, username) {
  const u = String(username || "").trim().toLowerCase();
  return users.find((x) => String(x.username || "").toLowerCase() === u) || null;
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName || u.username,
    roles: Array.isArray(u.roles) ? u.roles : [],
    active: u.active !== false,
  };
}

export function hasRole(user, role) {
  return Boolean(user && Array.isArray(user.roles) && user.roles.includes(role));
}

export function canAdmin(user) {
  return hasRole(user, ROLES.admin);
}

export function canFinance(user) {
  return hasRole(user, ROLES.finance) || canAdmin(user);
}

export function canHandler(user) {
  return hasRole(user, ROLES.handler) || canFinance(user) || canAdmin(user);
}

export function canViewReports(user) {
  return (
    hasRole(user, ROLES.chair) ||
    hasRole(user, ROLES.finance) ||
    canAdmin(user) ||
    hasRole(user, ROLES.handler)
  );
}

/** 允許短密碼；僅禁止空字串（無長度下限）。開帳／改密／bootstrap 共用。 */
export function assertPassword(password) {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("密碼不可為空");
  }
}

/** Cloudflare Workers WebCrypto：PBKDF2 iterations 上限 100000。 */
export const PBKDF2_ITERATIONS = 100000;

export async function hashPassword(password, saltB64) {
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", enc.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomSaltB64() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b));
}

export async function createUserRecord({ username, password, displayName, roles }) {
  assertPassword(password);
  const salt = randomSaltB64();
  const passwordHash = await hashPassword(password, salt);
  return {
    id: newId("usr"),
    username: String(username).trim().toLowerCase(),
    displayName: String(displayName || username).trim(),
    passwordHash,
    salt,
    roles: Array.isArray(roles) ? [...new Set(roles.filter((r) => ROLE_LABELS[r]))] : [],
    active: true,
    createdAt: new Date().toISOString(),
  };
}

export async function verifyUserPassword(user, password) {
  if (!user?.salt || !user?.passwordHash) return false;
  const h = await hashPassword(password, user.salt);
  if (h.length !== user.passwordHash.length) return false;
  let d = 0;
  for (let i = 0; i < h.length; i++) d |= h.charCodeAt(i) ^ user.passwordHash.charCodeAt(i);
  return d === 0;
}

/** 變更密碼：換新 salt＋hash（回傳更新後的 user 物件，呼叫端負責 saveUsers）。 */
export async function setUserPassword(user, newPassword) {
  assertPassword(newPassword);
  const salt = randomSaltB64();
  const passwordHash = await hashPassword(newPassword, salt);
  return {
    ...user,
    salt,
    passwordHash,
    passwordChangedAt: new Date().toISOString(),
  };
}

/* ---------- chart of accounts + 2027 seed ---------- */

/** 內政部收支決算表骨架 */
export const MOI_INCOME = [
  { code: "I1", name: "入會費" },
  { code: "I2", name: "常年會費" },
  { code: "I3", name: "事業費" },
  { code: "I4", name: "會員捐款" },
  { code: "I5", name: "補助收入" },
  { code: "I6", name: "委託收益" },
  { code: "I7", name: "專案計畫收入" },
  { code: "I8", name: "其他收入" },
];

export const MOI_EXPENSE = [
  { code: "E1", name: "人事費" },
  { code: "E2", name: "辦公費" },
  { code: "E2-1", name: "辦公費／租金管理費水電", parentCode: "E2" },
  { code: "E2-2", name: "辦公費／旅費", parentCode: "E2" },
  { code: "E2-3", name: "辦公費／修繕費", parentCode: "E2" },
  { code: "E2-4", name: "辦公費／其他", parentCode: "E2" },
  { code: "E3", name: "業務費" },
  { code: "E4", name: "資產購置" },
  { code: "E5", name: "折舊" },
  { code: "E6", name: "捐助費" },
  { code: "E7", name: "專案計畫支出" },
  { code: "E8", name: "雜項支出" },
  { code: "E9", name: "預備金" },
  { code: "E10", name: "提撥基金" },
];

/** PDF 13–14 一般情境 → 科目種子 */
export function seedAccounts2027() {
  const year = DEFAULT_BUDGET_YEAR;
  const now = new Date().toISOString();
  const mk = (partial) => ({
    id: newId("acc"),
    year,
    isTemporary: false,
    planName: "",
    note: "",
    createdAt: now,
    ...partial,
  });

  const income = [
    mk({ kind: "income", code: "I1", name: "入會費", moiCategory: "入會費", budgetAmount: 3000, note: "新會員 6×500" }),
    mk({ kind: "income", code: "I2-G", name: "常年會費－一般", moiCategory: "常年會費", budgetAmount: 97500, note: "39×2,500" }),
    mk({ kind: "income", code: "I2-P", name: "常年會費－Plus", moiCategory: "常年會費", budgetAmount: 22400, note: "7×3,200" }),
    mk({ kind: "income", code: "I3-A", name: "活動收入－非會員", moiCategory: "事業費", budgetAmount: 5000, note: "10人次×500" }),
    mk({ kind: "income", code: "I8-C", name: "上年度結餘／其他補助", moiCategory: "其他收入", budgetAmount: 24000, note: "專供 PLUS" }),
  ];

  const expenseLines = [
    { code: "E3-R1", name: "例會教室租金", amount: 39600, moi: "業務費", note: "12 場" },
    { code: "E3-L1", name: "例會講師費", amount: 44000, moi: "業務費", note: "12 場" },
    { code: "E3-R2", name: "PLUS 教室租金", amount: 13200, moi: "業務費", note: "3 天" },
    { code: "E3-L2", name: "PLUS 講師費", amount: 24000, moi: "業務費", note: "6 堂" },
    { code: "E3-L3", name: "彩蛋課講師費", amount: 3000, moi: "業務費", note: "" },
    { code: "E3-R3", name: "彩蛋課教室租金", amount: 3300, moi: "業務費", note: "" },
    { code: "E3-M", name: "教材費", amount: 3800, moi: "業務費", note: "" },
    { code: "E7-B", name: "新書認購", amount: 4500, moi: "專案計畫支出", note: "15 本" },
    { code: "E2-D", name: "網域", amount: 336, moi: "辦公費／租金管理費水電", note: "" },
    { code: "E2-Z", name: "Zoom 年費", amount: 5462, moi: "辦公費／租金管理費水電", note: "" },
    { code: "E3-P", name: "印刷費", amount: 6100, moi: "業務費", note: "" },
    { code: "E8-M", name: "雜支＋活動通手續費", amount: 3350, moi: "雜項支出", note: "" },
  ];

  const expense = expenseLines.map((e) =>
    mk({
      kind: "expense",
      code: e.code,
      name: e.name,
      moiCategory: e.moi,
      budgetAmount: e.amount,
      note: e.note,
    }),
  );

  return [...income, ...expense];
}

export async function loadAccounts(env) {
  const data = await getJson(env, KEYS.accounts, { accounts: [] });
  return Array.isArray(data.accounts) ? data.accounts : [];
}

export async function saveAccounts(env, accounts) {
  return putJson(env, KEYS.accounts, { accounts, updatedAt: new Date().toISOString() });
}

export async function ensureSeeded(env) {
  const meta = await loadMeta(env);
  const accounts = await loadAccounts(env);
  if (accounts.length === 0 || meta.seededYear !== DEFAULT_BUDGET_YEAR) {
    const seeded = seedAccounts2027();
    // 保留已有臨時計畫
    const temps = accounts.filter((a) => a.isTemporary);
    const byCode = new Map(seeded.map((a) => [a.code, a]));
    for (const a of accounts) {
      if (!a.isTemporary && byCode.has(a.code)) {
        // 保留既有 id
        byCode.set(a.code, { ...byCode.get(a.code), id: a.id, budgetAmount: a.budgetAmount ?? byCode.get(a.code).budgetAmount });
      }
    }
    const next = [...byCode.values(), ...temps];
    await saveAccounts(env, next);
    await saveMeta(env, { ...meta, seededYear: DEFAULT_BUDGET_YEAR });
    return next;
  }
  return accounts;
}

/* ---------- transactions ---------- */

export async function loadTxns(env) {
  const data = await getJson(env, KEYS.txns, { txns: [] });
  return Array.isArray(data.txns) ? data.txns : [];
}

export async function saveTxns(env, txns) {
  return putJson(env, KEYS.txns, { txns, updatedAt: new Date().toISOString() });
}

/**
 * @param {object} input
 * income 必填 partyName + channel
 */
export function normalizeTxnInput(input, { user, now = new Date() } = {}) {
  const type = input.type === "income" ? "income" : "expense";
  const status = TXN_STATUS[input.status] ? input.status : TXN_STATUS.pending;
  const amount = Math.round(Number(input.amount) || 0);
  if (amount <= 0) throw new Error("金額必須大於 0");
  if (!input.accountId) throw new Error("請選擇科目");

  const base = {
    id: input.id || newId("txn"),
    year: Number(input.year) || DEFAULT_BUDGET_YEAR,
    type,
    accountId: String(input.accountId),
    amount,
    registeredAt: String(input.registeredAt || now.toISOString().slice(0, 10)),
    effectiveAt: String(input.effectiveAt || input.registeredAt || now.toISOString().slice(0, 10)),
    handlerUserId: input.handlerUserId || user?.id || "",
    handlerName: input.handlerName || user?.displayName || user?.username || "",
    status,
    note: String(input.note || "").slice(0, 2000),
    isOpeningBalance: Boolean(input.isOpeningBalance),
    /** 未走系統的銀行收支：手動補正／補登，可再與匯入明細或科目配對 */
    isCorrection: Boolean(input.isCorrection),
    correctionNote: String(input.correctionNote || "").slice(0, 500),
    isReadOnly: Boolean(input.isReadOnly),
    matchId: input.matchId || null,
    vouchers: Array.isArray(input.vouchers) ? input.vouchers : [],
    createdAt: input.createdAt || now.toISOString(),
    updatedAt: now.toISOString(),
  };

  if (type === "expense") {
    return {
      ...base,
      purchaseItem: String(input.purchaseItem || "").slice(0, 500),
      payee: String(input.payee || "").slice(0, 200),
      isAdvance: Boolean(input.isAdvance),
      advanceBy: String(input.advanceBy || "").slice(0, 100),
      partyType: null,
      partyId: null,
      partyName: "",
      channel: null,
      sourceNote: "",
    };
  }

  const channel = CHANNELS[input.channel] ? input.channel : null;
  if (!channel) throw new Error("收入須指定入帳管道（現金／轉帳／活動通）");
  const partyName = String(input.partyName || "").trim();
  if (!partyName) throw new Error("收入須綁定對象（會員／非會員／單位）");

  return {
    ...base,
    purchaseItem: "",
    payee: "",
    isAdvance: false,
    advanceBy: "",
    partyType: PARTY_TYPES[input.partyType] || PARTY_TYPES.other,
    partyId: input.partyId ? String(input.partyId) : null,
    partyName: partyName.slice(0, 200),
    channel,
    sourceNote: String(input.sourceNote || "").slice(0, 500),
  };
}

export function isHistoricalTxn(txn) {
  if (txn?.isReadOnly || txn?.isOpeningBalance) return true;
  const d = String(txn?.effectiveAt || txn?.registeredAt || "");
  return d && d < SYSTEM_CUTOFF;
}

/** 補正／補登：不強制走一般審核語意，但仍可標記狀態並與明細配對 */
export function isCorrectionTxn(txn) {
  return Boolean(txn?.isCorrection);
}

export function budgetProgress(accounts, txns, { year = DEFAULT_BUDGET_YEAR } = {}) {
  const byAcc = new Map();
  for (const a of accounts.filter((x) => x.year === year)) {
    byAcc.set(a.id, {
      ...a,
      actual: 0,
      pending: 0,
    });
  }
  for (const t of txns) {
    if (t.year !== year) continue;
    if (t.isOpeningBalance) continue; // 開帳餘額不計入年度預算達成
    const row = byAcc.get(t.accountId);
    if (!row) continue;
    if (countsTowardTotal(t.status)) row.actual += t.amount;
    else if (t.status === TXN_STATUS.pending) row.pending += t.amount;
  }
  const rows = [...byAcc.values()];
  const sum = (kind, field) => rows.filter((r) => r.kind === kind).reduce((s, r) => s + (Number(r[field]) || 0), 0);
  return {
    year,
    rows,
    incomeBudget: sum("income", "budgetAmount"),
    incomeActual: sum("income", "actual"),
    expenseBudget: sum("expense", "budgetAmount"),
    expenseActual: sum("expense", "actual"),
  };
}

/* ---------- recon books（對帳基準日） ---------- */

export async function loadBooks(env) {
  const data = await getJson(env, KEYS.books, { books: [] });
  return Array.isArray(data.books) ? data.books : [];
}

export async function saveBooks(env, books) {
  return putJson(env, KEYS.books, { books, updatedAt: new Date().toISOString() });
}

/** 金額欄位：空字串／缺省 → null（不預填 0）；有數字才入帳。 */
export function parseOptionalMoney(value) {
  if (value === "" || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}

export function normalizeBook(input, { user, now = new Date() } = {}) {
  return {
    id: input.id || newId("book"),
    asOfDate: String(input.asOfDate || "").slice(0, 10),
    cashBalance: parseOptionalMoney(input.cashBalance),
    bankBalance: parseOptionalMoney(input.bankBalance),
    locked: Boolean(input.locked),
    lockedAt: input.locked ? input.lockedAt || now.toISOString() : null,
    lockedBy: input.locked ? input.lockedBy || user?.id || null : null,
    note: String(input.note || "").slice(0, 1000),
    createdAt: input.createdAt || now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

/** 儀表／對帳：優先已鎖定基準，否則最新一本。 */
export function pickReconBook(books) {
  if (!Array.isArray(books) || !books.length) return null;
  return books.find((b) => b.locked) || books[0] || null;
}

/** 銀行餘額是否已設定（含合法的 0）；未設定不顯示假數字。 */
export function hasBankBalance(book) {
  return book != null && book.bankBalance != null && Number.isFinite(Number(book.bankBalance));
}

/* ---------- member dues（會費對帳） ---------- */

export async function loadDues(env) {
  const data = await getJson(env, KEYS.dues, { dues: [] });
  return Array.isArray(data.dues) ? data.dues : [];
}

export async function saveDues(env, dues) {
  return putJson(env, KEYS.dues, { dues, updatedAt: new Date().toISOString() });
}

export function normalizeDue(input, { now = new Date() } = {}) {
  const expected = Math.round(Number(input.expectedAmount) || 0);
  const received = Math.round(Number(input.receivedAmount) || 0);
  const diff = expected - received;
  let status = DUES_STATUS[input.status] || DUES_STATUS.open;
  if (!input.status) {
    if (diff === 0 && expected > 0) status = DUES_STATUS.matched;
    else if (diff !== 0 && received > 0) status = DUES_STATUS.investigate;
    else status = DUES_STATUS.open;
  }
  return {
    id: input.id || newId("due"),
    memberKey: String(input.memberKey || "").trim().slice(0, 80),
    memberName: String(input.memberName || "").trim().slice(0, 120),
    year: Number(input.year) || DEFAULT_BUDGET_YEAR,
    feeType: String(input.feeType || "annual_general").slice(0, 40),
    expectedAmount: expected,
    receivedAmount: received,
    diff,
    status,
    openingTxnId: input.openingTxnId || null,
    incomeTxnId: input.incomeTxnId || null,
    channel: CHANNELS[input.channel] ? input.channel : null,
    note: String(input.note || "").slice(0, 1000),
    createdAt: input.createdAt || now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

/* ---------- bank / accupass import（二期解析，初版骨架） ---------- */

export async function loadImportBatches(env) {
  const data = await getJson(env, KEYS.imports, { batches: [] });
  return Array.isArray(data.batches) ? data.batches : [];
}

export async function saveImportBatches(env, batches) {
  return putJson(env, KEYS.imports, { batches, updatedAt: new Date().toISOString() });
}

export async function loadImportLines(env) {
  const data = await getJson(env, KEYS.lines, { lines: [] });
  return Array.isArray(data.lines) ? data.lines : [];
}

export async function saveImportLines(env, lines) {
  return putJson(env, KEYS.lines, { lines, updatedAt: new Date().toISOString() });
}

/**
 * 建立匯入批次骨架。parseStatus=pending：二期再填 parser。
 * 可手動加行（UI 骨架），raw 保留原始欄位。
 */
export function normalizeImportBatch(input, { user, now = new Date() } = {}) {
  const source = IMPORT_SOURCES[input.source] ? input.source : IMPORT_SOURCES.bank;
  return {
    id: input.id || newId("imp"),
    source,
    filename: String(input.filename || "").slice(0, 200),
    uploadedAt: input.uploadedAt || now.toISOString(),
    uploadedBy: user?.id || input.uploadedBy || null,
    parseStatus: input.parseStatus || "pending", // pending | parsed | failed | manual
    parseNote: String(input.parseNote || "初版僅骨架；CSV／OFX 解析二期").slice(0, 500),
    lineCount: Number(input.lineCount) || 0,
    note: String(input.note || "").slice(0, 1000),
  };
}

export function normalizeImportLine(input, { now = new Date() } = {}) {
  return {
    id: input.id || newId("line"),
    batchId: String(input.batchId || ""),
    source: IMPORT_SOURCES[input.source] ? input.source : IMPORT_SOURCES.bank,
    txnDate: String(input.txnDate || "").slice(0, 10),
    amount: Math.round(Number(input.amount) || 0),
    description: String(input.description || "").slice(0, 500),
    counterparty: String(input.counterparty || "").slice(0, 200),
    status: LINE_STATUS[input.status] || LINE_STATUS.unmatched,
    matchedTxnId: input.matchedTxnId || null,
    /** 原始列（二期 parser 寫入） */
    raw: input.raw && typeof input.raw === "object" ? input.raw : {},
    createdAt: input.createdAt || now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function matchLineToTxn(line, txn) {
  return {
    line: {
      ...line,
      status: LINE_STATUS.matched,
      matchedTxnId: txn.id,
      updatedAt: new Date().toISOString(),
    },
    txn: {
      ...txn,
      matchId: line.id,
      updatedAt: new Date().toISOString(),
    },
  };
}

/* ---------- vouchers in KV ---------- */

export function voucherKvKey(voucherId) {
  return `acct:voucher:${voucherId}`;
}

export async function putVoucher(env, { mime, bytes, name }) {
  const vid = newId("vch");
  const key = voucherKvKey(vid);
  await env.SESSIONS_KV.put(key, bytes, {
    metadata: { mime: mime || "application/octet-stream", name: name || vid },
  });
  return { id: vid, key, mime: mime || "application/octet-stream", name: name || vid };
}

export async function getVoucher(env, voucherId) {
  const key = voucherKvKey(voucherId);
  const buf = await env.SESSIONS_KV.get(key, { type: "arrayBuffer" });
  if (!buf) return null;
  let meta = { mime: "application/octet-stream", name: voucherId };
  try {
    const withMeta = await env.SESSIONS_KV.getWithMetadata(key, { type: "arrayBuffer" });
    if (withMeta?.metadata) meta = { ...meta, ...withMeta.metadata };
  } catch {
    /* ignore */
  }
  return { buf, ...meta };
}
