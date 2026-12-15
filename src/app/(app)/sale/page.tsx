import { parseSection } from "@/lib/sections";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listProducts } from "@/lib/services/products";
import { listCustomers } from "@/lib/services/customers";
import { listHeldBills } from "@/lib/services/held";
import { formulaFor, listFormulas } from "@/lib/services/paints";
import { allRates } from "@/lib/services/rates";
import { quotationForBill } from "@/lib/services/quotations";
import { saleForEdit } from "@/lib/services/sales";
import { UserError } from "@/lib/services/actor";
import { translateMessage } from "@/lib/messages";
import PosClient, { type PosProduct } from "./PosClient";

// Three bills, each with its own products and colour: /sale = Hardware & Sanitary, ?section=electric, ?section=paint.
export default async function SalePage({ searchParams }: PageProps<"/sale">) {
  const user = await requireUser("sale.create");
  const db = getDb();
  const sp = await searchParams;
  // FR-22: /sale?quote=ID opens an open quotation as a bill, with its quoted prices.
  let fromQuote: ReturnType<typeof quotationForBill> | null = null;
  let quoteError: string | null = null;
  if (typeof sp.quote === "string" && sp.quote) {
    try { fromQuote = quotationForBill(db, user, Number(sp.quote)); } catch (e) { if (e instanceof UserError) quoteError = e.message; else throw e; }
  }
  // Owner's request (15 Dec 2026): /sale?edit=ID opens a saved bill to correct it.
  let editing: ReturnType<typeof saleForEdit> | null = null;
  if (typeof sp.edit === "string" && sp.edit && can(user.role, "sale.cancel")) {
    try { editing = saleForEdit(db, user, Number(sp.edit)); } catch (e) { if (e instanceof UserError) quoteError = e.message; else throw e; }
  }
  const section = editing ? editing.section : fromQuote ? fromQuote.section : parseSection(sp.section, "A");
  const rates = allRates(db);
  const formulas = section === "paint" ? listFormulas(db, user) : [];
  // Purchase price is sent to the browser only for the bill's profit panel, and only when the role may see it.
  const showProfit = can(user.role, "sale.view_bill_profit");
  const costs = showProfit
    ? new Map((db.prepare("SELECT id, purchase_price FROM products").all() as { id: number; purchase_price: number }[]).map((r) => [r.id, r.purchase_price]))
    : null;
  const products: PosProduct[] = listProducts(db, user, { section }).map((p) => ({
    id: p.id, name: p.name, code: p.code, barcode: p.barcode, brand: p.brand, size: p.size, unit: p.unit, price: p.sale_price,
    qty: p.quantity, category: p.category, photo: p.photo_url,
    ...(rates.has(p.id) ? { rates: rates.get(p.id) } : {}),
    ...(section === "paint" ? {
      shadeName: p.shade_name, shadeCode: p.shade_code, shadeColor: p.shade_color, finish: p.finish,
      formula: formulaFor(formulas, p)?.formula ?? null,
    } : {}),
    ...(costs ? { cost: costs.get(p.id) ?? 0 } : {}),
  }));
  const customers = listCustomers(db, user).map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance, type: c.customer_type }));
  const held = listHeldBills(db, user, section).map((h) => ({ id: h.id, createdAt: h.created_at, label: h.label, customerName: h.customer_name, items: h.items }));
  return (
    <>
    {quoteError && <div className="mb-3 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3">{translateMessage(quoteError, user.language)}</div>}
    <PosClient
      key={`${section}-${fromQuote?.id ?? ""}-${editing?.id ?? ""}`}
      fromQuote={fromQuote}
      editing={editing}
      section={section}
      products={products}
      customers={customers}
      canOverrideStock={can(user.role, "sale.allow_negative_stock")}
      canAddCustomer={can(user.role, "customer.create")}
      showProfit={showProfit}
      held={held}
    />
    </>
  );
}
