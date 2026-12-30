import { ACTIVITY, type ActivityGroup } from "../activity";
import type { DB } from "../db";
import { type LabelKey, methodLabel, type T } from "../i18n";
import { formatRs } from "../money";
import { assertCan } from "../permissions";
import { parseSection, SECTION_META } from "../sections";
import { addDays } from "../time";
import type { Actor } from "./actor";

// The record of who did what and when. Most lines come from audit_log; bills and logins have their own tables.

export const ACTIVITY_PAGE = 100;
export type ActivityFilter = {
  from?: string; to?: string;                 // shop dates, YYYY-MM-DD
  userId?: number; group?: ActivityGroup; important?: boolean;
  target?: string;                            // e.g. "product:12": only what happened to this one
  page?: number;
};
export type ActivityRow = {
  key: string; at: string; action: string; user: string | null;
  /** What it was done to, with a link when it can still be opened. */
  target: { text: string; href: string | null } | null;
  details: string[]; reason: string | null;
};
type Raw = {
  src: string; id: number; created_at: string; user_id: number | null; user_name: string | null;
  action: string; target: string | null; reason: string | null; before: string | null; after: string | null;
};

// Editing a bill cancels the old one inside the same step: that is one line, "edited", not a cancelled bill as well.
const SOURCE = `
  SELECT 'a' AS src, id, created_at, user_id, action, target, reason, before, after FROM audit_log a
   WHERE NOT (action = 'sale.cancel' AND EXISTS (SELECT 1 FROM audit_log e WHERE e.target = a.target AND e.action = 'sale.edit' AND e.id > a.id AND e.id <= a.id + 20))
  UNION ALL
  SELECT 's', s.id, s.created_at, s.user_id, 'sale.create', 'sale:' || s.id, NULL, NULL,
         json_object('customer', c.name, 'total', s.total, 'credit', s.credit_amount)
    FROM sales s JOIN customers c ON c.id = s.customer_id WHERE s.edited_from IS NULL
  UNION ALL
  SELECT 'l', id, created_at, user_id,
         CASE WHEN username LIKE '(pin)%' AND success = 0 THEN 'pin.fail' WHEN username LIKE '(approval)%' THEN 'approval.fail' WHEN username LIKE '(unlock)%' THEN 'unlock.fail'
              WHEN success = 1 THEN 'login.ok' WHEN blocked = 1 THEN 'login.locked' ELSE 'login.fail' END,
         NULL, NULL, NULL, CASE WHEN user_id IS NULL THEN json_object('username', username) END
    FROM login_attempts WHERE success = 0 OR username NOT LIKE '(approval)%'`;

/** Midnight in the shop (UTC+5) on this date, as the database writes times. */
const dayStart = (ymd: string) => new Date(`${ymd}T00:00:00+05:00`).toISOString();
const isDate = (v?: string): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export function listActivity(db: DB, actor: Actor, tr: T, f: ActivityFilter): { rows: ActivityRow[]; more: boolean } {
  assertCan(actor.role, "activity.view");
  // "Bring in the old software's data" empties the shop tables and numbers start again, so a line written before that
  // must not be matched to a record that got the same number later.
  const reset = (action: string) => (db.prepare("SELECT MAX(id) AS id FROM audit_log WHERE action = ?").get(action) as { id: number | null }).id ?? 0;
  const imported = reset("import.old_backup");
  const cleaned = Math.max(imported, reset("dummy.remove"));

  const where: string[] = [];
  const params: (string | number)[] = [];
  const add = (sql: string, ...p: (string | number)[]) => { where.push(sql); params.push(...p); };
  if (isDate(f.from)) add("x.created_at >= ?", dayStart(f.from));
  if (isDate(f.to)) add("x.created_at < ?", dayStart(addDays(f.to, 1)));
  if (f.userId) add("x.user_id = ?", f.userId);
  if (f.group || f.important) {
    const actions = Object.keys(ACTIVITY).filter((k) => (!f.group || ACTIVITY[k].group === f.group) && (!f.important || ACTIVITY[k].important));
    add(`x.action IN (${actions.map(() => "?").join(",")})`, ...actions);
  }
  if (f.target) add("x.target = ? AND (x.src <> 'a' OR x.id > ?)", f.target, /^(product|customer):/.test(f.target) ? cleaned : imported);
  const page = Math.max(1, Math.floor(f.page ?? 1) || 1);
  const raw = db.prepare(
    `SELECT x.*, u.name AS user_name FROM (${SOURCE}) x LEFT JOIN users u ON u.id = x.user_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY x.created_at DESC, x.src, x.id DESC LIMIT ? OFFSET ?`,
  ).all(...params, ACTIVITY_PAGE + 1, (page - 1) * ACTIVITY_PAGE) as Raw[];

  const seen = new Map<string, ActivityRow["target"]>();
  const target = (r: Raw): ActivityRow["target"] => {
    if (!r.target) return null;
    if (r.src === "a" && r.id <= (/^(product|customer):/.test(r.target) ? cleaned : imported)) return null;
    if (!seen.has(r.target)) seen.set(r.target, resolve(db, tr, r.target));
    return seen.get(r.target)!;
  };
  return {
    more: raw.length > ACTIVITY_PAGE,
    rows: raw.slice(0, ACTIVITY_PAGE).map((r) => ({
      key: `${r.src}${r.id}`, at: r.created_at, action: r.action, user: r.user_name,
      target: target(r), details: details(tr, r), reason: r.reason?.trim() || null,
    })),
  };
}

function resolve(db: DB, tr: T, ref: string): ActivityRow["target"] {
  const [kind, value] = ref.split(":");
  const one = (sql: string) => (db.prepare(sql).get(value) as { t: string } | undefined)?.t;
  const link = (text: string | undefined, href: string | null) => (text ? { text, href } : null);
  switch (kind) {
    case "sale": return link(one("SELECT bill_no AS t FROM sales WHERE id = ?"), `/bills/${value}`);
    case "product": return link(one("SELECT name AS t FROM products WHERE id = ? AND is_custom = 0"), `/products/${value}`);
    case "customer": return link(one("SELECT name AS t FROM customers WHERE id = ?"), `/customers/${value}`);
    case "supplier": return link(one("SELECT name AS t FROM suppliers WHERE id = ?"), `/purchases/suppliers/${value}`);
    case "purchase": return link(one("SELECT p.purchase_no || ' · ' || s.name AS t FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?"), `/purchases/${value}`);
    case "quotation": return link(one("SELECT quote_no AS t FROM quotations WHERE id = ?"), null);
    case "user": return link(one("SELECT name AS t FROM users WHERE id = ?"), null);
    case "expense": {
      const e = db.prepare("SELECT category, amount FROM expenses WHERE id = ?").get(value) as { category: string; amount: number } | undefined;
      return e ? { text: `${e.category} · ${formatRs(e.amount)}`, href: null } : null;
    }
    case "day": return { text: `${tr("date")} ${value}`, href: null };
    default: return null;
  }
}

type Kind = "money" | "text" | "number" | "method" | "yes" | "role" | "section" | "customerType";
/** The saved values that mean something to the Owner. Anything not listed here is not shown. */
const FIELDS: Record<string, [LabelKey, Kind]> = {
  name: ["name", "text"], username: ["username", "text"], role: ["role", "role"], customerType: ["customerType", "customerType"], customer: ["customer", "text"], cashier: ["cashier", "text"],
  code: ["code", "text"], barcode: ["actBarcode", "text"], brand: ["brand", "text"], size: ["size", "text"], category: ["category", "text"], unit: ["unit", "text"],
  purchase_price: ["purchasePrice", "money"], purchasePrice: ["purchasePrice", "money"], sale_price: ["salePrice", "money"], salePrice: ["salePrice", "money"],
  contractor: ["rate_contractor", "money"], shopkeeper: ["rate_shopkeeper", "money"], regular: ["rate_regular", "money"],
  reorder_level: ["reorderShort", "number"], openingQty: ["openingStock", "number"], section: ["section", "section"],
  shade_name: ["shadeName", "text"], shade_code: ["shadeCode", "text"], pack_size: ["size", "text"], formula: ["actFormula", "text"], expiry_date: ["expiry", "text"], batch_no: ["batchNo", "text"],
  phone: ["phone", "text"], address: ["address", "text"], notes: ["notes", "text"], note: ["notes", "text"],
  sub: ["shopSubField", "text"], footer: ["receiptFooter", "text"], color: ["colorButtons", "text"], menu: ["colorMenu", "text"], logo: ["logo", "yes"], photo: ["photo", "yes"],
  billNo: ["bill", "text"], newBill: ["bill", "text"], returnNo: ["actReturnNo", "text"], subtotal: ["total", "money"], total: ["total", "money"], discount: ["discount", "money"], credit: ["udhaar", "money"],
  amount: ["amount", "money"], refund: ["actRefund", "money"], udhaarAdjusted: ["actUdhaarCut", "money"], method: ["method", "method"],
  date: ["date", "text"], expected: ["dcShould", "money"], counted: ["dcCountedShort", "money"], difference: ["difference", "money"],
  maxDiscountPct: ["maxDiscountPct", "number"], customItems: ["cashierCustomAllowed", "yes"], auto: ["actAuto", "yes"], dir: ["actFolder", "text"], time: ["actTime", "text"],
  hourly: ["copyHourly", "yes"], imported: ["actCount", "number"], email: ["actEmail", "text"], dbFile: ["actFile", "text"], from: ["from", "text"], to: ["to", "text"],
};

function show(tr: T, kind: Kind, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (kind === "money") return typeof v === "number" ? formatRs(v) : String(v);
  if (kind === "yes") return tr(v ? "yes" : "no");
  if (kind === "method") return methodLabel(tr, String(v));
  if (kind === "role") return v === "owner" || v === "cashier" ? tr(v) : String(v);
  if (kind === "section") return v === "all" ? tr("wholeShop") : tr(SECTION_META[parseSection(v, "A")].label);
  if (kind === "customerType") return tr(`ct_${v}` as LabelKey);
  return String(v).replace(/\s*\n\s*/g, " / ");
}

type Obj = Record<string, unknown>;
const parse = (s: string | null): unknown => { if (!s) return undefined; try { return JSON.parse(s); } catch { return undefined; } };
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
/** Special rates are saved as an object of their own; here they are ordinary fields. */
const RATES = ["contractor", "shopkeeper", "regular"];
const flat = (v: unknown): Obj => {
  if (!isObj(v)) return {};
  return { ...v, ...(isObj(v.rates) ? v.rates : {}), ...("customer_type" in v ? { customerType: v.customer_type } : {}) };
};

/** What changed, in words: "Sale price: Rs 100 → Rs 120". */
function details(tr: T, r: Pick<Raw, "action" | "before" | "after">): string[] {
  const before = parse(r.before), after = parse(r.after);
  if (r.action === "stock.adjust") return [`${tr("stock")}: ${before} → ${after}`];
  if (Array.isArray(after)) {
    return (after as Obj[]).map((x) => {
      if ("from" in x) return `${x.name}: ${show(tr, "money", x.from)} → ${show(tr, "money", x.to)}`;
      if ("requested" in x) return `${x.name}: ${tr("actHadSold", { had: String(x.available), sold: String(x.requested) })}`;
      return `${x.name} × ${x.qty}: ${show(tr, "money", x.price)}`;
    });
  }
  const b = flat(before), n = flat(after);
  const out: string[] = [];
  for (const key of new Set([...Object.keys(n), ...Object.keys(b)])) {
    const field = FIELDS[key];
    if (!field) continue;
    const [label, kind] = field;
    const now = show(tr, kind, n[key]), was = show(tr, kind, b[key]);
    if (before !== undefined && after !== undefined) {
      // A change: only what is different. A field written on one side only says nothing about a change.
      if (((key in n && key in b) || RATES.includes(key)) && now !== was) out.push(`${tr(label)}: ${was} → ${now}`);
    } else {
      const value = key in n ? now : was;
      const empty = value === "—" || (kind === "money" && !(n[key] ?? b[key]) && key !== "difference");
      if (!empty) out.push(`${tr(label)}: ${value}`);
    }
  }
  if (Array.isArray(n.items)) {
    for (const x of n.items as Obj[]) if (x.product) out.push(`${x.product} × ${x.qty}`);
  }
  return out;
}
