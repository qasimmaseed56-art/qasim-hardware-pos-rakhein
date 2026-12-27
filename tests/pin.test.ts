import { describe, expect, it } from "vitest";
import { makeT } from "@/lib/i18n";
import { listActivity } from "@/lib/services/activity";
import { checkPin, hasPin, loginChoices, PIN_MAX_FAILS, setPin } from "@/lib/services/pin";
import { loginLockedUntil, ownerApproval, setUserActive, setUserPassword, verifyLogin } from "@/lib/services/users";
import { setup } from "./helpers";

/** The seeded Owner starts with a password that must be changed first. */
function ready() {
  const s = setup();
  s.db.prepare("UPDATE users SET must_change_password = 0 WHERE id = 1").run();
  return s;
}
const PW = "owner123";

describe("PIN login", () => {
  it("is given by the Owner only, with their password, and not an easy one", () => {
    const { db, owner, cashier } = ready();
    expect(() => setPin(db, cashier, cashier.id, "2580", "secret1")).toThrow(/ijazat/);
    expect(() => setPin(db, owner, cashier.id, "2580", "wrong")).toThrow(/Password/);
    for (const bad of ["258", "25800", "abcd", ""]) expect(() => setPin(db, owner, cashier.id, bad, PW)).toThrow(/4 hindson/);
    for (const easy of ["0000", "7777", "1234", "9876"]) expect(() => setPin(db, owner, cashier.id, easy, PW)).toThrow(/aasan/);
    expect(checkPin(db, cashier.id, "2580").ok).toBe(false);
    setPin(db, owner, cashier.id, "2580", PW);
    expect(checkPin(db, cashier.id, "2580")).toEqual({ ok: true, id: cashier.id });
    expect(checkPin(db, owner.id, "2580").ok).toBe(false);
    setPin(db, owner, cashier.id, null, PW);
    expect(checkPin(db, cashier.id, "2580").ok).toBe(false);
    expect(JSON.stringify(db.prepare("SELECT * FROM audit_log").all())).not.toContain("2580");
  });

  it("stops after wrong tries until the password is used; the password itself is not locked", () => {
    const { db, owner, cashier } = ready();
    setPin(db, owner, cashier.id, "2580", PW);
    for (let i = 1; i <= PIN_MAX_FAILS; i++) expect(checkPin(db, cashier.id, "1111")).toEqual({ ok: false, stopped: i === PIN_MAX_FAILS });
    expect(checkPin(db, cashier.id, "2580")).toEqual({ ok: false, stopped: true });
    expect(hasPin(db, cashier.id)).toBe(false);
    expect(loginLockedUntil(db, "cashier", cashier.id)).toBeNull();
    expect(verifyLogin(db, "cashier", "secret1")).toBeTruthy();
    expect(checkPin(db, cashier.id, "2580").ok).toBe(true);
    expect(listActivity(db, owner, makeT("en"), { important: true }).rows.filter((r) => r.action === "pin.fail")).toHaveLength(PIN_MAX_FAILS + 1);
  });

  it("does not open a login that is off, must change its password, or got a new password", () => {
    const { db, owner, cashier } = ready();
    setPin(db, owner, cashier.id, "2580", PW);
    db.prepare("UPDATE users SET must_change_password = 1 WHERE id = ?").run(cashier.id);
    expect(checkPin(db, cashier.id, "2580").ok).toBe(false);
    db.prepare("UPDATE users SET must_change_password = 0 WHERE id = ?").run(cashier.id);
    setUserActive(db, owner, cashier.id, false);
    expect(checkPin(db, cashier.id, "2580").ok).toBe(false);
    setUserActive(db, owner, cashier.id, true);
    setUserPassword(db, owner, cashier.id, "another-1");
    expect(checkPin(db, cashier.id, "2580").ok).toBe(false);
  });

  it("is not the Owner's approval on a Cashier's screen", () => {
    const { db, owner, cashier } = ready();
    setPin(db, owner, owner.id, "2580", PW);
    expect(() => ownerApproval(db, cashier, "2580")).toThrow(/ghalat/);
  });

  it("shows the first login of each role, and everyone with a PIN", () => {
    const { db, owner, cashier } = ready();
    const names = () => loginChoices(db).map((c) => [c.username, c.pin]);
    const base = names();
    expect(base.every(([, pin]) => pin === false)).toBe(true);
    setPin(db, owner, cashier.id, "2580", PW);
    expect(names()).toContainEqual(["cashier", true]);
    expect(names()[0][0]).toBe("owner");
  });
});
