// Role-based permissions. Every server action checks these; hiding a button is never enough.
// FINAL ROLE DECISION (owner, 16 Dec 2026): only two roles, Admin/Owner and Cashier. There are no Manager,
// Storekeeper or Accountant roles. The Owner can do everything. The Cashier gets exactly CASHIER_PERMISSIONS below.
// More cashiers can be added from Settings and all get the same set.

export type Role = "owner" | "cashier";

export const PERMISSIONS = [
  "sale.create",           // make, hold, print bills; take cash / card / bank / Easypaisa / JazzCash / split payment; give udhaar
  "sale.edit",             // edit a saved bill: written reason required, editor and time recorded, old bill kept
  "sale.cancel",           // cancel a saved bill (marked cancelled with a reason, never deleted)
  "sale.view",
  "sale.view_all",         // every login's bills in the Bills list (without it: only your own, plus a search by bill no / customer)
  "sale.allow_negative_stock",
  "sale.change_price",     // charge a different price for an item on one bill (the product's own price stays)
  "sale.approve",          // no limit on bill discounts / custom items, and approves a Cashier's bill beyond the limit
  "sale.view_bill_profit", // profit panel on the New Sale screen (cost, sale, profit of the current bill)
  "product.view",          // product names, prices and stock while making a bill
  "stock.browse",          // Products & Stock and Paint shades screens (stock quantity), low-stock and expiry alerts
  "label.print",           // reprint a barcode label exactly as it was last printed (same code, same price)
  "label.create",          // print a new label: first label of a product, a new barcode, or a new price
  "product.manage",        // add / edit / deactivate products, change purchase or sale price, special rates, paint formulas
  "product.view_cost",     // see purchase price and profit (seeing only, never changing)
  "stock.adjust",          // also: the list of sales made below zero stock, to fix the stock later
  "product.import",
  "customer.view",
  "customer.create",
  "khata.receive_payment",
  "report.basic",
  "report.profit",
  "total_mall.view",       // Total Mall and any total stock value at purchase price
  "day_close.create",      // count cash at day closing
  "day_close.reopen",      // reopen a closed day (with a reason)
  "sale.return",           // customer return / exchange / refund against a bill
  "expense.manage",        // daily expenses (a Cashier must write the reason)
  "expense.review",        // see the Cashier's expenses listed separately in the day report
  "purchase.manage",       // suppliers, purchase orders, receiving, supplier payments/returns
  "settings.manage",
  "backup.manage",         // backup, full Excel download, Google Drive, restore (new SRS DT-08: Owner only)
  "user.manage",
  "activity.view",         // the record of who did what and when
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Exactly what a Cashier may do (owner's final decision, 16 Dec 2026). Anything not listed here is Owner only:
 * changing prices, adding / editing / deleting / importing products, stock adjustment, supplier purchases and
 * payments, Total Mall, settings, users, backup, reopening a closed day, cancelling a bill, printing a new barcode
 * label, and reviewing the Cashier's expenses and below-zero-stock sales.
 * No role can permanently delete a bill or any financial record: bills are cancelled or edited, never removed.
 */
export const CASHIER_PERMISSIONS: readonly Permission[] = [
  "sale.create",
  "sale.edit",
  "sale.view",
  "sale.view_all",
  "sale.allow_negative_stock",
  "sale.view_bill_profit",
  "sale.return",
  "product.view",
  "product.view_cost",
  "stock.browse",
  "label.print",
  "customer.view",
  "customer.create",
  "khata.receive_payment",
  "report.basic",
  "report.profit",
  "day_close.create",
  "expense.manage",
];

/** Things only the Owner can do (everything the Cashier does not have). */
export const OWNER_ONLY: readonly Permission[] = PERMISSIONS.filter((p) => !CASHIER_PERMISSIONS.includes(p));

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  cashier: CASHIER_PERMISSIONS,
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export class PermissionError extends Error {
  constructor(permission: Permission) {
    super(`Aap ko is kaam ki ijazat nahi hai (${permission}).`);
    this.name = "PermissionError";
  }
}

export function assertCan(role: Role, permission: Permission): void {
  if (!can(role, permission)) throw new PermissionError(permission);
}
