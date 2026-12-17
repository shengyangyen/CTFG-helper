import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHANNELS,
  DEFAULT_BUDGET_YEAR,
  PBKDF2_ITERATIONS,
  SYSTEM_CUTOFF,
  TXN_STATUS,
  assertPassword,
  budgetProgress,
  countsTowardTotal,
  createUserRecord,
  hashPassword,
  isCorrectionTxn,
  isHistoricalTxn,
  matchLineToTxn,
  hasBankBalance,
  normalizeBook,
  normalizeDue,
  normalizeImportBatch,
  normalizeImportLine,
  normalizeTxnInput,
  parseOptionalMoney,
  pickReconBook,
  seedAccounts2027,
  setUserPassword,
  verifyUserPassword,
} from "../src/accounting-store.js";

describe("assertPassword", () => {
  it("allows short non-empty passwords", () => {
    assert.doesNotThrow(() => assertPassword("a"));
    assert.doesNotThrow(() => assertPassword("1234567"));
  });
  it("rejects empty string and non-strings", () => {
    assert.throws(() => assertPassword(""), /密碼不可為空/);
    assert.throws(() => assertPassword(null), /密碼不可為空/);
    assert.throws(() => assertPassword(undefined), /密碼不可為空/);
  });
});

describe("hashPassword PBKDF2", () => {
  it("uses Workers-safe iteration count", () => {
    assert.ok(PBKDF2_ITERATIONS <= 100000);
    assert.ok(PBKDF2_ITERATIONS >= 60000);
  });
  it("hashes and verifies", async () => {
    const user = await createUserRecord({
      username: "t",
      password: "x",
      displayName: "t",
      roles: ["admin"],
    });
    assert.equal(user.passwordHash.length, 64);
    assert.equal(await verifyUserPassword(user, "x"), true);
    assert.equal(await verifyUserPassword(user, "y"), false);
    const again = await hashPassword("x", user.salt);
    assert.equal(again, user.passwordHash);
  });
  it("setUserPassword rotates salt and verifies new password", async () => {
    const user = await createUserRecord({
      username: "t2",
      password: "old",
      displayName: "t2",
      roles: ["admin"],
    });
    const updated = await setUserPassword(user, "new");
    assert.notEqual(updated.salt, user.salt);
    assert.equal(await verifyUserPassword(updated, "new"), true);
    assert.equal(await verifyUserPassword(updated, "old"), false);
  });
});

describe("accounting seed 2027", () => {
  it("maps PDF general budget totals", () => {
    const accounts = seedAccounts2027();
    const income = accounts.filter((a) => a.kind === "income");
    const expense = accounts.filter((a) => a.kind === "expense");
    const sum = (xs) => xs.reduce((s, a) => s + a.budgetAmount, 0);
    assert.equal(sum(income), 151900);
    assert.equal(sum(expense), 150648);
    assert.ok(income.some((a) => a.name.includes("常年會費－一般")));
    assert.ok(expense.some((a) => a.moiCategory === "業務費"));
  });
});

describe("txn rules", () => {
  it("only appropriated/paid count toward total", () => {
    assert.equal(countsTowardTotal(TXN_STATUS.pending), false);
    assert.equal(countsTowardTotal(TXN_STATUS.rejected), false);
    assert.equal(countsTowardTotal(TXN_STATUS.appropriated), true);
    assert.equal(countsTowardTotal(TXN_STATUS.paid), true);
  });

  it("requires party+channel for income", () => {
    assert.throws(
      () => normalizeTxnInput({ type: "income", accountId: "a1", amount: 100 }),
      /管道/,
    );
    assert.throws(
      () =>
        normalizeTxnInput({
          type: "income",
          accountId: "a1",
          amount: 100,
          channel: CHANNELS.cash,
        }),
      /對象/,
    );
    const t = normalizeTxnInput({
      type: "income",
      accountId: "a1",
      amount: 100,
      channel: CHANNELS.transfer,
      partyName: "王小明",
      partyType: "member",
    });
    assert.equal(t.partyName, "王小明");
    assert.equal(t.channel, "transfer");
  });

  it("reserves correction flag", () => {
    const t = normalizeTxnInput({
      type: "expense",
      accountId: "e1",
      amount: 500,
      purchaseItem: "漏登網域",
      isCorrection: true,
      correctionNote: "銀行有出、系統無",
    });
    assert.equal(t.isCorrection, true);
    assert.equal(t.correctionNote, "銀行有出、系統無");
    assert.equal(isCorrectionTxn(t), true);
  });

  it("marks pre-cutoff as historical", () => {
    assert.equal(isHistoricalTxn({ effectiveAt: "2026-12-31" }), true);
    assert.equal(isHistoricalTxn({ effectiveAt: SYSTEM_CUTOFF }), false);
    assert.equal(isHistoricalTxn({ isOpeningBalance: true, effectiveAt: "2027-06-01" }), true);
  });
});

describe("dues + import skeleton", () => {
  it("flags investigate when received != expected", () => {
    const d = normalizeDue({
      memberName: "測試",
      expectedAmount: 2500,
      receivedAmount: 2000,
    });
    assert.equal(d.diff, 500);
    assert.equal(d.status, "investigate");
  });

  it("import batch defaults to pending parse", () => {
    const b = normalizeImportBatch({ source: "bank", filename: "x.csv" });
    assert.equal(b.parseStatus, "pending");
    assert.equal(b.source, "bank");
    const line = normalizeImportLine({ batchId: b.id, amount: 100, txnDate: "2026-11-01", description: "轉入" });
    assert.equal(line.status, "unmatched");
    assert.ok(line.raw);
  });

  it("match line to correction txn", () => {
    const line = normalizeImportLine({ batchId: "b1", amount: 336, description: "網域" });
    const txn = normalizeTxnInput({
      type: "expense",
      accountId: "e",
      amount: 336,
      isCorrection: true,
      correctionNote: "補登",
    });
    const { line: L, txn: T } = matchLineToTxn(line, txn);
    assert.equal(L.status, "matched");
    assert.equal(L.matchedTxnId, txn.id);
    assert.equal(T.matchId, line.id);
  });
});

describe("recon book bank balance", () => {
  it("parseOptionalMoney leaves empty as null (no fake 0)", () => {
    assert.equal(parseOptionalMoney(""), null);
    assert.equal(parseOptionalMoney(null), null);
    assert.equal(parseOptionalMoney(undefined), null);
    assert.equal(parseOptionalMoney("0"), 0);
    assert.equal(parseOptionalMoney("1234.6"), 1235);
  });
  it("normalizeBook does not invent bankBalance", () => {
    const b = normalizeBook({ asOfDate: "2026-12-31", locked: false });
    assert.equal(b.bankBalance, null);
    assert.equal(b.cashBalance, null);
    assert.equal(hasBankBalance(b), false);
  });
  it("pickReconBook prefers locked", () => {
    const a = normalizeBook({ asOfDate: "2026-01-01", bankBalance: 1 });
    const locked = normalizeBook({ asOfDate: "2026-12-31", bankBalance: 99, locked: true });
    assert.equal(pickReconBook([a, locked]).bankBalance, 99);
    assert.equal(hasBankBalance(locked), true);
  });
});

describe("budget progress", () => {
  it("skips opening balance from year actual", () => {
    const accounts = seedAccounts2027().slice(0, 1);
    const acc = accounts[0];
    const txns = [
      normalizeTxnInput({
        type: "income",
        accountId: acc.id,
        amount: 1000,
        channel: "cash",
        partyName: "開帳",
        isOpeningBalance: true,
        status: TXN_STATUS.paid,
      }),
      normalizeTxnInput({
        type: "income",
        accountId: acc.id,
        amount: 500,
        channel: "cash",
        partyName: "新收",
        status: TXN_STATUS.paid,
      }),
    ];
    // force year
    txns.forEach((t) => {
      t.year = DEFAULT_BUDGET_YEAR;
    });
    const p = budgetProgress(accounts, txns);
    const row = p.rows.find((r) => r.id === acc.id);
    assert.equal(row.actual, 500);
  });
});
