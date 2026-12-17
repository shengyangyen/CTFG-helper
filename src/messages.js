import {
  upcomingSessions,
  monthCalendarSessions,
  coursesWithinDays,
  nextCourses,
  sessionsOn,
  formatSession,
  posterUrls,
} from "./sessions-util.js";
import { taipeiDate } from "./util.js";

const SITE_URL = "https://trainergroup.org";
const BOT_MENTION = "@中華益師益友協會";
const JOIN_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdEtyDjvxzeKdi9CMxQFhRzw0rmFafgMMjwRUW4KaRmlje_SQ/viewform";
const TRAINER_FORM_URL = "https://forms.gle/irXddmXeEXDJ6we86";
const MAX_POSTER_MESSAGES = 4;
export function liffUrl(env, sessionId) {
  const base = `https://liff.line.me/${env.LIFF_ID || "LIFF_ID_PLACEHOLDER"}`;
  return sessionId ? `${base}?s=${encodeURIComponent(sessionId)}` : base;
}
export function text(t) {
  return { type: "text", text: t.slice(0, 5e3) };
}
export function imageMessage(s, env) {
  const u = posterUrls(s, env);
  if (!u) return null;
  return { type: "image", originalContentUrl: u.originalContentUrl, previewImageUrl: u.previewImageUrl };
}
export function courseMessages(title, emptyText, list, env) {
  if (!list.length) return [text(emptyText)];
  const images = list.map((s) => imageMessage(s, env)).filter(Boolean).slice(0, MAX_POSTER_MESSAGES);
  return [text(`${title}

${list.map(formatSession).join("\n\n")}`), ...images];
}
export function upcomingMessage(all, now, env) {
  return courseMessages("近期活動：", `目前沒有即將舉行的活動，新消息請留意協會官網：${SITE_URL}`, upcomingSessions(all, now, 3), env);
}
export function calendarMessage(all, now, env) {
  const list = monthCalendarSessions(all, now);
  const ym = taipeiDate(now);
  const label = `${Number(ym.slice(5, 7))} 月`;
  return courseMessages(`${label}行事曆：`, "這個月還沒有排定的課程或活動。", list, env);
}
export function comingClassMessage(all, now, env) {
  return courseMessages("兩週內的課程：", "兩週內沒有即將舉行的課程。", coursesWithinDays(all, now, 14), env);
}
export function nextCourseMessage(all, now, env) {
  const list = nextCourses(all, now);
  if (!list.length) return [text("目前沒有即將舉行的課程。")];
  const body = text(`最近課程：

${list.map(formatSession).join("\n\n")}`);
  if (list.length > MAX_POSTER_MESSAGES) return [body];
  const images = list.map((s) => imageMessage(s, env)).filter(Boolean).slice(0, MAX_POSTER_MESSAGES);
  return [body, ...images];
}
export function joinMessage({ detailed = false } = {}) {
  if (!detailed) {
    return text(`想入會或續會，請填這張 2027 入會／續會申請表：
${JOIN_FORM_URL}`);
  }
  return text(`想加入中華益師益友協會，或要續會，請填這張 2027 入會／續會申請表：
${JOIN_FORM_URL}

2027 會費：
・新會員需另繳入會費 500 元
・一般年費 2,500 元，含全年 12 堂例會
・PLUS：常年會費 2,500 元＋700 元 Plus 公開班（共 3,200 元），含 12 堂例會再加 6 場公開班`);
}
export function trainerRegisterMessage() {
  return text(`想登記為協會講師，請填這張講師資料表單：
${TRAINER_FORM_URL}`);
}
export function memberFormUrl(env) {
  return `https://liff.line.me/${env?.LIFF_ID || "LIFF_ID_PLACEHOLDER"}/member`;
}
export function memberFormMessage(env) {
  return text(`已入會的會員請點這裡填寫會員資料：
${memberFormUrl(env)}

同一帳號再送出會更新原資料，不會多一筆。`);
}
export function checkinMessage(env, all, now) {
  const today = sessionsOn(all, taipeiDate(now));
  if (today.length === 1) {
    return text(`今天的課程：${today[0].name}
點這裡簽到：${liffUrl(env, today[0].id)}`);
  }
  if (today.length > 1) {
    return text(`今天的課程：
${today.map((s) => `${s.name}：${liffUrl(env, s.id)}`).join("\n")}`);
  }
  return text(`簽到請掃描上課現場的 QR code，或點這裡選擇場次：${liffUrl(env)}`);
}
export function pointsMessage(result, name) {
  const who = name ? `${name}，` : "";
  if (!result || !result.points) return text(`${who}目前還沒有簽到紀錄喔。上課時掃現場 QR code 就能累積點數。`);
  return text(`${who}你目前有 ${result.points} 點（共簽到 ${result.points} 場）。`);
}
export function pointsInGroupMessage() {
  return text("點數請私訊官方帳號查詢，輸入「我的點數」就會看到。");
}
export function helpMessage() {
  return text(`我是中華益師益友協會官方帳號，在群組裡通常被 @ 才會回覆；幹部開聊時段內可直接說話，不必再 @。

查詢時請 ${BOT_MENTION}，再接著輸入指令：
行事曆：這個月的課程和活動
上課囉：兩週內的課程
入會：入會表單
講師登記：講師資料表單
新會員：填寫會員資料

例如：
${BOT_MENTION} 行事曆
${BOT_MENTION} 上課囉
${BOT_MENTION} 入會
${BOT_MENTION} 講師登記
${BOT_MENTION} 新會員

想聊天可打：${BOT_MENTION} 上班（約 15 分鐘內大家可免再 @；要結束打 ${BOT_MENTION} 下班）

查點數請私訊官方帳號，輸入「我的點數」。`);
}

/** 進群／memberJoined 隱私告知（計畫乙案草案） */
export function privacyNoticeMessage() {
  return text(`嗨，我是中華益師益友協會官方帳號的機器人。
在這個群裡，只有你們「@我」的訊息我才會當成問題處理；沒 @ 的聊天我不會拿去問外面的 AI。
被 @ 到的內容，可能會送到外部 AI 服務產生回覆。
如果希望我不要讀：請不要 @ 我，或請幹部把我移出群組／關閉群組客服。
（查點數請私訊我並輸入「我的點數」。）
（進聊天模式：@我 上班；結束：@我 下班——約 15 分鐘內大家可免再 @。）`);
}

export function joinGroupMessage() {
  return privacyNoticeMessage();
}

export function chatModeStartedMessage() {
  return text("好，那我就待在這陪你們聊～大約 15 分鐘內大家可以直接跟我說話，不必再 @。時間到我會先閃人；要提早結束可 @我 下班。");
}

/** 無人格鎖定時的退場預設（逾時通常走人格 outro） */
export function chatModeFarewellMessage() {
  return text("時間到，我先離開了 掰掰");
}

export function chatModeManualEndIdleMessage() {
  return text("目前沒在聊天模式喔。要開聊請 @我 上班。");
}

export function offlineHoursMessage(windowsLabel) {
  const extra = windowsLabel ? `\n目前排程：${windowsLabel}` : "";
  return text(`現在不在服務時段，有事請稍後再 @ 我，或找幹部。${extra}`);
}

export function paySalaryMessage() {
  return text("薪水還沒入帳，我先閉嘴——請先付薪水（或找幹部）。");
}

export function abuseColdMessage() {
  return text("這題我不玩，有活動問題再 @ 我。");
}

export function unknownFallbackMessage() {
  return text("這題我不太確定，建議直接問幹部比較準。");
}
