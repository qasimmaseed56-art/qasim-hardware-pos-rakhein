import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listProducts } from "@/lib/services/products";
import { listCustomers } from "@/lib/services/customers";
import { listHeldBills } from "@/lib/services/held";
import PosClient, { type PosProduct } from "./PosClient";

export default async function SalePage() {
  const user = await requireUser("sale.create");
  const db = getDb();
  // Purchase price is sent to the browser only for the bill's profit panel, and only when the role may see it.
  const showProfit = can(user.role, "sale.view_bill_profit");
  const costs = showProfit
    ? new Map((db.prepare("SELECT id, purchase_price FROM products").all() as { id: number; purchase_price: number }[]).map((r) => [r.id, r.purchase_price]))
    : null;
  const products: PosProduct[] = listProducts(db, user).map((p) => ({
    id: p.id, name: p.name, code: p.code, barcode: p.barcode, brand: p.brand, size: p.size, unit: p.unit, price: p.sale_price,
    qty: p.quantity, category: p.category, photo: p.photo_url,
    ...(costs ? { cost: costs.get(p.id) ?? 0 } : {}),
  }));
  const customers = listCustomers(db, user).map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance, type: c.customer_type }));
  const held = listHeldBills(db, user).map((h) => ({ id: h.id, createdAt: h.created_at, label: h.label, customerName: h.customer_name, items: h.items }));
  return (
    <PosClient
      products={products}
      customers={customers}
      canOverrideStock={can(user.role, "sale.allow_negative_stock")}
      canAddCustomer={can(user.role, "customer.create")}
      showProfit={showProfit}
      held={held}
    />
  );
}
