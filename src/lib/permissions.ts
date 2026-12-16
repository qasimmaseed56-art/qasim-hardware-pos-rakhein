// Role-based permissions. Every server action checks these; hiding a button is never enough.
// The shop has an Owner login (manages everything) and a separate Cashier login (runs the shop day to day),
// each with its own password. More cashiers can be added from Settings and get the set below.

export type Role = "owner" | "cashier";

export const PERMISSIONS = [
  "sale.create",
  "sale.cancel",
  "sale.view",
  "sale.view_all",         // every login's bills in the Bills list (without it: only your own, plus a search by bill no / customer)
  "sale.allow_negative_stock",
  "sale.view_bill_profit", // profit panel on the New Sale screen (cost, sale, profit of the current bill)
  "product.view",          // product names, prices and stock while making a bill
  "stock.browse",          // Products & Stock and Paint shades screens, low-stock and expiry alerts
  "product.manage",        // add / edit / deactivate / change prices
  "product.view_cost",     // purchase price, profit
  "stock.adjust",
  "product.import",
  "customer.view",
  "customer.create",
  "khata.receive_payment",
  "report.basic",
  "report.profit",
  "total_mall.view",
  "day_close.create",
  "day_close.reopen",      // reopen a closed day (with a reason)
  "sale.return",           // customer return / exchange against a bill
  "expense.manage",        // daily expenses
  "purchase.manage",       // suppliers, purchase orders, receiving, supplier payments/returns
  "settings.manage",
  "backup.manage",         // backup, full Excel download, Google Drive, restore (new SRS DT-08: Owner only)
  "user.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Things only the Owner can do. Everything else the Cashier can do too. */
export const OWNER_ONLY: readonly Permission[] = [
  "sale.cancel",       // cancel or edit a saved bill
  "day_close.reopen",  // reopen a closed day
  "settings.manage",   // shop settings, cashier logins and passwords
  "user.manage",
  "backup.manage",     // backup, full Excel download, Google Drive, restore
];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  // Owner's decision (16 Dec 2026): the Owner is not always at the shop, so the Cashier runs it — bills, stock,
  // purchases, khata, expenses, day closing, reports and profit. Kept for the Owner only: cancelling or editing a
  // saved bill, reopening a closed day, settings, logins and passwords, and backup / restore.
  cashier: PERMISSIONS.filter((p) => !OWNER_ONLY.includes(p)),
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
