/**
 * 抬槓判斷策略：重要性／挑答、協會人事玩笑規則、主動開聊語氣約束。
 * 寫死合理預設；正式名冊／屆次仍待幹部補 FAQ。
 */

/** 現任／歷任理事長（屆次未核；僅供判斷與調侃，勿編造任期） */
export const CHAIRPERSON_ROSTER = {
  current: { name: "楊嚴昇", genderHint: "男" },
  past: [
    { name: "趙祺翔", genderHint: "男" },
    { name: "陳韋安", genderHint: "男" },
    { name: "徐鳳美", genderHint: "女" },
    { name: "張玉蘭", genderHint: "女" },
  ],
};

/** 明顯「必答」：問題、協會事務、指令 */
export function isImportantBanter(content) {
  const t = String(content || "").trim();
  if (!t) return false;
  if (/[?？]/.test(t)) return true;
  if (
    /嗎|怎麼|如何|什麼|啥|哪[裡裏個天]|誰|何時|幾點|為什|為啥|可否|能不能|會不會|要不要|可不可以/.test(
      t,
    )
  ) {
    return true;
  }
  if (
    /活動|課程|報名|入會|點數|簽到|理事|監事|講師|地點|會費|協會|Accupass|活動通|上班|下班|例會|行事曆/.test(
      t,
    )
  ) {
    return true;
  }
  // 稍長的實質發言傾向必答
  if (t.length >= 28) return true;
  return false;
}

/** 可靜默略過的低密度閒聊（僅聊天模式且未 @ 時） */
export function isLowValueChat(content) {
  const t = String(content || "").trim();
  if (!t) return true;
  if (t.length <= 2) return true;
  // 純表情／反應
  if (/^[\s\p{Extended_Pictographic}\p{Emoji_Presentation}❤️💕👍👏🙏🔥✨😂🤣😆😅✌️👌]+$/u.test(t)) {
    return true;
  }
  if (
    /^(哈{1,12}|呵{1,8}|嘿{1,6}|嗯{1,6}|喔{1,6}|哦{1,6}|噢{1,6}|好{1,4}|ok+|okay|收到|了解|知道了|讚+|推+|＋1|\+1|晚安|早安|午安|安安|在嗎|嗨+|hi+|hello|嘿嘿|呵嘿)[\s！!。.～~❤️👍]*$/i.test(
      t,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * 挑答：被 @ 或重要內容必答；聊天模式內低密度閒聊可靜默。
 * @returns {boolean} true＝本次不回
 */
export function shouldSkipCasualBanter(content, { mentioned = false } = {}) {
  if (mentioned) return false;
  if (isImportantBanter(content)) return false;
  if (isLowValueChat(content)) return true;
  return false;
}

/** 注入 system／knowledge 的人事與調侃規則 */
export function associationJudgmentBlock() {
  const { current, past } = CHAIRPERSON_ROSTER;
  const pastLine = past.map((p) => `${p.name}（${p.genderHint}）`).join("、");
  return `【協會人事／調侃判斷（強制）】
- 現任理事長：${current.name}（${current.genderHint}）。事實問「現任理事長是誰」才答此人。
- 歷任理事長（屆次未核、勿編任期）：${pastLine}。
- 性別／外貌／「最美／最帥／最可愛」等玩笑：禁止把現任管理員（${current.name}）當成預設玩笑答案；請從歷任名單裡依玩笑語意合理挑一人調侃（例如「最美」優先挑女性歷任如徐鳳美、張玉蘭），可帶一句輕鬆話，勿人身攻擊或造謠。
- 名字明顯與玩笑不符時（例如拿男性當「最美麗」）＝判斷失敗，請改選合適人選。
- 完整理監事／屆次未列於知識庫者：勿猜；請對方找幹部。`;
}

/** 主動開聊／續聊語氣（併入 system） */
export function proactiveStyleBlock() {
  return `【主動開聊／續聊】
你剛主動出現或正在陪聊時段：先把話題講清楚，再丟一句容易回的輕鬆問題；不要只丟一句宣告就結束。
對方有接話時，先接住再說一點自己的看法或小例子，必要時再續問一句；不要每則都考問、也不要機器人式重複同一句結尾。
重要問題優先答完；純灌水可簡短，不必硬拖長。`;
}
