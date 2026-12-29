import { describe, expect, it } from "vitest";
import { clearDraft, draftCounts, readDraft, writeDraft, type BillDraft } from "@/lib/draft";

function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const bill = (ids: number[]): BillDraft<{ id: number }> => ({
  lines: ids.map((productId) => ({ productId, qty: 2, price: 500, manual: true })), products: ids.map((id) => ({ id })),
  discount: "5%", customerId: 7, pays: [{ method: "cash", amount: "100" }], payMode: "partial", dueDays: "30",
});

describe("The bill being made is kept per section", () => {
  it("gives the whole bill back, and keeps the sections and the users apart", () => {
    const s = store();
    writeDraft(s, 1, "A", bill([3, -1]));
    writeDraft(s, 1, "electric", bill([9]));
    expect(readDraft(s, 1, "A")).toEqual(bill([3, -1]));
    expect(draftCounts(s, 1)).toEqual({ A: 2, electric: 1, paint: 0 });
    expect(draftCounts(s, 2)).toEqual({ A: 0, electric: 0, paint: 0 });
  });
  it("forgets a saved bill and an emptied bill", () => {
    const s = store();
    writeDraft(s, 1, "A", bill([3]));
    clearDraft(s, 1, "A");
    expect(readDraft(s, 1, "A")).toBeNull();
    writeDraft(s, 1, "A", bill([3]));
    writeDraft(s, 1, "A", { ...bill([]), customerId: null });
    expect(readDraft(s, 1, "A")).toBeNull();
  });
  it("ignores damaged data and lines without a product", () => {
    const s = store();
    s.setItem("qh_bill_1_A", "{oops");
    expect(readDraft(s, 1, "A")).toBeNull();
    writeDraft(s, 1, "A", { ...bill([3, 4]), products: [{ id: 4 }] });
    expect(readDraft(s, 1, "A")!.lines.map((l) => l.productId)).toEqual([4]);
  });
});
