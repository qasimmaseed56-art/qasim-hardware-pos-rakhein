import { parseSection } from "@/lib/sections";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { posCategories, posProductsByIds, searchPosProducts } from "@/lib/services/pos";
import { listCustomers } from "@/lib/services/customers";
import { rulesFor } from "@/lib/services/cashier-rules";
import { listHeldBills } from "@/lib/services/held";
import { quotationForBill } from "@/lib/services/quotations";
import { saleForEdit } from "@/lib/services/sales";
import { UserError } from "@/lib/services/actor";
import { translateMessage } from "@/lib/messages";
import PosClient from "./PosClient";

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
  if (typeof sp.edit === "string" && sp.edit && can(user.role, "sale.edit")) {
    try { editing = saleForEdit(db, user, Number(sp.edit)); } catch (e) { if (e instanceof UserError) quoteError = e.message; else throw e; }
  }
  const section = editing ? editing.section : fromQuote ? fromQuote.section : parseSection(sp.section, "A");
  const rules = rulesFor(db, user);
  const showProfit = can(user.role, "sale.view_bill_profit");
  // Only the first page of products goes to the browser; search, barcode scan and "show more" ask the server
  // (the shop can have up to 10,000 products). Products already on an edited / quoted bill are sent too.
  const browse = searchPosProducts(db, user, { section });
  const onBill = posProductsByIds(db, user, section, (editing?.lines ?? fromQuote?.lines ?? []).map((l) => l.productId));
  const customers = listCustomers(db, user).map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance, type: c.customer_type }));
  const held = listHeldBills(db, user, section).map((h) => ({ id: h.id, createdAt: h.created_at, label: h.label, customerName: h.customer_name, items: h.items }));
  return (
    <PosClient
      // By what was opened, not by what was found: saving the bill of a quotation closes the quotation, and the
      // "Bill saved" screen (change to give, print) must stay.
      key={sp.quote ? `quote-${sp.quote}` : sp.edit ? `edit-${sp.edit}` : section}
      userId={user.id}
      openError={quoteError && translateMessage(quoteError, user.language)}
      fromQuote={fromQuote}
      editing={editing}
      section={section}
      browse={browse}
      categories={posCategories(db, user, section)}
      onBill={onBill}
      customers={customers}
      canOverrideStock={can(user.role, "sale.allow_negative_stock")}
      canAddCustomer={can(user.role, "customer.create")}
      showProfit={showProfit}
      canChangePrice={can(user.role, "sale.change_price")}
      discountLimit={rules?.maxDiscountPct ?? null}
      customNeedsOwner={!!rules && !rules.customItems}
      held={held}
    />
  );
}
