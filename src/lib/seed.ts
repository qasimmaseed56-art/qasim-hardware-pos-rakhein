import bcrypt from "bcryptjs";
import { ELECTRIC_CATEGORY_SQL } from "./sections";
import type { DB } from "./db";

// Starter data. Every product and customer here is marked is_dummy = 1 so it can be
// removed in one step before real catalogue data is imported.

export const DEFAULT_CATEGORIES = [
  "Pipes & Fittings", "Taps & Mixers", "Sanitary Ware", "Showers", "Locks & Handles",
  "Tools", "Paint", "Electrical", "Construction Hardware",
];

export const DEFAULT_UNITS = [
  "piece", "pair", "set", "dozen", "box", "packet", "bundle", "roll",
  "meter", "feet", "kg", "gram", "litre", "gallon",
];

// [code, name, category, unit, purchase Rs, sale Rs, qty, reorder]
const DUMMY_PRODUCTS: [string, string, string, string, number, number, number, number][] = [
  ["PVC-050", "PVC Pipe 1/2 inch (10 ft)", "Pipes & Fittings", "piece", 320, 400, 120, 20],
  ["PVC-075", "PVC Pipe 3/4 inch (10 ft)", "Pipes & Fittings", "piece", 450, 560, 90, 20],
  ["PVC-100", "PVC Pipe 1 inch (10 ft)", "Pipes & Fittings", "piece", 620, 760, 60, 15],
  ["PPR-050", "PPR Pipe 1/2 inch (per ft)", "Pipes & Fittings", "feet", 38, 50, 800, 100],
  ["ELB-050", "PVC Elbow 1/2 inch", "Pipes & Fittings", "piece", 18, 30, 400, 50],
  ["TEE-050", "PVC Tee 1/2 inch", "Pipes & Fittings", "piece", 22, 35, 300, 50],
  ["SOC-075", "PVC Socket 3/4 inch", "Pipes & Fittings", "piece", 20, 32, 250, 50],
  ["TAP-PIL", "Pillar Tap Chrome", "Taps & Mixers", "piece", 850, 1150, 25, 5],
  ["TAP-BIB", "Bib Cock Brass", "Taps & Mixers", "piece", 650, 900, 30, 5],
  ["MIX-SNK", "Sink Mixer Single Lever", "Taps & Mixers", "piece", 3200, 4200, 10, 3],
  ["MIX-BTH", "Bath Mixer with Shower Set", "Taps & Mixers", "set", 7800, 9800, 6, 2],
  ["BSN-WHT", "Wash Basin White 20 inch", "Sanitary Ware", "piece", 4200, 5500, 8, 2],
  ["WC-CMD", "Commode Set (one piece)", "Sanitary Ware", "set", 16500, 21000, 4, 1],
  ["WC-IND", "Indian Seat (W.C. Pan)", "Sanitary Ware", "piece", 2600, 3400, 7, 2],
  ["SHW-HND", "Hand Shower with Pipe", "Showers", "set", 900, 1300, 20, 5],
  ["SHW-RAI", "Rain Shower Head 8 inch", "Showers", "piece", 2400, 3200, 9, 3],
  ["LCK-MRT", "Mortise Lock Set", "Locks & Handles", "set", 2100, 2800, 12, 3],
  ["LCK-PAD", "Pad Lock 50mm", "Locks & Handles", "piece", 450, 650, 35, 10],
  ["HND-DOR", "Door Handle Steel", "Locks & Handles", "piece", 380, 550, 40, 10],
  ["TL-HAM", "Claw Hammer 500g", "Tools", "piece", 650, 900, 15, 4],
  ["TL-PLR", "Plier 8 inch", "Tools", "piece", 480, 700, 18, 4],
  ["TL-TPE", "Measuring Tape 5m", "Tools", "piece", 300, 450, 25, 5],
  ["TL-TFL", "Teflon Tape", "Tools", "piece", 25, 50, 300, 50],
  ["PNT-EML-1", "Enamel Paint White (1 litre)", "Paint", "litre", 1100, 1400, 30, 6],
  ["PNT-EML-4", "Enamel Paint White (4 litre)", "Paint", "piece", 4100, 5000, 12, 3],
  ["PNT-PRM", "Wall Primer (4 litre)", "Paint", "piece", 2300, 2900, 10, 3],
  ["ELC-WIR", "Electric Wire 7/29 (per meter)", "Electrical", "meter", 95, 130, 500, 100],
  ["ELC-SW1", "Switch 1-Way (white)", "Electrical", "piece", 45, 70, 200, 40],
  ["ELC-SKT", "Socket 3-Pin 13A", "Electrical", "piece", 110, 160, 120, 25],
  ["ELC-LED", "LED Bulb 12W", "Electrical", "piece", 230, 320, 80, 20],
  ["ELC-MCB", "Circuit Breaker 32A", "Electrical", "piece", 520, 700, 30, 8],
  ["ELC-TPE", "Electric Tape (black)", "Electrical", "piece", 30, 50, 150, 30],
  ["NAL-3", "Steel Nails 3 inch", "Construction Hardware", "kg", 290, 380, 50, 10],
  ["SCR-BOX", "Wood Screws (box of 100)", "Construction Hardware", "box", 180, 260, 40, 10],
  ["CEM-WHT", "White Cement (1 kg)", "Construction Hardware", "kg", 120, 170, 60, 15],
];

// Dummy paints (Paints section): [code, name, brand, paint type, shade name, shade code, colour, finish, pack size, unit, cost, price, qty, reorder]
const DUMMY_PAINTS: [string, string, string, string, string, string, string, string, string, string, number, number, number, number][] = [
  ["DP-WE-1001-1", "Weather Shield Ivory 1L", "Demo Paints", "wall paint", "Ivory", "1001", "#f3ead2", "matt", "1 litre", "piece", 900, 1150, 12, 3],
  ["DP-WE-1001-4", "Weather Shield Ivory 4L", "Demo Paints", "wall paint", "Ivory", "1001", "#f3ead2", "matt", "4 litre", "piece", 3300, 4100, 6, 2],
  ["DP-WE-1001-G", "Weather Shield Ivory 1 Gallon", "Demo Paints", "wall paint", "Ivory", "1001", "#f3ead2", "matt", "1 gallon", "piece", 3000, 3800, 5, 2],
  ["DP-WE-2104-4", "Weather Shield Sky Blue 4L", "Demo Paints", "wall paint", "Sky Blue", "2104", "#9cc9e8", "matt", "4 litre", "piece", 3400, 4250, 4, 2],
  ["DP-EN-3302-1", "Gloss Enamel Signal Red 1L", "Demo Paints", "enamel", "Signal Red", "3302", "#c62828", "gloss", "1 litre", "piece", 1050, 1350, 8, 2],
  ["DP-BR-3IN", "Paint Brush 3 inch", "Demo Paints", "accessory", "", "", "", "", "3 inch", "piece", 120, 180, 40, 10],
  ["DP-RL-9IN", "Paint Roller 9 inch", "Demo Paints", "accessory", "", "", "", "", "9 inch", "piece", 350, 500, 15, 4],
];

const DUMMY_CUSTOMERS: [string, string, string][] = [
  ["Ali Plumber (dummy)", "0300-0000001", "regular"],
  ["Ahmed Contractor (dummy)", "0300-0000002", "contractor"],
  ["Bilal Builders (dummy)", "0300-0000003", "shopkeeper"],
];

export const DEFAULT_OWNER = { username: "owner", password: "owner123", name: "Owner" };

export function seedIfEmpty(db: DB) {
  const userCount = (db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c;
  if (userCount > 0) return;

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const ownerUsername = process.env.OWNER_USERNAME ?? DEFAULT_OWNER.username;
    const ownerPassword = process.env.OWNER_PASSWORD ?? DEFAULT_OWNER.password;
    db.prepare(
      "INSERT INTO users(name, username, password_hash, role, created_at, must_change_password) VALUES (?,?,?,?,?,1)",
    ).run(DEFAULT_OWNER.name, ownerUsername, bcrypt.hashSync(ownerPassword, 10), "owner", now);

    const insCat = db.prepare("INSERT OR IGNORE INTO categories(name) VALUES (?)");
    DEFAULT_CATEGORIES.forEach((c) => insCat.run(c));
    const insUnit = db.prepare("INSERT OR IGNORE INTO units(name) VALUES (?)");
    DEFAULT_UNITS.forEach((u) => insUnit.run(u));

    db.prepare("INSERT INTO customers(name, is_walkin, created_at) VALUES ('Walk-in Customer', 1, ?)").run(now);

    if (process.env.SEED_DUMMY_DATA === "false") return;

    const insProd = db.prepare(
      `INSERT INTO products(name, code, category, unit, purchase_price, sale_price, quantity, reorder_level, is_dummy, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?)`,
    );
    const insMove = db.prepare(
      `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reason, user_id)
       VALUES (?,?, 'opening', ?, ?, 'Dummy opening stock', 1)`,
    );
    for (const [code, name, cat, unit, cost, price, qty, reorder] of DUMMY_PRODUCTS) {
      const r = insProd.run(name, code, cat, unit, cost * 100, price * 100, qty, reorder, now, now);
      insMove.run(r.lastInsertRowid, now, qty, qty);
    }
    // The older dummy "Paint" items belong to the Paints section too.
    db.exec("UPDATE products SET section = 'paint' WHERE is_dummy = 1 AND lower(category) LIKE '%paint%'");
    db.exec(`UPDATE products SET section = 'electric' WHERE is_dummy = 1 AND section = 'A' AND ${ELECTRIC_CATEGORY_SQL}`);
    const insPaint = db.prepare(
      `INSERT INTO products(name, code, brand, size, category, unit, purchase_price, sale_price, quantity, reorder_level, is_dummy,
                            section, paint_type, shade_name, shade_code, shade_color, finish, created_at, updated_at)
       VALUES (?,?,?,?, 'Paint', ?,?,?,?,?,1, 'paint', ?,?,?,?,?,?,?)`,
    );
    for (const [code, name, brand, type, shade, shadeCode, color, finish, pack, unit, cost, price, qty, reorder] of DUMMY_PAINTS) {
      const r = insPaint.run(name, code, brand, pack, unit, cost * 100, price * 100, qty, reorder,
        type, shade || null, shadeCode || null, color || null, finish || null, now, now);
      insMove.run(r.lastInsertRowid, now, qty, qty);
    }
    const insCust = db.prepare("INSERT INTO customers(name, phone, customer_type, is_dummy, created_at) VALUES (?,?,?,1,?)");
    DUMMY_CUSTOMERS.forEach(([n, p, t]) => insCust.run(n, p, t, now));
  });
  tx();
}

export const DEFAULT_CASHIER = { username: "cashier", password: "cashier123", name: "Cashier" };

/**
 * Owner's decision (15 Dec 2026): the shop has a separate Cashier login next to the Owner's.
 * Once per database, if there is no Cashier yet, one is made with the default password
 * (or CASHIER_USERNAME / CASHIER_PASSWORD). It must choose its own password at its first login.
 * If the Owner later turns the Cashier off, it is not made again.
 */
export function ensureDefaultCashier(db: DB) {
  if (db.prepare("SELECT 1 FROM app_settings WHERE key = 'migr_default_cashier'").get()) return;
  const hasCashier = db.prepare("SELECT 1 FROM users WHERE role = 'cashier'").get();
  const username = process.env.CASHIER_USERNAME ?? DEFAULT_CASHIER.username;
  if (!hasCashier && !db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) {
    db.prepare("INSERT INTO users(name, username, password_hash, role, created_at, must_change_password) VALUES (?,?,?,?,?,1)")
      .run(DEFAULT_CASHIER.name, username, bcrypt.hashSync(process.env.CASHIER_PASSWORD ?? DEFAULT_CASHIER.password, 10), "cashier", new Date().toISOString());
  }
  db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES ('migr_default_cashier', '1', ?)").run(new Date().toISOString());
}
