import { HttpError, verifyIdToken } from "./line.js";
import { findSession } from "./sessions-util.js";
import { recordCheckin } from "./sheet.js";
import { taipeiDate, taipeiIso } from "./util.js";

const ROLES = ["會員", "單場"];
export function validateInput(body) {
  const name = String(body?.name ?? "").trim().replace(/\s+/g, " ");
  const phone3 = String(body?.phone3 ?? "").trim();
  const sessionId = String(body?.sessionId ?? "").trim();
  const role = String(body?.role ?? "").trim();
  if (!sessionId) throw new HttpError(400, "請選擇場次");
  if (!name) throw new HttpError(400, "請填寫姓名");
  if (name.length > 20) throw new HttpError(400, "姓名最多 20 個字");
  if (/[<>=]/.test(name) || /^[+\-@]/.test(name)) throw new HttpError(400, "姓名含有不允許的符號");
  if (phone3 && !/^\d{3}$/.test(phone3)) throw new HttpError(400, "手機末三碼請填 3 個數字，或留空");
  if (role && !ROLES.includes(role)) throw new HttpError(400, "請選擇身分：會員或單場報名");
  return { name, phone3, sessionId, role };
}
export async function handleCheckin(request, env, now = new Date()) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "資料格式錯誤");
  }
  const input = validateInput(body);
  const session = await findSession(env, input.sessionId);
  if (!session) throw new HttpError(400, "找不到這個場次");
  if (env.CHECKIN_REQUIRE_SESSION_DAY === "true" && session.date !== taipeiDate(now)) {
    throw new HttpError(403, `「${session.name}」只開放在上課當天（${session.date}）簽到`);
  }
  const user = await verifyIdToken(env, body.idToken);
  const record = {
    timestamp: taipeiIso(now),
    sessionId: session.id,
    sessionName: session.name,
    sessionDate: session.date,
    name: input.name,
    phone3: input.phone3,
    userId: user.userId,
    displayName: user.displayName,
    role: input.role
    // 舊版 Apps Script 會忽略這個欄位
  };
  const r = await recordCheckin(env, record);
  return {
    status: r.status,
    // 'ok' 或 'duplicate'
    sessionName: session.name,
    name: input.name,
    role: input.role,
    points: r.points,
    checkedInAt: r.checkedInAt || record.timestamp
  };
}
