import { describe, expect, it } from "vitest";
import { setSetting } from "@/lib/services/backup";
import { getShop, SHOP_KEY } from "@/lib/services/shop-profile";
import { buttonColor, contrast, menuInk, readColor, THEMES, themeVars } from "@/lib/theme";
import { setup } from "./helpers";

const ANY = ["#ffff00", "#ffffff", "#000000", "#ff69b4", "#808080", "#00ff00", "#7a7a7a", "#123456", ...THEMES.flatMap((t) => [t.color, t.menu])];

describe("Colours of the software", () => {
  it("keep words readable with any colour the shop picks", () => {
    for (const c of ANY) {
      expect(contrast(buttonColor(c), "#ffffff"), `button ${c}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(menuInk(c), c), `menu ${c}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(themeVars({ color: c, menu: c })["--menu-dim"], c), `quiet menu words ${c}`).toBeGreaterThanOrEqual(4.4);
    }
  });
  it("leave a colour that is already dark enough as it was picked", () => {
    for (const t of THEMES) expect(buttonColor(t.color)).toBe(t.color);
  });
  it("still understand the colour names saved before, and ignore anything else", () => {
    const { db } = setup();
    setSetting(db, SHOP_KEY, JSON.stringify({ color: "green" }));
    expect(getShop(db)).toMatchObject({ color: "#0b7a4b", menu: "#020617" });
    expect(readColor("url(x)", "#111111")).toBe("#111111");
  });
});
