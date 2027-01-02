/**
 * 發公告前的額度／人數檢查。
 * 算法：LINE 按收件人數計則。同一次 push 就算同時帶圖卡和文字，也只按「人數 × 這次 push 次數」估。
 * 目前每次發送都是 1 次 push，所以預估扣額 = 目標群人數。
 */

import { HttpError } from "./line.js";
import { readAllowedGroupMemberCount } from "./line-group-members.js";
import { readLineQuota } from "./line-quota.js";
import { groupByKey } from "./operator-groups.js";

export const ANNOUNCE_PUSH_CALLS = 1;
export const QUOTA_ALGORITHM =
  "LINE 按收件人數計則。同一次送出就算同時帶圖卡和文字，也只按人數算一次。預估扣額 = 目標群人數 × 這次 push 次數（目前每次都是 1 次）。";

export function estimateAnnounceCost(memberCount, pushCalls = ANNOUNCE_PUSH_CALLS) {
  const n = Number(memberCount);
  const calls = Number(pushCalls);
  if (!Number.isInteger(n) || n < 0 || !Number.isInteger(calls) || calls < 1) return null;
  return n * calls;
}

function groupPlan(group, members, quota) {
  const name = group.name;
  if (!members?.ok || !Number.isInteger(members.count)) {
    const quotaPart = quota?.ok ? "" : "現在讀不到本月 LINE 剩餘額度，也";
    return {
      key: group.key,
      name,
      membersReadable: false,
      memberCount: null,
      estimatedCost: null,
      canSend: false,
      blockReason: `${quotaPart}讀不到「${name}」人數，先不要發送。請稍後再整理一次，或找會處理系統的人幫忙。`,
    };
  }
  const estimatedCost = estimateAnnounceCost(members.count, ANNOUNCE_PUSH_CALLS);
  if (!quota?.ok) {
    return {
      key: group.key,
      name,
      membersReadable: true,
      memberCount: members.count,
      estimatedCost,
      canSend: false,
      blockReason: "現在讀不到本月 LINE 剩餘額度，先不要發送。請稍後再整理一次，或找會處理系統的人幫忙。",
    };
  }
  if (quota.unlimited) {
    return {
      key: group.key,
      name,
      membersReadable: true,
      memberCount: members.count,
      estimatedCost,
      canSend: true,
      blockReason: "",
    };
  }
  if (!Number.isInteger(quota.remaining)) {
    return {
      key: group.key,
      name,
      membersReadable: true,
      memberCount: members.count,
      estimatedCost,
      canSend: false,
      blockReason: "現在讀不到本月 LINE 剩餘額度，先不要發送。請稍後再整理一次，或找會處理系統的人幫忙。",
    };
  }
  if (quota.remaining < estimatedCost) {
    return {
      key: group.key,
      name,
      membersReadable: true,
      memberCount: members.count,
      estimatedCost,
      canSend: false,
      blockReason: `本月 LINE 剩餘額度是 ${quota.remaining} 則，「${name}」有 ${members.count} 人，這次預估要扣 ${estimatedCost} 則（${members.count} 人 × ${ANNOUNCE_PUSH_CALLS} 次），不夠，所以擋住了。等額度夠了再發。`,
    };
  }
  return {
    key: group.key,
    name,
    membersReadable: true,
    memberCount: members.count,
    estimatedCost,
    canSend: true,
    blockReason: "",
  };
}

export async function loadAnnounceQuotaBoard(env) {
  const testGroup = groupByKey("test");
  const formalGroup = groupByKey("formal");
  const [quota, testMembers, formalMembers] = await Promise.all([
    readLineQuota(env),
    readAllowedGroupMemberCount(env, testGroup.id),
    readAllowedGroupMemberCount(env, formalGroup.id),
  ]);
  const test = groupPlan(testGroup, testMembers, quota);
  const formal = groupPlan(formalGroup, formalMembers, quota);
  return {
    algorithm: QUOTA_ALGORITHM,
    pushCalls: ANNOUNCE_PUSH_CALLS,
    quotaReadable: Boolean(quota.ok),
    remaining: quota.ok && !quota.unlimited ? quota.remaining : null,
    unlimited: Boolean(quota.ok && quota.unlimited),
    quotaLimit: quota.ok ? quota.value : null,
    quotaUsed: quota.ok ? quota.totalUsage : null,
    quotaError: quota.ok ? "" : (quota.error || "現在讀不到本月 LINE 剩餘額度"),
    test,
    formal,
  };
}

export async function assertAnnounceQuota(env, group) {
  const board = await loadAnnounceQuotaBoard(env);
  const plan = board[group.key];
  if (!plan?.canSend) {
    throw new HttpError(400, plan?.blockReason || "現在讀不到額度或人數，先不要發送。");
  }
  return plan;
}
