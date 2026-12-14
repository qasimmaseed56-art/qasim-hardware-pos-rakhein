// Role-based permissions. Every server action checks these; hiding a button is never enough.
// Today the shop has a single Owner account. A Cashier account can be added from Settings
// at any time and will automatically get the restricted permission set below.

export type Role = "owner" | "cashier";

export const PERMISSIONS = [
  "sale.create",
  "sale.cancel",
  "sale.view",
  "sale.allow_negative_stock",
  "sale.view_bill_profit", // profit panel on the New Sale screen (cost, sale, profit of the current bill)
  "product.view",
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

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  cashier: [
    "sale.create",
    "sale.view",
    // The shop owner decided (Dec 2026) that whoever runs the counter sees the bill's profit panel,
    // so they can decide the discount. Remove this line to hide it from a separate cashier later.
    "sale.view_bill_profit",
    "product.view",
    "customer.view",
    "customer.create",
    "khata.receive_payment",
    "report.basic",
    "day_close.create",
    "sale.return",
    "expense.manage",
  ],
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
