/**
 * 營運用群組名稱對照。畫面只顯示名稱，不要求填 groupId。
 * 鎖定 ID 與 12/27／12/30 推播相同；本檔不改那些 ops 路徑。
 */

export const TEST_GROUP_ID = "C5ca8da7ac23ee35ad30c249e428f314d";
export const FORMAL_GROUP_ID = "C8026ee265f64fcdac369de53649f9e7c";

export const OPERATOR_GROUPS = [
  {
    key: "test",
    name: "測試群",
    hint: "先在這裡試發，確認沒問題再發正式群",
    id: TEST_GROUP_ID,
  },
  {
    key: "formal",
    name: "正式群",
    hint: "協會正式 LINE 群，發出後大家都會看到",
    id: FORMAL_GROUP_ID,
  },
];

export function groupByKey(key) {
  const k = String(key || "").trim();
  return OPERATOR_GROUPS.find((g) => g.key === k) || null;
}

export function groupById(id) {
  const gid = String(id || "").trim();
  return OPERATOR_GROUPS.find((g) => g.id === gid) || null;
}

export function groupName(id) {
  return groupById(id)?.name || "未命名群組";
}

export function resolveGroupKey(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const byKey = groupByKey(s);
  if (byKey) return byKey;
  return groupById(s);
}

/** 畫面勾選測試群／正式群 → 內部 groupId；其他既有 ID 原樣保留。 */
export function allowIdsFromOperatorKeys(keys, previousIds = []) {
  const wanted = new Set(
    (Array.isArray(keys) ? keys : [])
      .map((k) => groupByKey(k)?.id)
      .filter(Boolean),
  );
  const extras = (Array.isArray(previousIds) ? previousIds : [])
    .map(String)
    .filter((id) => id && !groupById(id));
  return [...wanted, ...extras];
}

export function operatorKeysFromAllowIds(ids) {
  const set = new Set((Array.isArray(ids) ? ids : []).map(String));
  return OPERATOR_GROUPS.filter((g) => set.has(g.id)).map((g) => g.key);
}

export function extraAllowIds(ids) {
  return (Array.isArray(ids) ? ids : []).map(String).filter((id) => id && !groupById(id));
}
