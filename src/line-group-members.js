/**
 * 只讀 LINE 群組成員數。不推播、不回 token、不回 userId。
 */

export const LINE_GROUP_MEMBERS_PATH = "/ops/line-group-members-count";
export const TEST_GROUP_ID = "C5ca8da7ac23ee35ad30c249e428f314d";
export const FORMAL_GROUP_ID = "C8026ee265f64fcdac369de53649f9e7c";

const ALLOWED_GROUPS = new Set([TEST_GROUP_ID, FORMAL_GROUP_ID]);

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bearerToken(request) {
  const h = String(request.headers.get("authorization") || "");
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
}

function lineApiBase(env) {
  return String(env?.LINE_API_BASE || "https://api.line.me").replace(/\/+$/, "");
}

async function lineGetJson(token, path, env) {
  const res = await fetch(`${lineApiBase(env)}${path}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await res.text().catch(() => "");
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

async function countGroup(token, groupId, env) {
  const result = await lineGetJson(token, `/v2/bot/group/${groupId}/members/count`, env);
  return {
    groupId,
    ok: result.ok,
    status: result.status,
    count: Number.isInteger(result.data?.count) ? result.data.count : null,
  };
}

/** 後台內部讀允許群組的人數。不經 ops token。 */
export async function readAllowedGroupMemberCount(env, groupId) {
  const id = String(groupId || "");
  if (!ALLOWED_GROUPS.has(id)) {
    return { ok: false, groupId: id, count: null, error: "群組不在允許清單" };
  }
  const channelToken = String(env?.LINE_CHANNEL_ACCESS_TOKEN || "");
  if (!channelToken) {
    return { ok: false, groupId: id, count: null, error: "缺少 LINE 連線設定，讀不到群組人數" };
  }
  const row = await countGroup(channelToken, id, env);
  if (!row.ok || row.count == null) {
    return { ok: false, groupId: id, count: null, error: "LINE 群組人數查詢失敗", lineStatus: row.status };
  }
  return { ok: true, groupId: id, count: row.count };
}

export async function handleLineGroupMembersCount(request, env) {
  const expected = String(env?.MANUAL_PUSH_TOKEN || "");
  if (!expected) {
    return { status: 503, body: { error: "缺少 MANUAL_PUSH_TOKEN" } };
  }
  if (!timingSafeEqualStr(bearerToken(request), expected)) {
    return { status: 401, body: { error: "unauthorized" } };
  }
  const channelToken = String(env?.LINE_CHANNEL_ACCESS_TOKEN || "");
  if (!channelToken) {
    return { status: 503, body: { error: "缺少 LINE_CHANNEL_ACCESS_TOKEN" } };
  }

  const url = new URL(request.url);
  const requested = String(url.searchParams.get("groupId") || "").trim();
  if (requested && !ALLOWED_GROUPS.has(requested)) {
    return { status: 400, body: { error: "groupId 不在允許清單" } };
  }

  const targets = requested ? [requested] : [FORMAL_GROUP_ID, TEST_GROUP_ID];
  const rows = await Promise.all(targets.map((groupId) => countGroup(channelToken, groupId, env)));
  const failed = rows.find((row) => !row.ok || row.count == null);
  if (failed) {
    return {
      status: 502,
      body: {
        error: "LINE 群組成員數查詢失敗",
        groupId: failed.groupId,
        lineStatus: failed.status,
      },
    };
  }

  if (requested) {
    return {
      status: 200,
      body: { groupId: requested, count: rows[0].count },
    };
  }

  const formal = rows.find((row) => row.groupId === FORMAL_GROUP_ID);
  const test = rows.find((row) => row.groupId === TEST_GROUP_ID);
  return {
    status: 200,
    body: {
      formal: { groupId: FORMAL_GROUP_ID, count: formal.count },
      test: { groupId: TEST_GROUP_ID, count: test.count },
    },
  };
}
