import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listProducts } from "@/lib/services/products";
import { listCustomers } from "@/lib/services/customers";
import { t } from "@/lib/i18n";
import PosClient, { type PosProduct } from "./PosClient";

export default async function SalePage() {
  const user = await requireUser("sale.create");
  const db = getDb();
  // Only fields the cashier may see are sent to the browser (no purchase price).
  const products: PosProduct[] = listProducts(db, user).map((p) => ({
    id: p.id, name: p.name, code: p.code, barcode: p.barcode, unit: p.unit, price: p.sale_price,
    qty: p.quantity, category: p.category, photo: p.photo_url,
  }));
  const customers = listCustomers(db, user).map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance }));
  return (
    <PosClient
      products={products}
      customers={customers}
      canOverrideStock={can(user.role, "sale.allow_negative_stock")}
      canAddCustomer={can(user.role, "customer.create")}
      completeLabel={t(user.language, "completeSale")}
    />
  );
}
