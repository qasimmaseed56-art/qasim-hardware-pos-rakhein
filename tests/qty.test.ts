import { describe, expect, it } from "vitest";
import { parseQty, roundQty } from "@/lib/qty";

describe("quantity box", () => {
  it("reads whole and decimal quantities, also half typed ones", () => {
    expect(["2", "1.", "1.5", ".5", "0.25", "10.125", " 3 "].map(parseQty)).toEqual([2, 1, 1.5, 0.5, 0.25, 10.125, 3]);
  });
  it("never guesses an unclear quantity: it is 0, so the bill is not saved", () => {
    expect(["", ".", "0", "1,5", "1.5.2", "-2", "abc", "1e3", "1.2345"].map(parseQty)).toEqual(Array(9).fill(0));
  });
  it("+ and − keep 3 decimals", () => {
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(roundQty(1.255 + 1)).toBe(2.255);
  });
});
