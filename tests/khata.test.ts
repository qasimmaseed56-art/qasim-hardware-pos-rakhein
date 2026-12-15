import { describe, expect, it } from "vitest";
import { completeSale } from "@/lib/services/sales";
import { createCustomer, customerKhata, dueReminders, receiveCustomerPayment } from "@/lib/services/customers";
import { addDays, localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

describe("customer khata", () => {
  it("credit sale adds to balance, appears in due list on due date and stays until paid", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("K1", 100, 1000, 10);
    const cid = createCustomer(db, cashier, { name: "Ali", phone: "0300" });
    completeSale(db, cashier, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: cid,
      payments: [{ method: "cash", amount: 50000 }], dueDays: 7,
    });
    const today = localDate();
    expect(customerKhata(db, owner, cid)!.customer.balance).toBe(150000);
    expect(dueReminders(db, owner, addDays(today, 6))).toHaveLength(0);
    expect(dueReminders(db, owner, addDays(today, 7))).toHaveLength(1);
    expect(dueReminders(db, owner, addDays(today, 40))[0].due_amount).toBe(150000);

    receiveCustomerPayment(db, cashier, { customerId: cid, amount: 150000, method: "cash" });
    expect(dueReminders(db, owner, addDays(today, 40))).toHaveLength(0);
    expect(customerKhata(db, owner, cid)!.customer.balance).toBe(0);
  });

  it("partial payment is applied to the oldest unpaid bill first", () => {
    const { db, owner, product } = setup();
    const pid = product("K2", 100, 1000, 10);
    const cid = createCustomer(db, owner, { name: "Bilal", phone: "03005550030" });
    const sale = () => completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: cid, payments: [], dueDays: 15 });
    const first = sale();
    const second = sale();
    const r = receiveCustomerPayment(db, owner, { customerId: cid, amount: 130000, method: "easypaisa" });
    expect(r.allocations).toEqual([{ saleId: first.saleId, amount: 100000 }, { saleId: second.saleId, amount: 30000 }]);
    const k = customerKhata(db, owner, cid)!;
    expect(k.customer.balance).toBe(70000);
    expect(k.openBills.map((b) => b.id)).toEqual([second.saleId]);
    expect(() => receiveCustomerPayment(db, owner, { customerId: cid, amount: 80000, method: "cash" })).toThrow(/zyada/);
  });
});
