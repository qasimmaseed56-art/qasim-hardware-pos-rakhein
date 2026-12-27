import type { DB } from "../db";
import { audit, nextCounter } from "../db";
import { assertCan } from "../permissions";
import { localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { assertDayOpen } from "./daylock";
import { round3 } from "./products";
import { completeSale, PAYMENT_METHODS, type PaymentMethod, type SaleInput, type SaleResult } from "./sales";
import type { Section } from "../sections";

// SRS FR-28 / FR-29: customer return and exchange, always against the original bill.

export type ReturnInput = {
  saleId: number;
  items: { saleItemId: number; quantity: number }[];
  reason: string;
  refundMethod?: PaymentMethod;     // how money is paid back (default cash)
};

export type ReturnResult = {
  returnId: number; returnNo: string; total: number; udhaarAdjusted: number; refund: number;
};

type SaleRow = { id: number; bill_no: string; status: string; customer_id: number; subtotal: number; total: number; credit_amount: number; credit_paid: number };
type ItemRow = { id: number; product_id: number; product_name: string; unit: string; quantity: number; line_total: number; cost_price: number };

/** What can still be returned from a bill: sold quantity minus everything returned before. */
export function returnableItems(db: DB, actor: Actor, saleId: number) {
  assertCan(actor.role, "sale.return");
  const sale = db.prepare("SELECT id, bill_no, status, customer_id, subtotal, total, credit_amount, credit_paid FROM sales WHERE id = ?").get(saleId) as SaleRow | undefined;
  if (!sale) throw new UserError("Bill nahi mila.");
  const items = db.prepare(
    `SELECT i.id, i.product_id, i.product_name, i.unit, i.quantity, i.line_total, i.cost_price,
            (SELECT p.is_custom FROM products p WHERE p.id = i.product_id) AS is_custom,
            COALESCE((SELECT SUM(ri.quantity) FROM customer_return_items ri WHERE ri.sale_item_id = i.id), 0) AS returned,
            COALESCE((SELECT SUM(ri.line_total) FROM customer_return_items ri WHERE ri.sale_item_id = i.id), 0) AS returned_value
     FROM sale_items i WHERE i.sale_id = ? ORDER BY i.id`,
  ).all(saleId) as (ItemRow & { is_custom: number; returned: number; returned_value: number })[];
  const values = lineValues(sale, items);
  return {
    sale,
    items: items.map((i) => ({
      ...i,
      returnable: round3(i.quantity - i.returned),
      lineValue: values.get(i.id) ?? 0,
      // Price per unit the customer really paid: the bill's discount is shared over all items.
      unitValue: i.quantity > 0 ? (values.get(i.id) ?? 0) / i.quantity : 0,
    })),
  };
}

/**
 * What the customer really paid for each line: the bill discount is shared over the lines,
 * in whole rupees where possible (shop staff count notes, not paisa). The lines always add up
 * exactly to the bill total.
 */
function lineValues(sale: Pick<SaleRow, "subtotal" | "total">, items: Pick<ItemRow, "id" | "line_total">[]): Map<number, number> {
  const out = new Map<number, number>();
  if (sale.subtotal <= 0 || !items.length) { items.forEach((i) => out.set(i.id, 0)); return out; }
  const exact = items.map((i) => ({ id: i.id, x: (i.line_total * sale.total) / sale.subtotal }));
  for (const e of exact) out.set(e.id, Math.floor(e.x / 100) * 100);
  let left = sale.total - [...out.values()].reduce((a, b) => a + b, 0);
  // Hand out the remaining rupees to the lines that lost the most to rounding.
  const order = [...exact].sort((a, b) => (b.x - out.get(b.id)!) - (a.x - out.get(a.id)!));
  for (const e of order) {
    if (left < 100) break;
    out.set(e.id, out.get(e.id)! + 100);
    left -= 100;
  }
  if (left > 0) out.set(order[0].id, out.get(order[0].id)! + left); // paisa only when the bill itself has paisa
  return out;
}

export function createReturn(db: DB, actor: Actor, input: ReturnInput): ReturnResult {
  assertCan(actor.role, "sale.return");
  if (!input.reason?.trim()) throw new UserError("Wapsi ki wajah likhna zaroori hai.");
  const method = input.refundMethod ?? "cash";
  if (!PAYMENT_METHODS.includes(method)) throw new UserError("Payment method sahi nahi hai.");
  const wanted = (input.items ?? []).filter((i) => i.quantity !== 0);
  if (!wanted.length) throw new UserError("Wapsi ke liye koi cheez nahi chuni.");

  return db.transaction((): ReturnResult => {
    assertDayOpen(db);
    const { sale, items } = returnableItems(db, actor, input.saleId);
    if (sale.status !== "completed") throw new UserError("Cancel shuda bill par wapsi nahi ho sakti.");
    const byId = new Map(items.map((i) => [i.id, i]));
    const now = nowIso();
    const today = localDate();

    // The same bill line may be sent more than once (double tap, two rows on screen). Merge them
    // first, so the cap below is checked against the total asked for and nothing is returned twice.
    const merged = new Map<number, number>();
    for (const w of wanted) {
      if (!byId.has(w.saleItemId)) throw new UserError("Ye cheez is bill mein nahi hai.");
      if (!(w.quantity > 0) || !Number.isFinite(w.quantity)) throw new UserError("Quantity sahi nahi hai.");
      merged.set(w.saleItemId, round3((merged.get(w.saleItemId) ?? 0) + w.quantity));
    }

    const lines: { item: (typeof items)[number]; qty: number; value: number; cost: number }[] = [];
    for (const [saleItemId, qty] of merged) {
      const item = byId.get(saleItemId)!;
      if (qty > item.returnable + 1e-9) {
        throw new UserError(`${item.product_name}: zyada se zyada ${item.returnable} wapis ho sakte hain.`);
      }
      // Whole rupees per piece; the last piece of a line takes whatever value is left.
      const remaining = item.lineValue - item.returned_value;
      const isLast = Math.abs(qty - item.returnable) < 1e-9;
      const value = isLast ? remaining : Math.min(remaining, Math.round((item.lineValue * qty) / item.quantity / 100) * 100);
      lines.push({ item, qty, value, cost: Math.round(item.cost_price * qty) });
    }
    const total = lines.reduce((s, l) => s + l.value, 0);
    const costTotal = lines.reduce((s, l) => s + l.cost, 0);

    // Value first clears this bill's remaining udhaar, then the rest is paid back.
    const outstanding = sale.credit_amount - sale.credit_paid;
    const udhaarAdjusted = Math.min(outstanding, total);
    const refund = total - udhaarAdjusted;

    const returnNo = "RT-" + String(nextCounter(db, "customer_return")).padStart(6, "0");
    const returnId = Number(db.prepare(
      `INSERT INTO customer_returns(return_no, sale_id, customer_id, created_at, local_date, total, cost_total, udhaar_adjusted,
                                    refund_amount, refund_method, reason, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(returnNo, sale.id, sale.customer_id, now, today, total, costTotal, udhaarAdjusted, refund, refund > 0 ? method : null,
      input.reason.trim(), actor.id).lastInsertRowid);

    const insItem = db.prepare(
      `INSERT INTO customer_return_items(return_id, sale_item_id, product_id, product_name, unit, quantity, line_total, cost_total)
       VALUES (?,?,?,?,?,?,?,?)`,
    );
    for (const l of lines) {
      insItem.run(returnId, l.item.id, l.item.product_id, l.item.product_name, l.item.unit, l.qty, l.value, l.cost);
      if (l.item.is_custom) continue; // not in the product list, so there is no stock to put back
      const p = db.prepare("SELECT quantity FROM products WHERE id = ?").get(l.item.product_id) as { quantity: number };
      const balance = round3(p.quantity + l.qty);
      db.prepare("UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?").run(balance, now, l.item.product_id);
      db.prepare(
        `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
         VALUES (?,?, 'customer_return', ?, ?, ?, ?, ?)`,
      ).run(l.item.product_id, now, l.qty, balance, `${returnNo} / ${sale.bill_no}`, input.reason.trim(), actor.id);
    }
    if (udhaarAdjusted > 0) {
      db.prepare("UPDATE sales SET credit_paid = credit_paid + ? WHERE id = ?").run(udhaarAdjusted, sale.id);
    }
    if (refund > 0) {
      // A refund is money going out against the sale; reports and day closing already count these.
      db.prepare(
        `INSERT INTO payments(created_at, local_date, kind, direction, method, amount, sale_id, customer_id, user_id, notes)
         VALUES (?,?, 'sale_reversal', 'out', ?, ?, ?, ?, ?, ?)`,
      ).run(now, today, method, refund, sale.id, sale.customer_id, actor.id, `Return ${returnNo} (bill ${sale.bill_no})`);
    }
    audit(db, {
      userId: actor.id, action: "sale.return", target: `sale:${sale.id}`, reason: input.reason.trim(),
      after: { returnNo, total, udhaarAdjusted, refund, method, items: lines.map((l) => ({ product: l.item.product_name, qty: l.qty, value: l.value })) },
    });
    return { returnId, returnNo, total, udhaarAdjusted, refund };
  })();
}

/**
 * Exchange: the returned items and a new bill in one step. The return is paid back with
 * `refundMethod` and the new bill is paid with its own payments, so the drawer moves only by the difference.
 */
export function exchange(db: DB, actor: Actor, input: { ret: ReturnInput; sale: SaleInput }): { ret: ReturnResult; sale: SaleResult } {
  assertCan(actor.role, "sale.return");
  assertCan(actor.role, "sale.create");
  return db.transaction(() => {
    const original = db.prepare("SELECT customer_id, section FROM sales WHERE id = ?").get(input.ret.saleId) as { customer_id: number; section: Section } | undefined;
    if (!original) throw new UserError("Bill nahi mila.");
    const ret = createReturn(db, actor, input.ret);
    // The new bill belongs to the same section as the original one.
    const sale = completeSale(db, actor, { ...input.sale, section: original.section, customerId: input.sale.customerId ?? original.customer_id, offline: null });
    if (sale.duplicate) throw new UserError("Ye exchange pehle hi save ho chuka hai.");
    db.prepare("UPDATE customer_returns SET exchange_sale_id = ? WHERE id = ?").run(sale.saleId, ret.returnId);
    audit(db, { userId: actor.id, action: "sale.exchange", target: `sale:${input.ret.saleId}`, after: { returnNo: ret.returnNo, newBill: sale.billNo } });
    return { ret, sale };
  })();
}

export type ReturnView = {
  id: number; return_no: string; created_at: string; total: number; udhaar_adjusted: number; refund_amount: number;
  refund_method: string | null; reason: string; user_name: string; exchange_bill_no: string | null; exchange_sale_id: number | null;
  items: { product_name: string; unit: string; quantity: number; line_total: number }[];
};

export function listReturnsForSale(db: DB, actor: Actor, saleId: number): ReturnView[] {
  assertCan(actor.role, "sale.view");
  const rows = db.prepare(
    `SELECT r.id, r.return_no, r.created_at, r.total, r.udhaar_adjusted, r.refund_amount, r.refund_method, r.reason,
            u.name AS user_name, s.bill_no AS exchange_bill_no, r.exchange_sale_id
     FROM customer_returns r JOIN users u ON u.id = r.user_id LEFT JOIN sales s ON s.id = r.exchange_sale_id
     WHERE r.sale_id = ? ORDER BY r.id`,
  ).all(saleId) as Omit<ReturnView, "items">[];
  const items = db.prepare("SELECT product_name, unit, quantity, line_total FROM customer_return_items WHERE return_id = ? ORDER BY id");
  return rows.map((r) => ({ ...r, items: items.all(r.id) as ReturnView["items"] }));
}
