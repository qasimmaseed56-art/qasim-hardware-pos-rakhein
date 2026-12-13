# Qasim Hardware & Sanitary Store — POS, Stock & Khata

Browser-based shop software for one hardware & sanitary store: billing (POS), products & stock,
customer khata (udhaar), receipts, basic reports, day closing and Total Mall.
Built from the project specification (Phase 1 — core shop system).

Stack: **Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + SQLite (Node's built-in `node:sqlite`, nothing to compile)**.
Everything runs on one shop PC; other devices on the same Wi-Fi can open it in a browser.

---

## 1. Run it on the shop PC (pehli dafa)

Requirements: [Node.js 22.13 or newer](https://nodejs.org) (LTS recommended) and Git. Works on Windows, Linux and macOS.

> **Windows tip:** keep the project in a normal folder such as `C:\shop`, not inside OneDrive/Desktop. OneDrive syncing can lock files during install and build.

```bash
git clone https://github.com/qasimmaseed56-art/qasim-hardware-pos-rakhein.git
cd qasim-hardware-pos-rakhein
npm install
npm run build
npm start
```

Open **http://localhost:3000** and log in:

| Username | Password |
|---|---|
| `owner` | `owner123` |

**Change the password right away** from *Settings → Apna password badlein*.
(You can set a different first password with `OWNER_USERNAME` / `OWNER_PASSWORD` in `.env.local` before the first start — see `.env.example`.)

To open from a phone/tablet on the same Wi-Fi: `http://<shop-PC-IP>:3000`.

For development with live reload use `npm run dev` instead of build + start.

## 2. Users and roles

* Right now there is **one Owner** account, who does everything.
* When a cashier joins, go to **Settings → Naya user** and pick role **Cashier**. No code change is needed.
* Permissions are checked on the server for every action (`src/lib/permissions.ts`), not just by hiding buttons.

| | Owner | Cashier |
|---|---|---|
| Make bills, receive payments, khata wasooli, print receipt | ✅ | ✅ |
| See purchase price / profit / Total Mall | ✅ | ❌ |
| Add / edit products, change prices, adjust stock, import | ✅ | ❌ |
| Cancel a saved bill (with reason) | ✅ | ❌ |
| Sell below zero stock | ✅ (after a warning) | ❌ |
| Settings and users | ✅ | ❌ |

## 3. Dummy data → real data

The first start creates **30 dummy hardware/sanitary products and 3 dummy customers** (marked “dummy”) so you can try everything.

When you are ready for real data:
1. **Settings → Dummy data hatayein** (dummy products that were used in test bills are only switched off, so history stays correct).
2. **Products & Stock → Excel/CSV Import**: download the template, fill it in Excel, *Save As → CSV UTF-8*, upload, check the preview, save.
   Start with ~10 products, then import category by category. Wrong rows are shown with the reason and are never saved; an existing code is never overwritten.

For a completely fresh start (deletes everything!): stop the app, delete the `data/` folder, start again.

## 4. Backup and restore

```bash
npm run backup        # creates backups/shop-YYYY-MM-DD_HHMM.db (safe while the app is running)
```

Copy the `backups/` folder to a USB / Google Drive regularly.
**Restore:** stop the app, copy a backup file to `data/shop.db` (and delete `data/shop.db-wal` / `data/shop.db-shm` if present), start the app.
Test a restore once so you know it works.

## 5. Tests

```bash
npm test              # money, stock, khata, permissions, import rules
npm run typecheck
npm run lint
```

The tests cover the acceptance checks from the spec (section 13.1): the Rs 5,000 / 6,000 / 300 discount example
(customer pays 5,700, Owner sees profit 700, Cashier sees no cost), stock decrease, idempotent bills,
due-date reminders, oldest-bill-first payments, Total Mall formula, Owner-only cancellation with stock restore, CSV import validation.

## 6. What is in Phase 1 (this version)

* **Fixed side menu** in the order from the spec; minimal dashboard (New Sale, Search, Add Product, today's sales, collect-today).
* **New Sale**: search by name/code/barcode (a barcode scanner that “types + Enter” works), photo/list cards, +/- quantity,
  walk-in or saved customer, add customer inline, manual discount, cash/card/bank/Easypaisa/JazzCash, split payment,
  change calculation, udhaar with 7/15/30-day due date, stock warning, unique bill numbers (`QH-000001`), 80 mm receipt print/reprint.
* **Products & Stock**: add/edit/deactivate, units, categories, low-stock warning, Owner stock adjustment with reason, full stock history, CSV import.
* **Customers / Khata**: balances, *Aaj kis se lena hai* list (stays until paid), partial payments applied to the oldest bill first,
  ageing 0–30/31–60/61–90/90+, printable statement, ready reminder message to copy into WhatsApp.
* **Saved bills**: search, view, reprint, Owner cancel with reason (stock restored once, refund recorded, audit log).
* **Reports**: today / 7 days / this month / custom; sales, discount, udhaar given/received, money by payment method; profit for Owner only. Print / Save as PDF from the browser.
* **Total Mall** (Owner only): Σ quantity × purchase price, by category.
* **Day closing**: expected cash vs counted cash, difference saved.
* **Languages**: English / Roman Urdu / Urdu for the menu and main buttons (switch at the bottom of the menu, no restart).
* **Audit log** for price changes, stock adjustments, cancellations, payments and user changes.

### Not yet (next phases)

* Purchases, suppliers, GRN and supplier khata — **Phase 2** (for now, add new stock via *Stock theek karein*).
* Offline billing with later sync — the bill-saving API is already idempotent (`client_txn_id`), so an offline queue can be added without duplicate bills.
* Full Urdu translation of every screen, product photo upload (now a photo link), barcode label printing.
* AI Assistant and MCP server — **Phase 3**.

## 7. Project layout

```
src/lib/schema.ts            database tables (money is stored in paisa, never floating point)
src/lib/permissions.ts       Owner / Cashier permissions
src/lib/services/            business rules: sales, products, customers (khata), reports, users, import
src/app/actions/             server actions used by the screens (each checks the logged-in user)
src/app/(app)/               screens: sale, products, customers, bills, reports, total-mall, day-close, settings
src/app/receipt/[id]/        80 mm printable receipt (never shows cost/profit)
tests/                       automated tests
```
