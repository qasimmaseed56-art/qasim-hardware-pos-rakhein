import { createHash } from "node:crypto";
import { audit, type DB } from "../db";
import { assertCan } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";

// Photos of products put in from the computer or the phone's camera. The browser makes them small before sending
// (components/PhotoPicker.tsx). They are kept in the database, so the daily backup and a restore carry them along.

/** Only stops something far too big; the browser sends about 50 KB. */
const MAX_BYTES = 500_000;
const OWN = "/api/product-photo/";

/** `photo`: a JPEG as a data URL = new photo, null = remove it, undefined = leave it as it is. */
export type PhotoInput = string | null | undefined;

export function readPhoto(photo: string): Buffer {
  const bytes = Buffer.from(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(photo)?.[1] ?? "", "base64");
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || bytes.length > MAX_BYTES) {
    throw new UserError("Ye tasveer nahi lag sakti. Koi aur tasveer chunein.");
  }
  return bytes;
}

/** Writes or removes the picture and the product's photo address. Call inside a transaction. */
export function writePhoto(db: DB, id: number, photo: string | null) {
  let url: string | null = null;
  if (photo === null) {
    db.prepare("DELETE FROM product_photos WHERE product_id = ?").run(id);
  } else {
    const bytes = readPhoto(photo);
    db.prepare("INSERT INTO product_photos(product_id, data) VALUES (?,?) ON CONFLICT(product_id) DO UPDATE SET data = excluded.data").run(id, bytes);
    // The address changes with the picture, so browsers can keep it and still show a new one at once.
    url = `${OWN}${id}?v=${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`;
  }
  db.prepare("UPDATE products SET photo_url = ?, updated_at = ? WHERE id = ?").run(url, nowIso(), id);
}

/** Puts in, changes or removes only the photo (from the product's page). */
export function setProductPhoto(db: DB, actor: Actor, id: number, photo: string | null) {
  assertCan(actor.role, "product.manage");
  const p = db.prepare("SELECT photo_url FROM products WHERE id = ? AND is_custom = 0").get(id) as { photo_url: string | null } | undefined;
  if (!p) throw new UserError("Product nahi mila.");
  db.transaction(() => {
    writePhoto(db, id, photo);
    audit(db, { userId: actor.id, action: "product.photo", target: `product:${id}`, before: { photo: !!p.photo_url }, after: { photo: photo !== null } });
  })();
}

export function getProductPhoto(db: DB, actor: Actor, id: number): Buffer | null {
  assertCan(actor.role, "product.view");
  const r = db.prepare("SELECT data FROM product_photos WHERE product_id = ?").get(id) as { data: Uint8Array } | undefined;
  return r ? Buffer.from(r.data) : null;
}
