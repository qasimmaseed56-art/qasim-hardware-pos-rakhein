import { createHash } from "node:crypto";
import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { DEFAULT_SHOP, type Shop, type ShopView } from "../shop";
import { DEFAULT_THEME, isHex, readColor } from "../theme";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";

// The shop's name, address, phone, logo, receipt footer and colour, written by the Owner in Settings.

export const SHOP_KEY = "shop_profile";
/** The browser makes the logo small before sending it; this only stops something far too big. */
const MAX_LOGO_BYTES = 600_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Saved as one value, so a restored backup brings all of it or nothing. `logo` is a PNG in base64. */
type Saved = Partial<Shop> & { logo?: string | null };

function read(db: DB): Saved {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(SHOP_KEY) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as Saved) : {};
}

export function getShop(db: DB): ShopView {
  const { logo, ...text } = read(db);
  // The address changes with the picture, so browsers can keep it and still show a new logo at once.
  return {
    ...DEFAULT_SHOP, ...text, color: readColor(text.color, DEFAULT_THEME.color), menu: readColor(text.menu, DEFAULT_THEME.menu),
    logo: logo ? `/api/shop-logo?v=${createHash("sha256").update(logo).digest("hex").slice(0, 12)}` : null,
  };
}

export function getShopLogo(db: DB): Buffer | null {
  const { logo } = read(db);
  return logo ? Buffer.from(logo, "base64") : null;
}

/** `logo`: a PNG as a data URL = new logo, null = remove it, undefined = leave it as it is. */
export type ShopInput = Shop & { logo?: string | null };

export function saveShop(db: DB, actor: Actor, input: ShopInput) {
  assertCan(actor.role, "settings.manage");
  const line = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max);
  const shop: Shop = {
    name: line(input.name, 60),
    sub: line(input.sub, 60),
    phone: line(input.phone, 60),
    address: line(input.address, 120),
    footer: input.footer.split(/\r?\n/).map((l) => line(l, 120)).filter(Boolean).slice(0, 4).join("\n"),
    color: String(input.color).toLowerCase(),
    menu: String(input.menu).toLowerCase(),
  };
  if (!shop.name) throw new UserError("Dukaan ka naam likhein.");
  if (!isHex(shop.color) || !isHex(shop.menu)) throw new UserError("Rang sahi nahi hai.");
  let logo = read(db).logo ?? null;
  if (input.logo === null) logo = null;
  else if (input.logo !== undefined) {
    const bytes = Buffer.from(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(input.logo)?.[1] ?? "", "base64");
    if (!bytes.subarray(0, 8).equals(PNG) || bytes.length > MAX_LOGO_BYTES) throw new UserError("Ye tasveer logo nahi ban sakti. PNG ya JPG tasveer chunein.");
    logo = bytes.toString("base64");
  }
  const { logo: before, ...old } = getShop(db);
  db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .run(SHOP_KEY, JSON.stringify({ ...shop, logo }), nowIso());
  audit(db, { userId: actor.id, action: "settings.shop", before: { ...old, logo: !!before }, after: { ...shop, logo: !!logo } });
}
