import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, can } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";

// What a Cashier may do on a bill without asking (set by the Owner in Settings). Beyond it the Owner approves the bill
// with their own password at the counter.

export type CashierRules = {
  /** Largest bill discount in percent; null = no limit. */
  maxDiscountPct: number | null;
  /** May add items that are not in the product list. */
  customItems: boolean;
};

export const CASHIER_RULES_KEY = "cashier_rules";
const DEFAULT_RULES: CashierRules = { maxDiscountPct: null, customItems: true };

export function getCashierRules(db: DB): CashierRules {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(CASHIER_RULES_KEY) as { value: string } | undefined;
  if (!row) return DEFAULT_RULES;
  return { ...DEFAULT_RULES, ...(JSON.parse(row.value) as Partial<CashierRules>) };
}

export function setCashierRules(db: DB, actor: Actor, rules: CashierRules) {
  assertCan(actor.role, "settings.manage");
  const pct = rules.maxDiscountPct;
  if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) throw new UserError("Discount ki had 0 se 100 tak likhein.");
  const before = getCashierRules(db);
  const after: CashierRules = { maxDiscountPct: pct === null ? null : Math.round(pct * 100) / 100, customItems: !!rules.customItems };
  db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .run(CASHIER_RULES_KEY, JSON.stringify(after), nowIso());
  audit(db, { userId: actor.id, action: "settings.cashier_rules", before, after });
}

/** The rules that apply to this login; null when it needs no approval (the Owner). */
export function rulesFor(db: DB, actor: Actor): CashierRules | null {
  return can(actor.role, "sale.approve") ? null : getCashierRules(db);
}
