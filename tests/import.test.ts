import { describe, expect, it } from "vitest";
import { importProducts, validateImport, IMPORT_TEMPLATE } from "@/lib/services/importer";
import { listProducts } from "@/lib/services/products";
import { setup } from "./helpers";

describe("CSV product import", () => {
  it("saves valid rows, reports row errors and never overwrites existing codes", () => {
    const { db, owner, cashier, product } = setup();
    product("EXIST", 1, 2, 1);
    const csv =
      "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level,barcode\n" +
      "N1,New one,Tools,piece,100,150,5,1,\n" +
      "EXIST,Clash,Tools,piece,1,2,3,0,\n" +
      // "gallon" became a valid unit with the new SRS (FR-05), so "tola" is used as the bad unit here.
      "N2,Bad unit,Tools,tola,100,150,5,1,\n" +
      "N3,,Tools,piece,abc,150,5,1,\n" +
      '"N4","Pipe, 1"" PVC",Pipes,feet,"1,200",1500,10,2,\n';
    expect(() => validateImport(db, cashier, csv)).toThrow(/ijazat/); // final role rule: Owner only
    const preview = validateImport(db, owner, csv);
    expect(preview.rows.map((r) => r.errors.length > 0)).toEqual([false, true, true, true, false]);
    const r = importProducts(db, owner, csv);
    expect(r.imported).toBe(2);
    expect(r.skipped).toBe(3);
    const n4 = listProducts(db, owner, { q: "N4" })[0];
    expect(n4.name).toBe('Pipe, 1" PVC');
    expect(n4.purchase_price).toBe(120000);
    expect(listProducts(db, owner, { q: "EXIST" })[0].name).toBe("Item EXIST");
  });

  it("template rows are valid", () => {
    const { db, owner } = setup();
    expect(validateImport(db, owner, IMPORT_TEMPLATE).rows.every((r) => r.errors.length === 0)).toBe(true);
  });
});

import { translateMessage } from "@/lib/messages";
describe("message translation", () => {
  it("translates fixed and dynamic messages", () => {
    expect(translateMessage("Product nahi mila.", "en")).toBe("Product not found.");
    expect(translateMessage('Code "X1" pehle se maujood hai.', "ur")).toBe('کوڈ "X1" پہلے سے موجود ہے۔');
    expect(translateMessage("Product nahi mila.", "roman")).toBe("Product nahi mila.");
    expect(translateMessage("something else", "en")).toBe("something else");
  });
});
