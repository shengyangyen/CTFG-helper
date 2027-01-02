/**
 * 只讀 LINE 本月訊息額度。不推播、不回 token。
 */

export const LINE_QUOTA_PATH = "/ops/line-quota";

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

function asInt(v) {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

/** 後台內部讀額度。不經 ops token。失敗時 ok=false。 */
export async function readLineQuota(env) {
  const channelToken = String(env?.LINE_CHANNEL_ACCESS_TOKEN || "");
  if (!channelToken) {
    return { ok: false, error: "缺少 LINE 連線設定，讀不到本月額度" };
  }

  const [quota, consumption] = await Promise.all([
    lineGetJson(channelToken, "/v2/bot/message/quota", env),
    lineGetJson(channelToken, "/v2/bot/message/quota/consumption", env),
  ]);

  if (!quota.ok || !consumption.ok) {
    return {
      ok: false,
      error: "LINE 額度查詢失敗",
      quotaStatus: quota.status,
      consumptionStatus: consumption.status,
    };
  }

  const type = quota.data?.type ?? null;
  const value = asInt(quota.data?.value);
  const totalUsage = asInt(consumption.data?.totalUsage);
  const unlimited = type === "none";
  let remaining = null;
  if (unlimited) remaining = null;
  else if (type === "limited" && value != null && totalUsage != null) {
    remaining = Math.max(0, value - totalUsage);
  } else {
    return { ok: false, error: "LINE 額度資料不完整", type, value, totalUsage };
  }

  return { ok: true, type, value, totalUsage, remaining, unlimited };
}

export async function handleLineQuota(request, env) {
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

  const [quota, consumption] = await Promise.all([
    lineGetJson(channelToken, "/v2/bot/message/quota", env),
    lineGetJson(channelToken, "/v2/bot/message/quota/consumption", env),
  ]);

  if (!quota.ok || !consumption.ok) {
    return {
      status: 502,
      body: {
        error: "LINE quota 查詢失敗",
        quotaStatus: quota.status,
        consumptionStatus: consumption.status,
      },
    };
  }

  return {
    status: 200,
    body: {
      type: quota.data?.type ?? null,
      value: quota.data?.value ?? null,
      totalUsage: consumption.data?.totalUsage ?? null,
    },
  };
}
