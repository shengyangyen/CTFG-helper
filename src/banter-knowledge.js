/**
 * 協會知識庫（FAQ／事實）＋允許參考 URL 白名單。
 * FAQ：KV `banter:faq`；URL 白名單：`banter:config.allowedReferenceUrls`。
 * 第一版：命中 FAQ 注入 context；白名單 URL 注入清單＋可選簡易抓頁（失敗則 stub）。
 */

import { associationJudgmentBlock } from "./banter-policy.js";
import { loadBanterConfig } from "./banter-store.js";

export const BANTER_FAQ_KEY = "banter:faq";
export const MAX_FAQ_ITEMS = 200;
export const MAX_FAQ_MATCHES = 5;
export const MAX_REF_URLS = 50;
export const FETCH_SNIPPET_CHARS = 1200;
export const FETCH_TIMEOUT_MS = 4000;

/** 程式預設補強（缺則寫入 KV；幹部可再改） */
export const POLICY_FAQ_SEEDS = [
  {
    id: "r1-31",
    keywords: "最美,最美麗,最帥,最可愛,調侃理事長,美麗的理事長",
    question: "最美麗的理事長是誰？",
    answer:
      "外貌／性別玩笑：不要把現任理事長楊嚴昇當成「最美」預設答案。請從歷任（趙祺翔、陳韋安、徐鳳美、張玉蘭）依語意合理挑一人調侃——「最美／最可愛」優先徐鳳美或張玉蘭；「最帥」可挑男性歷任。正式問「現任理事長是誰」才答楊嚴昇。勿人身攻擊或編造屆次。",
    category: "人事",
    enabled: true,
  },
];

/** 若 KV 尚無政策種子 FAQ，補上後回傳完整列表 */
export async function ensurePolicyFaqItems(env) {
  const items = await loadFaqItems(env);
  const have = new Set(items.map((x) => x.id));
  let changed = false;
  for (const seed of POLICY_FAQ_SEEDS) {
    if (have.has(seed.id)) continue;
    const n = normalizeFaqItem(seed, { id: seed.id });
    if (n) {
      items.push(n);
      changed = true;
    }
  }
  if (changed) await saveFaqItems(env, items);
  return items;
}

export function normalizeFaqItem(raw, { id } = {}) {
  const keywords = String(raw?.keywords ?? "")
    .split(/[,，、|]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
  const question = String(raw?.question ?? "").trim().slice(0, 200);
  const answer = String(raw?.answer ?? "").trim().slice(0, 2000);
  const category = String(raw?.category ?? "一般").trim().slice(0, 40) || "一般";
  const enabled = raw?.enabled !== false && raw?.enabled !== "false";
  if (!answer) return null;
  if (!keywords.length && !question) return null;
  return {
    id: id || raw?.id || crypto.randomUUID().slice(0, 10),
    keywords,
    question,
    answer,
    category,
    enabled,
    updatedAt: raw?.updatedAt || new Date().toISOString(),
  };
}

export async function loadFaqItems(env) {
  if (!env?.SESSIONS_KV) return [];
  try {
    const raw = await env.SESSIONS_KV.get(BANTER_FAQ_KEY, { type: "json" });
    if (!Array.isArray(raw)) return [];
    return raw.map((x) => normalizeFaqItem(x, { id: x?.id })).filter(Boolean);
  } catch (e) {
    console.error("讀 FAQ 失敗", e.message);
    return [];
  }
}

export async function saveFaqItems(env, items) {
  const list = (Array.isArray(items) ? items : [])
    .map((x) => normalizeFaqItem(x, { id: x?.id }))
    .filter(Boolean)
    .slice(0, MAX_FAQ_ITEMS);
  await env.SESSIONS_KV.put(BANTER_FAQ_KEY, JSON.stringify(list));
  return list;
}

export function normalizeReferenceUrl(u) {
  const s = String(u || "").trim();
  if (!s) return null;
  if (!/^https:\/\/[^\s<>"]+$/i.test(s)) return null;
  return s.replace(/\/+$/, "") === "https:" ? null : s;
}

export function normalizeReferenceUrls(list) {
  const out = [];
  const seen = new Set();
  for (const u of Array.isArray(list) ? list : []) {
    const n = normalizeReferenceUrl(u);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
    if (out.length >= MAX_REF_URLS) break;
  }
  return out;
}

/** allowlist entry may be exact URL or prefix (…/ 結尾視為前綴). */
export function isUrlAllowed(url, allowlist) {
  const u = normalizeReferenceUrl(url);
  if (!u || !allowlist?.length) return false;
  return allowlist.some((allowed) => {
    const a = String(allowed);
    if (a.endsWith("/")) return u === a.slice(0, -1) || u.startsWith(a) || `${u}/`.startsWith(a);
    return u === a || u.startsWith(`${a}/`);
  });
}

/**
 * 簡易關鍵字／問題比對：問題全文或任一關鍵字出現在使用者訊息中。
 */
export function matchFaqItems(question, items, limit = MAX_FAQ_MATCHES) {
  const q = String(question || "").toLowerCase();
  if (!q) return [];
  const scored = [];
  for (const item of items || []) {
    if (!item?.enabled) continue;
    let score = 0;
    const qn = String(item.question || "").toLowerCase();
    if (qn && (q.includes(qn) || qn.includes(q))) score += 5;
    for (const kw of item.keywords || []) {
      const k = kw.toLowerCase();
      if (k && q.includes(k)) score += Math.min(3, k.length > 1 ? 2 : 1);
    }
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || String(a.item.id).localeCompare(String(b.item.id)));
  return scored.slice(0, limit).map((x) => x.item);
}

export function formatFaqContext(matches) {
  if (!matches?.length) return "（本次問題未命中啟用中的 FAQ）";
  return matches
    .map((m, i) => {
      const head = m.question || (m.keywords || []).join("、") || `條目 ${i + 1}`;
      const cat = m.category ? `［${m.category}］` : "";
      return `${i + 1}. ${cat}${head}\n標準答：${m.answer}`;
    })
    .join("\n\n");
}

export function formatReferenceUrlList(urls) {
  if (!urls?.length) return "（尚未設定允許參考的網址；禁止引用外部網頁）";
  return urls.map((u, i) => `${i + 1}. ${u}`).join("\n");
}

function stripHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 簡易抓頁：僅白名單 URL；失敗回 stub 說明（不阻斷回答）。
 */
export async function fetchAllowedSnippets(urls, allowlist, { enabled = true } = {}) {
  const allowed = normalizeReferenceUrls(allowlist);
  const targets = (Array.isArray(urls) ? urls : [])
    .map(normalizeReferenceUrl)
    .filter((u) => u && isUrlAllowed(u, allowed))
    .slice(0, 3);
  if (!targets.length) return [];
  if (!enabled) {
    return targets.map((url) => ({
      url,
      ok: false,
      stub: true,
      text: "（即時抓頁未啟用；僅可把此網址當允許來源標示，勿編造頁面內容）",
    }));
  }
  return Promise.all(
    targets.map(async (url) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: "GET",
          redirect: "follow",
          signal: ctrl.signal,
          headers: { Accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
        });
        if (!res.ok) {
          return { url, ok: false, stub: true, text: `（抓取失敗 HTTP ${res.status}；勿編造內容）` };
        }
        const ct = res.headers.get("content-type") || "";
        if (!/text\/(html|plain)|application\/xhtml/i.test(ct)) {
          return { url, ok: false, stub: true, text: "（非文字頁面，略過內容）" };
        }
        const raw = (await res.text()).slice(0, 80_000);
        const text = stripHtml(raw).slice(0, FETCH_SNIPPET_CHARS);
        return {
          url,
          ok: Boolean(text),
          stub: !text,
          text: text || "（頁面無可用文字）",
        };
      } catch (e) {
        return {
          url,
          ok: false,
          stub: true,
          text: `（抓取失敗：${String(e.message || e).slice(0, 80)}；勿編造內容）`,
        };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}

/** 從使用者問題裡抓 https URL，且必須在白名單。 */
export function extractAllowedUrlsFromQuestion(question, allowlist) {
  const found = String(question || "").match(/https:\/\/[^\s<>"']+/gi) || [];
  return normalizeReferenceUrls(found).filter((u) => isUrlAllowed(u, allowlist));
}

export function formatSnippetContext(snippets) {
  if (!snippets?.length) return "";
  return snippets
    .map((s, i) => `${i + 1}. 來源 ${s.url}\n${s.text}`)
    .join("\n\n");
}

/**
 * 組 banter 用的知識區塊（FAQ 命中＋白名單＋可選抓頁）。
 */
export async function buildKnowledgeContext(env, question, { fetchPages = true, config = null } = {}) {
  const cfg = config || (await loadBanterConfig(env));
  const allowUrls = normalizeReferenceUrls(cfg.allowedReferenceUrls || []);
  const faqAll = await loadFaqItems(env);
  const matches = matchFaqItems(question, faqAll);
  const mentioned = extractAllowedUrlsFromQuestion(question, allowUrls);
  // 若問題沒貼 URL，不主動抓整站；只注入清單（閒聊路徑零抓頁）
  const snippets = mentioned.length
    ? await fetchAllowedSnippets(mentioned, allowUrls, { enabled: fetchPages })
    : [];

  // 無命中 FAQ 且無貼 URL：縮短白名單提示，少佔 prompt／模型時間
  const slim = !matches.length && !mentioned.length;
  const allowBlock = slim
    ? `【允許參考的網站白名單】已設定 ${allowUrls.length} 個 https 來源；禁止引用未列白名單網址，勿編造頁面內容。`
    : ["【允許參考的網站白名單（禁止引用未列出的網址）】", formatReferenceUrlList(allowUrls)].join("\n");

  return {
    faqMatches: matches,
    allowedReferenceUrls: allowUrls,
    snippets,
    block: [
      associationJudgmentBlock(),
      "",
      "【協會 FAQ／事實（以下為命中條目；請用自己的話講清楚，可合理加深／舉例，但核心事實勿歪曲；未列出的人事／金額／個資不要發明）】",
      formatFaqContext(matches),
      "",
      allowBlock,
      snippets.length ? `\n【白名單頁面摘錄】\n${formatSnippetContext(snippets)}` : "",
      "",
      "規則：只准使用以上 FAQ、白名單來源、人事判斷區塊與公開活動摘要；可依課名適度做行銷推測但須標明「細節以當場公告為準」；禁止捏造金額／個資／未列白名單網址。不知就說不知並請找幹部。只輸出純文字。",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
