import { HttpError, verifyIdToken } from "./line.js";
import { callSheet } from "./sheet.js";
import { taipeiDate, taipeiIso } from "./util.js";

export const GENDERS = ["男", "女", "其他／不便透露"];
export const MEMBER_TYPES = ["個人會員", "永久會員", "團體會員", "贊助會員", "榮譽會員", "學生會員"];
export const PLANS = [
  "新會員・一般方案（入會費 500＋年費 2,500＝3,000 元）",
  "新會員・PLUS 方案（入會費 500＋年費 3,200＝3,700 元）",
  "舊會員・一般方案（年費 2,500 元）",
  "舊會員・PLUS 方案（常年會費 2,500＋700 元 Plus 公開班＝3,200 元）",
  "永久會員（一次繳清 50,000 元，另加入會費 500 元）",
  "其他／免繳／另議（請在「你希望…」或洽協會說明）"
];
export const EDUCATIONS = ["高中職以下", "專科", "大學", "碩士", "博士"];
export const INTENTS = ["參與會務（具選舉權）", "不參與會務，只參加活動（不具選舉權）"];
export const PAY_METHODS = ["匯款", "現金"];
export const MEMBER_LIMITS = { maxBody: 2e4 };
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max + 1);
const single = (v, max) => clean(v, max).replace(/\s+/g, " ");
export function need(v, msg, max) {
  if (!v) throw new HttpError(400, msg);
  if (max && v.length > max) throw new HttpError(400, `${msg.replace(/^請(填寫|選擇)/, "")}太長（最多 ${max} 個字）`);
  return v;
}
export function validIdNumber(id) {
  if (!/^[A-Z][1289]\d{8}$/.test(id)) return false;
  const letters = "ABCDEFGHJKLMNPQRSTUVXYWZIO";
  const n = letters.indexOf(id[0]) + 10;
  const digits = [Math.floor(n / 10), n % 10, ...id.slice(1).split("").map(Number)];
  const w = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
  return digits.reduce((s, d, i) => s + d * w[i], 0) % 10 === 0;
}
export function parseBirth(input, now = new Date()) {
  let y, m, d;
  if (input && typeof input === "object") ({ y, m, d } = input);
  else [y, m, d] = String(input ?? "").trim().split(/[\/.\-年月]/).map((s) => s.replace(/日$/, ""));
  const ok = (s) => /^\d{1,3}$/.test(String(s ?? "").trim());
  if (![y, m, d].every(ok)) throw new HttpError(400, "請完整填寫出生民國年／月／日（數字）");
  y = Number(y);
  m = Number(m);
  d = Number(d);
  const g = new Date(Date.UTC(y + 1911, m - 1, d));
  if (y < 1 || g.getUTCFullYear() !== y + 1911 || g.getUTCMonth() !== m - 1 || g.getUTCDate() !== d) {
    throw new HttpError(400, "出生日期不是有效的日期，請檢查民國年／月／日");
  }
  if (g.toISOString().slice(0, 10) > taipeiDate(now)) {
    throw new HttpError(400, "出生日期不能是未來");
  }
  return `${y}/${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}`;
}
export function parsePayment(p, now) {
  const method = clean(p?.method, 4);
  if (!PAY_METHODS.includes(method)) throw new HttpError(400, "請選擇繳費方式（匯款或現金）");
  const date = clean(p?.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))) {
    throw new HttpError(400, method === "匯款" ? "請填寫匯款日期" : "請填寫付現日期");
  }
  if (date > taipeiDate(now)) throw new HttpError(400, "繳費日期不能是未來");
  if (date < "2020-01-01") throw new HttpError(400, "繳費日期看起來不對，請再確認");
  if (method === "現金") return `現金｜${date}`;
  const last5 = clean(p?.last5, 5);
  if (!/^\d{5}$/.test(last5)) throw new HttpError(400, "匯款帳號後五碼請填 5 個數字");
  return `匯款｜${date}｜後五碼 ${last5}`;
}
export function pick(v, list, msg) {
  const s = clean(v, 200);
  if (!list.includes(s)) throw new HttpError(400, msg);
  return s;
}
export function validateMember(body, { now = new Date(), hasExistingId = false } = {}) {
  const name = need(single(body?.name, 20), "請填寫姓名", 20);
  if (/[<>=]/.test(name) || /^[+\-@]/.test(name)) throw new HttpError(400, "姓名含有不允許的符號");
  const gender = pick(body?.gender, GENDERS, "請選擇性別");
  const phone = clean(body?.phone, 20).replace(/[\s\-]/g, "");
  if (!/^09\d{8}$/.test(phone)) throw new HttpError(400, "手機號碼請填 10 碼，例如 0912345678");
  const email = single(body?.email, 100).toLowerCase();
  if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(email) || email.length > 100) {
    throw new HttpError(400, "電子信箱格式不正確");
  }
  const lineId = single(body?.lineId, 40);
  if (!lineId) throw new HttpError(400, "請填寫 LINE ID（到 LINE 設定→個人檔案→ID 查看）");
  if (!/^[A-Za-z0-9._\-@]{2,40}$/.test(lineId)) throw new HttpError(400, "LINE ID 只能有英文字母、數字與 . _ - @");
  const fbAccount = single(body?.fbAccount, 200);
  if (fbAccount.length > 200) throw new HttpError(400, "FB 帳號太長");
  const memberType = pick(body?.memberType, MEMBER_TYPES, "請選擇會員類別");
  const plan = pick(body?.plan, PLANS, "請選擇年度方案／費用");
  const birth = parseBirth(body?.birth, now);
  const birthplace = need(single(body?.birthplace, 30), "請填寫出生地", 30);
  let idNumber = clean(body?.idNumber, 10).toUpperCase().replace(/\s+/g, "");
  if (!idNumber) {
    if (!hasExistingId) throw new HttpError(400, "請填寫身分證字號");
  } else if (!validIdNumber(idNumber)) {
    throw new HttpError(400, "身分證字號格式不正確（1 個英文字母＋9 個數字）");
  }
  const education = pick(body?.education, EDUCATIONS, "請選擇學歷");
  const experience = clean(body?.experience, 1e3);
  if (experience.length > 1e3) throw new HttpError(400, "經歷最多 1000 個字");
  const job = single(body?.job, 100);
  if (job.length > 100) throw new HttpError(400, "現職最多 100 個字");
  const address = need(single(body?.address, 200), "請填寫會務資料寄送地址", 200);
  if (address.length < 6) throw new HttpError(400, "地址看起來太短，請填完整地址");
  const intent = pick(body?.intent, INTENTS, "請選擇參與會務意願");
  const referrer = single(body?.referrer, 30);
  if (referrer.length > 30) throw new HttpError(400, "介紹人最多 30 個字");
  const payment = parsePayment(body?.payment, now);
  const wish = clean(body?.wish, 500);
  if (wish.length > 500) throw new HttpError(400, "「希望獲得什麼」最多 500 個字");
  if (body?.consent !== true) throw new HttpError(400, "請勾選同意個人資料蒐集說明");
  return {
    name,
    gender,
    phone,
    email,
    lineId,
    fbAccount,
    memberType,
    plan,
    birth,
    birthplace,
    idNumber,
    education,
    experience,
    job,
    address,
    intent,
    referrer,
    payment,
    wish
  };
}
export function toFormData(stored) {
  const [type = "", ...planParts] = String(stored.memberTypeFee || "").split("｜");
  const [y = "", m = "", d = ""] = String(stored.birth || "").split("/");
  const [method = "", date = "", l5 = ""] = String(stored.payment || "").split("｜");
  return {
    name: stored.name,
    gender: stored.gender,
    phone: stored.phone,
    email: stored.email,
    lineId: stored.lineId,
    fbAccount: stored.fbAccount,
    memberType: type,
    plan: planParts.join("｜"),
    birth: { y, m: m.replace(/^0/, ""), d: d.replace(/^0/, "") },
    birthplace: stored.birthplace,
    education: stored.education,
    experience: stored.experience,
    job: stored.job,
    address: stored.address,
    intent: stored.intent,
    referrer: stored.referrer,
    payment: { method, date, last5: l5.replace(/^後五碼\s*/, "") },
    wish: stored.wish
  };
}
export async function readJson(request) {
  const raw = await request.text();
  if (raw.length > MEMBER_LIMITS.maxBody) throw new HttpError(413, "資料太大");
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "資料格式錯誤");
  }
}
export async function handleMemberGet(request, env) {
  const body = await readJson(request);
  const user = await verifyIdToken(env, body.idToken);
  const r = await callSheet(env, "member_get", { userId: user.userId });
  if (!r.exists) return { exists: false, displayName: user.displayName };
  return { exists: true, hasId: !!r.hasId, updatedAt: r.updatedAt, displayName: user.displayName, data: toFormData(r.data || {}) };
}
export async function handleMemberSubmit(request, env, now = new Date()) {
  const body = await readJson(request);
  const input = validateMember(body, { now, hasExistingId: true });
  const user = await verifyIdToken(env, body.idToken);
  if (!input.idNumber) {
    const existing = await callSheet(env, "member_get", { userId: user.userId });
    if (!existing.hasId) throw new HttpError(400, "請填寫身分證字號");
  }
  const record = {
    timestamp: taipeiIso(now),
    userId: user.userId,
    displayName: user.displayName,
    ...input,
    memberTypeFee: `${input.memberType}｜${input.plan}`,
    consentAt: taipeiIso(now)
  };
  const r = await callSheet(env, "member", { record });
  return { status: r.status, name: input.name, updatedAt: r.updatedAt || record.timestamp, count: r.count };
}
