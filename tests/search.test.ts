import { describe, expect, it } from "vitest";
import { makeMatcher, prepareProducts, rankPrepared, rankProducts } from "@/lib/search";

const items = [
  { name: "PVC Pipe 1/2 inch (10 ft)", code: "PVC-050", barcode: null },
  { name: "PVC Elbow 1/2 inch", code: "ELB-050", barcode: "8961234567890" },
  { name: "Pillar Tap Chrome", code: "TAP-PIL", barcode: null },
];

describe("search", () => {
  it("ignores case, word order and punctuation", () => {
    expect(makeMatcher("1/2 pvc")!("PVC Pipe 1/2 inch")).toBe(true);
    expect(makeMatcher("pvc050")!("x", "PVC-050")).toBe(true);
    expect(makeMatcher("TAP")!("Pillar Tap Chrome")).toBe(true);
    expect(makeMatcher("   ")).toBeNull();
  });
  it("puts exact code and barcode matches first", () => {
    expect(rankProducts(items, "elb-050", 5)[0].code).toBe("ELB-050");
    expect(rankProducts(items, "8961234567890", 5).map((p) => p.code)).toEqual(["ELB-050"]);
    expect(rankProducts(items, "pvc", 5).length).toBe(2);
  });
  it("the prepared list (New Sale on the server) matches and orders exactly like rankProducts", () => {
    const prepared = prepareProducts(items);
    for (const q of ["elb-050", "8961234567890", "pvc", "1/2 pvc", "pvc050", "tap", "TAP-PIL", "chrome pillar", "nothing", "050"]) {
      expect(rankPrepared(prepared, q, 10), q).toEqual(rankProducts(items, q, 10));
    }
  });
});
