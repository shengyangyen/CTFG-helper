/**
 * 營運公告：轉送幹部事先做好的圖卡＋文案。
 * 不生圖、不改抬槓純文字路徑、不改 /assets/1227-*、/assets/1230-*、/ops/1227-card-push、/ops/1230-card-push。
 */

import { assertAnnounceQuota, loadAnnounceQuotaBoard } from "./announce-quota.js";
import { HttpError, pushMessage } from "./line.js";
import { FORMAL_GROUP_ID, TEST_GROUP_ID, groupByKey, resolveGroupKey } from "./operator-groups.js";

export const ANNOUNCE_DRAFT_KEY = "announce:draft";
export const ANNOUNCE_JOB_PREFIX = "announce:job:";
export const ANNOUNCE_ASSET_PREFIX = "asset:announce:";
export const LINE_PREVIEW_MAX_BYTES = 1_000_000;
export const LINE_ORIGINAL_MAX_BYTES = 10_000_000;
export const ANNOUNCE_TEXT_MAX = 5000;
export const ANNOUNCE_JOB_LIMIT = 40;
export const ANNOUNCE_ASSET_PATH_RE = /^\/assets\/announce-([a-z0-9]{8,32})(\/preview)?$/;

const ID_CHARS = "abcdefghijkmnopqrstuvwxyz23456789";

export function defaultAnnounceDraft() {
  return {
    text: "",
    imageId: "",
    imageExt: "",
    hasPreview: false,
    originalBytes: 0,
    previewBytes: 0,
    testSentAt: null,
    testSentFingerprint: "",
    updatedAt: null,
  };
}

export function newAnnounceId() {
  const rnd = crypto.getRandomValues(new Uint8Array(10));
  return [...rnd].map((b) => ID_CHARS[b % ID_CHARS.length]).join("");
}

export function sniffImageKind(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
  if (u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  if (u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) {
    return { ext: "png", contentType: "image/png" };
  }
  return null;
}

export function taipeiLocalToUtcIso(local) {
  const s = String(local || "").trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const iso = `${m[1]}T${m[2]}:00+08:00`;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString();
}

export function formatTaipeiDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  return `${map.year}/${map.month}/${map.day} ${map.hour}:${map.minute}（台北）`;
}

export function draftFingerprint(draft) {
  return `${String(draft?.text || "").trim()}\n${String(draft?.imageId || "")}`;
}

export function announceAssetPaths(draft) {
  const id = String(draft?.imageId || "");
  if (!id) return { originalPath: "", previewPath: "" };
  const originalPath = `/assets/announce-${id}`;
  const previewPath = draft?.hasPreview ? `${originalPath}/preview` : originalPath;
  return { originalPath, previewPath };
}

export function announceAssetUrls(env, draft) {
  const base = String(env?.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  const paths = announceAssetPaths(draft);
  if (!paths.originalPath) return { originalContentUrl: "", previewImageUrl: "" };
  return {
    originalContentUrl: `${base}${paths.originalPath}`,
    previewImageUrl: `${base}${paths.previewPath}`,
  };
}

export function buildAnnounceMessages(env, draft) {
  const text = String(draft?.text || "").trim().slice(0, ANNOUNCE_TEXT_MAX);
  const messages = [];
  if (draft?.imageId) {
    const urls = announceAssetUrls(env, draft);
    messages.push({
      type: "image",
      originalContentUrl: urls.originalContentUrl,
      previewImageUrl: urls.previewImageUrl,
    });
  }
  if (text) messages.push({ type: "text", text });
  return messages;
}

export async function loadAnnounceDraft(env) {
  const base = defaultAnnounceDraft();
  if (!env?.SESSIONS_KV) return base;
  try {
    const raw = await env.SESSIONS_KV.get(ANNOUNCE_DRAFT_KEY, { type: "json" });
    if (!raw || typeof raw !== "object") return base;
    return {
      ...base,
      text: String(raw.text || ""),
      imageId: String(raw.imageId || ""),
      imageExt: String(raw.imageExt || ""),
      hasPreview: Boolean(raw.hasPreview),
      originalBytes: Number(raw.originalBytes) || 0,
      previewBytes: Number(raw.previewBytes) || 0,
      testSentAt: raw.testSentAt || null,
      testSentFingerprint: String(raw.testSentFingerprint || ""),
      updatedAt: raw.updatedAt || null,
    };
  } catch (e) {
    console.error("讀公告草稿失敗", e.message);
    return base;
  }
}

export async function saveAnnounceDraft(env, draft) {
  const next = {
    ...defaultAnnounceDraft(),
    ...draft,
    text: String(draft?.text || "").slice(0, ANNOUNCE_TEXT_MAX),
    updatedAt: new Date().toISOString(),
  };
  await env.SESSIONS_KV.put(ANNOUNCE_DRAFT_KEY, JSON.stringify(next));
  return next;
}

function jobKey(id) {
  return `${ANNOUNCE_JOB_PREFIX}${id}`;
}

export async function loadAnnounceJob(env, id) {
  if (!env?.SESSIONS_KV || !id) return null;
  try {
    return (await env.SESSIONS_KV.get(jobKey(id), { type: "json" })) || null;
  } catch {
    return null;
  }
}

export async function saveAnnounceJob(env, job) {
  await env.SESSIONS_KV.put(jobKey(job.id), JSON.stringify(job));
  return job;
}

export async function listAnnounceJobs(env, limit = ANNOUNCE_JOB_LIMIT) {
  if (!env?.SESSIONS_KV) return [];
  const list = await env.SESSIONS_KV.list({ prefix: ANNOUNCE_JOB_PREFIX, limit: 100 });
  const items = [];
  for (const k of list.keys || []) {
    try {
      const v = await env.SESSIONS_KV.get(k.name, { type: "json" });
      if (v?.id) items.push(v);
    } catch {
      /* skip */
    }
  }
  items.sort((a, b) => String(b.sendAt || "").localeCompare(String(a.sendAt || "")));
  return items.slice(0, limit);
}

export function validateAnnounceContent(draft) {
  const text = String(draft?.text || "").trim();
  if (!text && !draft?.imageId) {
    throw new HttpError(400, "請先寫公告文字，或上傳一張圖卡");
  }
  if (text.length > ANNOUNCE_TEXT_MAX) {
    throw new HttpError(400, "公告文字太長，請縮短後再送");
  }
  return text;
}

function requireTestBeforeFormal(draft, group) {
  if (group.key !== "formal") return;
  const fp = draftFingerprint(draft);
  if (!draft.testSentAt || draft.testSentFingerprint !== fp) {
    throw new HttpError(400, "請先把同一則內容推到測試群，確認沒問題後再推正式群");
  }
}

export async function saveAnnounceCopy(env, text) {
  const draft = await loadAnnounceDraft(env);
  const nextText = String(text || "").slice(0, ANNOUNCE_TEXT_MAX);
  const next = { ...draft, text: nextText };
  if (draftFingerprint(next) !== draft.testSentFingerprint) {
    next.testSentAt = draft.testSentAt;
  }
  return saveAnnounceDraft(env, next);
}

export async function storeAnnounceImages(env, { original, preview }) {
  if (!env?.SESSIONS_KV) throw new HttpError(503, "目前沒辦法存圖，請稍後再試");
  const origBuf = original instanceof ArrayBuffer ? original : original?.buffer;
  if (!origBuf) throw new HttpError(400, "請選擇一張圖卡");
  const origBytes = origBuf.byteLength;
  if (!origBytes) throw new HttpError(400, "這張圖是空的，請換一張");
  if (origBytes > LINE_ORIGINAL_MAX_BYTES) {
    throw new HttpError(400, "圖卡太大了（超過 10 MB），請先縮小再上傳");
  }
  const origKind = sniffImageKind(origBuf);
  if (!origKind) throw new HttpError(400, "只接受 JPG 或 PNG 圖卡");

  let previewBuf = null;
  let previewKind = null;
  if (preview) {
    previewBuf = preview instanceof ArrayBuffer ? preview : preview.buffer;
    const previewBytes = previewBuf?.byteLength || 0;
    if (!previewBytes) throw new HttpError(400, "預覽圖是空的，請重新上傳");
    if (previewBytes > LINE_PREVIEW_MAX_BYTES) {
      throw new HttpError(400, "預覽圖太大了（超過 1 MB），請換一張較小的圖");
    }
    previewKind = sniffImageKind(previewBuf);
    if (!previewKind || previewKind.ext !== "jpg") {
      throw new HttpError(400, "預覽圖請用 JPG");
    }
  } else if (origBytes > LINE_PREVIEW_MAX_BYTES) {
    throw new HttpError(400, "這張圖超過 1 MB，請同時附上較小的預覽圖，或改傳 1 MB 以內的圖");
  }

  const imageId = newAnnounceId();
  await env.SESSIONS_KV.put(`${ANNOUNCE_ASSET_PREFIX}${imageId}`, origBuf);
  let hasPreview = false;
  let previewBytes = origBytes;
  if (previewBuf) {
    await env.SESSIONS_KV.put(`${ANNOUNCE_ASSET_PREFIX}${imageId}:preview`, previewBuf);
    hasPreview = true;
    previewBytes = previewBuf.byteLength;
  }

  const draft = await loadAnnounceDraft(env);
  return saveAnnounceDraft(env, {
    ...draft,
    imageId,
    imageExt: origKind.ext,
    hasPreview,
    originalBytes: origBytes,
    previewBytes,
  });
}

export async function clearAnnounceImage(env) {
  const draft = await loadAnnounceDraft(env);
  return saveAnnounceDraft(env, {
    ...draft,
    imageId: "",
    imageExt: "",
    hasPreview: false,
    originalBytes: 0,
    previewBytes: 0,
  });
}

export async function serveAnnounceAsset(env, pathname) {
  const m = String(pathname || "").match(ANNOUNCE_ASSET_PATH_RE);
  if (!m || !env?.SESSIONS_KV) return null;
  const id = m[1];
  const preview = Boolean(m[2]);
  const key = preview ? `${ANNOUNCE_ASSET_PREFIX}${id}:preview` : `${ANNOUNCE_ASSET_PREFIX}${id}`;
  const buf = await env.SESSIONS_KV.get(key, { type: "arrayBuffer" });
  if (!buf) return null;
  const kind = sniffImageKind(buf) || { contentType: preview ? "image/jpeg" : "application/octet-stream" };
  return new Response(buf, {
    status: 200,
    headers: {
      "Content-Type": kind.contentType,
      "Cache-Control": "public, max-age=86400",
    },
  });
}

export async function previewAnnounce(env) {
  const draft = await loadAnnounceDraft(env);
  validateAnnounceContent(draft);
  const messages = buildAnnounceMessages(env, draft);
  const urls = announceAssetUrls(env, draft);
  return {
    ok: true,
    dryRun: true,
    order: draft.imageId ? "image_then_text" : "text_only",
    text: String(draft.text || "").trim(),
    imageUrl: urls.originalContentUrl || null,
    previewImageUrl: urls.previewImageUrl || null,
    previewPath: announceAssetPaths(draft).previewPath || null,
    messageCount: messages.length,
    pushCalls: 0,
    tested: Boolean(draft.testSentAt && draft.testSentFingerprint === draftFingerprint(draft)),
  };
}

async function pushDraftToGroup(env, draft, group, now) {
  validateAnnounceContent(draft);
  const quota = await assertAnnounceQuota(env, group);
  const messages = buildAnnounceMessages(env, draft);
  const line = await pushMessage(env, group.id, messages);
  return {
    ok: true,
    dryRun: false,
    groupKey: group.key,
    groupName: group.name,
    order: draft.imageId ? "image_then_text" : "text_only",
    messageCount: messages.length,
    pushCalls: 1,
    estimatedCost: quota.estimatedCost,
    memberCount: quota.memberCount,
    sentAt: now.toISOString(),
    sentMessages: line?.sentMessages || [],
  };
}

export async function pushAnnounceTest(env, now = new Date()) {
  const draft = await loadAnnounceDraft(env);
  const group = groupByKey("test");
  const result = await pushDraftToGroup(env, draft, group, now);
  const next = await saveAnnounceDraft(env, {
    ...draft,
    testSentAt: now.toISOString(),
    testSentFingerprint: draftFingerprint(draft),
  });
  return { ...result, draft: publicDraft(env, next) };
}

export async function pushAnnounceFormal(env, { confirmFormal } = {}, now = new Date()) {
  if (!confirmFormal) {
    throw new HttpError(400, "要推正式群，請先勾選「我確認要發到正式群」");
  }
  const draft = await loadAnnounceDraft(env);
  const group = groupByKey("formal");
  requireTestBeforeFormal(draft, group);
  const result = await pushDraftToGroup(env, draft, group, now);
  return { ...result, draft: publicDraft(env, draft) };
}

export async function scheduleAnnounce(env, body, now = new Date()) {
  const group = resolveGroupKey(body?.groupKey || body?.groupId);
  if (!group) throw new HttpError(400, "請選擇測試群或正式群");
  const sendAt = taipeiLocalToUtcIso(body?.sendAtTaipei);
  if (!sendAt) throw new HttpError(400, "請選擇排程時間（台北時間）");
  if (Date.parse(sendAt) <= now.getTime() + 30_000) {
    throw new HttpError(400, "排程時間要晚於現在，請選之後的時間");
  }
  const draft = await loadAnnounceDraft(env);
  validateAnnounceContent(draft);
  if (group.key === "formal") {
    if (!body?.confirmFormal) {
      throw new HttpError(400, "排到正式群前，請先勾選確認");
    }
    requireTestBeforeFormal(draft, group);
  }
  await assertAnnounceQuota(env, group);
  const jobs = await listAnnounceJobs(env, 100);
  const pending = jobs.filter((j) => j.status === "scheduled").length;
  if (pending >= ANNOUNCE_JOB_LIMIT) {
    throw new HttpError(400, "排程太多了，請先取消不需要的再新增");
  }
  const job = {
    id: newAnnounceId(),
    status: "scheduled",
    groupKey: group.key,
    groupName: group.name,
    sendAt,
    sendAtTaipei: formatTaipeiDateTime(sendAt),
    text: String(draft.text || "").trim(),
    imageId: draft.imageId || "",
    hasPreview: Boolean(draft.hasPreview),
    fingerprint: draftFingerprint(draft),
    confirmFormal: group.key === "formal",
    createdAt: now.toISOString(),
    sentAt: null,
    lastError: null,
  };
  await saveAnnounceJob(env, job);
  return job;
}

export async function cancelAnnounceJob(env, id) {
  const job = await loadAnnounceJob(env, id);
  if (!job) throw new HttpError(404, "找不到這筆排程");
  if (job.status !== "scheduled") {
    throw new HttpError(400, "這筆已經送出或取消，不能再改");
  }
  const next = { ...job, status: "cancelled", cancelledAt: new Date().toISOString() };
  await saveAnnounceJob(env, next);
  return next;
}

export async function runDueAnnouncements(env, now = new Date()) {
  if (!env?.SESSIONS_KV) return { ok: true, ran: 0, results: [] };
  const jobs = await listAnnounceJobs(env, 100);
  const due = jobs.filter((j) => j.status === "scheduled" && Date.parse(j.sendAt) <= now.getTime());
  const results = [];
  for (const job of due) {
    const group = groupByKey(job.groupKey);
    if (!group) {
      const failed = { ...job, status: "failed", lastError: "群組設定不正確" };
      await saveAnnounceJob(env, failed);
      results.push({ id: job.id, ok: false, error: failed.lastError });
      continue;
    }
    const sending = { ...job, status: "sending" };
    await saveAnnounceJob(env, sending);
    try {
      const draft = {
        text: job.text,
        imageId: job.imageId,
        hasPreview: job.hasPreview,
      };
      validateAnnounceContent(draft);
      if (group.key === "formal" && !job.confirmFormal) {
        throw new HttpError(400, "正式群排程缺少確認");
      }
      await assertAnnounceQuota(env, group);
      const messages = buildAnnounceMessages(env, draft);
      await pushMessage(env, group.id, messages);
      const sent = {
        ...sending,
        status: "sent",
        sentAt: now.toISOString(),
        lastError: null,
      };
      await saveAnnounceJob(env, sent);
      results.push({ id: job.id, ok: true, groupName: group.name });
    } catch (e) {
      const failed = {
        ...sending,
        status: "failed",
        lastError: String(e.message || e).slice(0, 200),
      };
      await saveAnnounceJob(env, failed);
      results.push({ id: job.id, ok: false, error: failed.lastError });
    }
  }
  return { ok: true, ran: results.length, results };
}

export function publicDraft(env, draft) {
  const urls = announceAssetUrls(env, draft);
  const paths = announceAssetPaths(draft);
  return {
    text: draft.text || "",
    hasImage: Boolean(draft.imageId),
    imageUrl: urls.originalContentUrl || "",
    previewImageUrl: urls.previewImageUrl || "",
    previewPath: paths.previewPath || "",
    originalBytes: draft.originalBytes || 0,
    previewBytes: draft.previewBytes || 0,
    testSentAt: draft.testSentAt || null,
    testSentTaipei: draft.testSentAt ? formatTaipeiDateTime(draft.testSentAt) : "",
    testedCurrent: Boolean(draft.testSentAt && draft.testSentFingerprint === draftFingerprint(draft)),
    updatedAt: draft.updatedAt || null,
  };
}

export function announceConsoleState(env, draft, jobs, quota = null) {
  return {
    groups: [
      { key: "test", name: "測試群", hint: "先在這裡試發，確認沒問題再發正式群" },
      { key: "formal", name: "正式群", hint: "協會正式 LINE 群，發出後大家都會看到" },
    ],
    quota,
    draft: publicDraft(env, draft),
    jobs: (jobs || []).map((j) => ({
      id: j.id,
      status: j.status,
      statusLabel: jobStatusLabel(j.status),
      groupName: j.groupName || groupByKey(j.groupKey)?.name || "未命名群組",
      sendAtTaipei: j.sendAtTaipei || formatTaipeiDateTime(j.sendAt),
      textPreview: String(j.text || "").slice(0, 40),
      hasImage: Boolean(j.imageId),
      lastError: j.lastError || "",
    })),
    lockedPushes: {
      note: "今晚／明晚既有活動推播仍走原本路徑，這頁不會改那些圖卡。",
    },
  };
}

function jobStatusLabel(status) {
  if (status === "scheduled") return "已排程";
  if (status === "sending") return "發送中";
  if (status === "sent") return "已送出";
  if (status === "cancelled") return "已取消";
  if (status === "failed") return "沒送成功";
  return "處理中";
}

export { FORMAL_GROUP_ID, TEST_GROUP_ID, loadAnnounceQuotaBoard };
