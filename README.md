# Meezan Hardware and Paint Store — POS, Stock & Khata

Browser-based shop software for one hardware & sanitary store: billing (POS), products & stock,
customer khata (udhaar), purchases & suppliers, receipts, barcode labels, reports, day closing and Total Mall.
Built from the project specification (Phase 1 core system + Phase 2 purchases, offline billing, full translation).

Stack: **Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + SQLite (Node's built-in `node:sqlite`, nothing to compile)**.
Everything runs on one shop PC; other devices on the same Wi-Fi can open it in a browser.

---

## 1. Run it on the shop PC (pehli dafa)

Requirements: [Node.js 22.13 or newer](https://nodejs.org) (LTS recommended) and Git. Works on Windows, Linux and macOS.

> **Windows tip:** keep the project in a normal folder such as `C:\shop`, not inside OneDrive/Desktop. OneDrive syncing can lock files during install and build.

```bash
git clone https://github.com/qasimmaseed56-art/qasim-hardware-pos-rakhein.git
cd qasim-hardware-pos-rakhein
npm ci
npm run build
npm start
```

Open **http://localhost:3000**. The login screen has two buttons, **Owner** and **Cashier**; each has its own password:

| Login | Username | Starting password | Opens |
|---|---|---|---|
| Owner | `owner` | `owner123` | Owner dashboard: whole shop, charts, profit, settings |
| Cashier | `cashier` | `cashier123` | Bills, payments, udhaar, returns, day-closing cash count; sees stock, profit and purchase price (cannot change them) |

**At the first login each of them must choose a new password** before any other screen opens (a login that still uses a
starting password is sent to *Choose your own password*; the starting passwords cannot be set again).
After 5 wrong passwords in 15 minutes a login is locked for 15 minutes; every try, also a refused one, is listed under
*Settings → Wrong password attempts*. The Owner can open a locked Cashier login at once by setting a new password for it.
Owner: *Settings → Users → Set password* next to the Cashier (and *Change your password* for the Owner's own).
(You can set different first passwords with `OWNER_*` / `CASHIER_*` in `.env.local` before the first start — see `.env.example`.
A shop that already ran an older version gets the Cashier login once, on the first start after the update.)

To open from a phone/tablet on the same Wi-Fi: `http://<shop-PC-IP>:3000`.

For development with live reload use `npm run dev` instead of build + start.

### Windows: one setup file (easiest)

Download **MeezanPOS-Setup.exe** from the newest [release](https://github.com/qasimmaseed56-art/qasim-hardware-pos-rakhein/releases)
and open it. No Node.js, Git or black window is needed. Windows may say *"Windows protected your PC"* because the file has no
paid signature: **More info → Run anyway**.

* If the shop already used START.bat on this PC, the setup asks for that old folder and brings all its data along. The old
  folder stays as it is; its START.bat then only says that the data has moved.
* **Meezan POS** on the desktop opens the software in its own window. Closing that window makes a last backup copy and stops it.
* **Print** goes straight to the PC's default printer. *Settings → Print* turns this off.
* **Update:** open the newer MeezanPOS-Setup.exe. Data, backups and bill PDFs live in `C:\MeezanPOS` and are never touched by an
  update or by removing the program.
* If something is wrong, `C:\MeezanPOS\logs\shop.log` says what happened. Google Drive keys go in `C:\MeezanPOS\.env.local`.

The setup file is built and tried on a real Windows by `.github/workflows/windows.yml` (`windows/check.ps1` lists the checks);
its parts are in `windows/`. Each push to `main` makes a new release.

### Windows: double-click files (the older way, still works)

* **START.bat** — starts the app and opens the browser (installs and builds the first time by itself).
* **UPDATE.bat** — downloads the newest version, installs, builds and starts. Close the running app window first.

### Updating to a new version (by hand)

Stop the app (Ctrl + C), then run these one at a time:

```
git checkout -- package-lock.json
git pull
npm ci
npm run build
npm start
```

`npm ci` installs exactly the versions in `package-lock.json` and never changes that file, so the next `git pull` cannot stop with
"Your local changes to the following files would be overwritten by merge: package-lock.json".
The first line throws away any change npm made to that file earlier (it never holds shop data).

Your data in `data/shop.db` is kept; new tables are added automatically on start.

## 2. Users and roles

**Final role decision (owner, 16 Dec 2026): only two roles, Admin/Owner and Cashier.** There are no Manager,
Storekeeper or Accountant roles.

* **Owner** can do everything. **Cashier** makes bills and handles money at the counter. Each logs in with their own password.
* More cashiers: **Settings → New user**, role **Cashier**. The Owner can set a new password for any login from Settings.
* Permissions are checked on the server for every action (`src/lib/permissions.ts`), not just by hiding buttons.
  The Cashier gets exactly `CASHIER_PERMISSIONS` in that file; everything else (`OWNER_ONLY`) is for the Owner only.
* No one can permanently delete a bill or any financial record. A wrong bill is edited (with a reason) or cancelled
  (Owner, with a reason); the old bill always stays, marked and linked.

| | Owner | Cashier |
|---|---|---|
| Make, hold and print bills; quotations | ✅ | ✅ |
| Payments: cash, Easypaisa, JazzCash, card, bank, split payment | ✅ | ✅ |
| Give udhaar and receive udhaar (khata) payments | ✅ | ✅ |
| Customer returns, exchanges and refunds | ✅ | ✅ |
| Count cash at day closing | ✅ | ✅ |
| See stock quantity (Products & Stock, Paint shades) | ✅ | ✅ |
| Reprint a barcode label exactly as last printed (every print recorded on the Labels page) | ✅ | ✅ |
| Print a new barcode label (first label, new barcode or new price) | ✅ | ❌ |
| See profit (bill profit panel, bill page, dashboard, reports) | ✅ | ✅ |
| See purchase price | ✅ | ✅ (cannot change it) |
| Edit a saved bill — written reason required; who and when recorded automatically; original bill and full edit history stay visible | ✅ | ✅ |
| Expenses (a Cashier must write the reason; the Owner sees the Cashier's expenses separately on Day Closing) | ✅ | ✅ |
| Sell below zero stock (after the warning, with a written reason; listed for the Owner on Products & Stock and the dashboard until the stock is fixed) | ✅ | ✅ |
| Change purchase price or sale price, special rates | ✅ | ❌ |
| Add / edit / deactivate / import products, paint formulas | ✅ | ❌ |
| Adjust stock | ✅ | ❌ |
| Supplier purchases, receiving, supplier payments and returns | ✅ | ❌ |
| Total Mall (and any stock value at purchase price) | ✅ | ❌ |
| Cancel a saved bill (with reason) | ✅ | ❌ |
| Reopen a closed day | ✅ | ❌ |
| Settings, users / logins and passwords | ✅ | ❌ |
| Backup, full Excel download, Google Drive, restore | ✅ | ❌ |

## 3. Dummy data → real data

The first start creates **30 dummy hardware/sanitary products and 3 dummy customers** (marked “dummy”) so you can try everything.

When you are ready for real data:
1. **Settings → Dummy data hatayein** (dummy products that were used in test bills are only switched off, so history stays correct).
2. **Products & Stock → Excel/CSV Import**: download the template, fill it in Excel, *Save As → CSV UTF-8*, upload, check the preview, save.
   Start with ~10 products, then import category by category. Wrong rows are shown with the reason and are never saved; an existing code is never overwritten.

For a completely fresh start (deletes everything!): stop the app, delete the `data/` folder, start again.

## 4. Backup and restore

Open **💾 Backup** in the menu (Owner only). Every backup is two files with the date in the name, kept in `backups/`:
the **database file** (`shop-….db`, everything, used to restore) and an **Excel file** (`meezan-hardware-….xlsx`, to look at)
with the sheets from the new SRS: Stock – Section A, Stock – Paints, Sales, Purchases, Customers & Udhaar, Suppliers & Payables,
Expenses, Day Closing (money in rupees).

* **Backup now** and **Download Excel** buttons.
* **Daily automatic backup** at the time you choose (default 21:30). If the PC was off at that time, it is made as soon as the app runs that day.
* **Quick copy** every hour, when the day is closed and when the software is shut, if something changed (newest 24 kept).
* **Second place (USB)**: choose a folder on a USB or another disk; every backup and quick copy is also put there by itself.
* **Google Drive**: once connected, every backup goes to the folder *Meezan Hardware and Paint Store Backup* in your own Drive (a shop that already used *Qasim Hardware POS Backup* keeps that folder) (shared with nobody;
  the app can only see files it made). No internet? Billing goes on; waiting backups are sent by themselves when the internet is back.
  Once a backup is on Drive, only the newest 30 are kept on the PC; Drive keeps all of them.
* **Restore**: press *Restore* next to a backup (on this PC or in the Google Drive list) and type your password.
  A copy of the current data is saved first ("Before restore"), so a restore can be undone. Everyone logs in again afterwards.
* Without the app running (e.g. it does not start): stop it, then `npm run restore -- backups/shop-….db`.
* **No logins or Drive sign-in inside a backup**: a backup file never contains login sessions or the Google Drive sign-in
  (refresh token). A restore from the Backup page keeps this PC's Drive connection; after `npm run restore` connect Drive again.
  Backups made before 17 Dec 2026 may still contain them: keep those files private.
* **Data from the old store software** (owner's request, 16 Dec 2026): *Backup → Bring in data from the old software*, choose its backup file
  (`store-backup-….json`), check the counts, type your password and confirm. All products, customers, bills, khata, purchases and suppliers
  in this software are replaced by the file's data; logins stay. A "Before restore" backup is made first, so *Restore* undoes it.
  Products keep their stock and prices (all in the Paints section), old bills keep their numbers (`INV-…`, `B-…`), a "previous balance"
  on an old bill becomes a separate udhaar entry `BAQAYA-…` (udhaar only, not a sale), and supplier invoices/payments give the same supplier balance.
  `npm run backup` still makes a database copy from the command line.

### Setting up Google Drive (one time, about 10 minutes, on the shop PC)

1. Open <https://console.cloud.google.com/> with the shop owner's Google account and create a project (e.g. "Meezan Hardware POS").
2. *APIs & Services → Library* → search **Google Drive API** → **Enable**.
3. *Google Auth platform* (OAuth consent screen): app name "Meezan Hardware POS", user type **External**, your email. Under *Data access* add the scope
   `.../auth/drive.file`. Under *Audience* press **Publish app** (status *In production*). This scope needs no Google review;
   while the app is still "Testing", Google stops the access after 7 days.
4. *Clients → Create client* → type **Desktop app** → Create. Copy the **Client ID** and **Client secret**.
5. Put them in `.env.local` next to the app and restart it:
   ```
   GOOGLE_CLIENT_ID=....apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=....
   ```
6. On the shop PC open **http://localhost:3000/backup** → **Connect Google Drive** → choose the account → Allow
   (Google may say the app is not verified: *Advanced → Go to Meezan Hardware POS*). The page shows "Connected".

**New or repaired computer:** install the app, use the same two lines in `.env.local`, log in with the first password,
connect the same Google account on the Backup page, press *Show list* under "Backups on Google Drive" and restore the newest one.
Then log in with your usual password.

## 5. Tests

```bash
npm test              # money, stock, khata, permissions, import rules
npm run typecheck
npm run lint
```

The tests cover the acceptance checks from the spec (section 13.1): the Rs 5,000 / 6,000 / 300 discount example
(customer pays 5,700, profit 700), stock decrease, idempotent bills,
due-date reminders, oldest-bill-first payments, Total Mall formula, Owner-only cancellation with stock restore, CSV import validation,
the final Owner / Cashier rules (`tests/roles.test.ts`: Cashier sees profit and purchase price, edits a bill only with a reason,
cannot change prices, adjust stock, do supplier purchases/payments, see Total Mall, open settings/users/backup or delete anything),
purchase receiving / supplier payables / returns, and offline bills syncing once without duplicates.

## 6. What is in this version

**Phase 1**
* **Fixed side menu** in the order from the spec; minimal dashboard (big billing buttons, Search, Add Product, today's sales, collect-today).
* **New Sale**: search by name/code/barcode (a barcode scanner that “types + Enter” works), photo/list cards, +/- quantity,
  walk-in or saved customer, add customer inline, manual discount, cash/card/bank/Easypaisa/JazzCash, split payment,
  change calculation, udhaar with 7/15/30-day due date, stock warning, unique bill numbers (`MH-000001`; bills made before the rename keep their old `QH-` numbers), 80 mm receipt print/reprint.
* **Products & Stock**: add/edit/deactivate, units, categories, low-stock warning, Owner stock adjustment with reason, full stock history, CSV import.
* **Customers / Khata**: balances, *Aaj kis se lena hai* list (stays until paid), partial payments applied to the oldest bill first,
  ageing 0–30/31–60/61–90/90+, printable statement, ready reminder message to copy into WhatsApp.
* **Saved bills**: search, view, reprint, Owner cancel with reason (stock restored once, refund recorded, audit log);
  Owner or Cashier edit with a mandatory reason (old bill kept and linked, who / when / why shown in the bill's record).
* **Reports**: today / 7 days / this month / custom; sales, discount, udhaar given/received, money by payment method; profit for Owner and Cashier.
* **Total Mall** (Owner only) and **Day closing** (expected vs counted cash).

**Phase 2**
* **Purchases & Suppliers** (Owner only): supplier records; purchase order → *Receive goods (GRN)* with quantity/cost corrections,
  or record goods that already arrived in one step; stock goes up and the product's purchase price becomes the new cost (audited);
  supplier payments (cannot exceed what is owed), supplier returns (stock and balance go down), supplier statement,
  total payables. Purchases and supplier payments appear in Reports; cash paid to suppliers is taken out of Day Closing.
* **Offline billing**: if the device loses its connection to the shop computer, *Complete Sale* still works — the bill is saved
  on that device with a temporary number (`OFF-…`) and a red banner shows it is waiting. When the connection returns it is sent
  automatically (or with *Send now*) and gets a real bill number. Each bill has a unique id, so retries never make duplicates.
  The bill keeps the time and price the customer saw; if stock ran short meanwhile it is still recorded and written to the audit log.
  Unsynced bills are not in reports until they arrive. On the shop PC itself (`localhost`) the New Sale page can also be reopened while offline.
* **Full translation**: every screen and message in **English, Roman Urdu and Urdu** (Urdu shows right-to-left). Switch at the bottom of the menu.
  Product names stay as you type them. The printed receipt stays in English/Roman Urdu, which thermal printers handle reliably.
* **Barcode labels**: pick products and how many labels; prints 50 × 25 mm labels with a Code 128 barcode (the product barcode, or its code),
  name and price. Any USB scanner reads them straight into the New Sale search box.

**New SRS — step 1** (Dec 2026, building on both specifications)
* **Bill profit panel** on New Sale: purchase total, sale total, profit before/after discount, the most discount without loss; never printed.
* **Hold bill**: park a bill (with a name/note) and continue it later; nothing is sold until it is completed.
* **Screen lock** after 5 minutes without use (`LOCK_MINUTES` in `.env.local`, 0 = off); the half-made bill stays; the user's own password opens it.
* **Wrong password attempts** are recorded and listed in Settings (the password itself is never saved).
* **Brand and size** on products (form, list, search, CSV import columns `brand`, `size`; old files still work).
* **Units** added: pair, packet, gram, gallon (existing shops get them automatically).
* **Customer type** (regular, contractor, shopkeeper, walk-in) and **address**; customer details can be edited.
* **Below-cost warning** on the product form and on the bill.
* **Receipt** shows the customer's total remaining udhaar and "Aap ko Rs X discount mila!".

**New SRS — step 2**
* **Customer return** against the original bill (*Saved Bills → bill → Return / Exchange*): pick how many come back and a reason.
  Stock goes back; the value (bill discount shared over items, in whole rupees) first clears that bill's udhaar, the rest is paid back.
  Never more than was sold; a bill with a return can no longer be cancelled.
* **Exchange**: the returned items and the new items on one screen; the screen shows what to take from or give to the customer.
  If the new bill fails (e.g. no stock), nothing is saved.
* **Expenses** menu: rent, electricity, transport, tea, repairs, salary, other. Cancelled with a reason, never deleted.
* **Reports**: customer returns, expenses, profit after returns and **net profit after expenses**.
* **Day closing**: full day summary; cash expenses and cash refunds are taken out of the expected cash.
  After closing, nothing new can be saved for that day until the Owner reopens it with a reason (bills synced from offline devices still arrive).

**New SRS — step 3: Paints section**
* **Two sections**: *Sanitary / Hardware / Electric* and *Paints*. Two big coloured buttons on the dashboard and in the menu.
  Each product belongs to one section; a bill has items from one section only. Paints bills have their own colour.
  When upgrading, products in a category with "paint" in its name move to Paints once (you can move any product later on its edit page).
* **Paint details** on the product: paint type, shade name, shade code, colour (for a colour box), finish, base, batch no., expiry.
  Make each pack size (1 L, 4 L, gallon) its own product with the same brand + shade; they show together as one shade.
* **Paints bill**: colour boxes, search by shade name/code/brand/size (an exact shade code adds the tin straight away),
  and a **mixing / formula note** on each tinted line, filled from the saved formula. The note prints on the receipt and is kept in the customer's khata.
* **Paints page**: all shades with stock per pack size, a page per shade, **tinting formulas** (Owner adds/changes; same shade + pack is updated, not duplicated),
  **expiry list** (expired or within 60 days) and **paint low stock**. The dashboard shows a small alert when there is any.
* **Reports** for the whole shop, Section A or Paints, plus **most sold shades and pack sizes**. **Day closing** shows cash per section.
  Customer khata shows the Section A / Paints share of the udhaar. Exchange stays in the original bill's section.

**New SRS — step 4: Backup on Google Drive**
* Database file + Excel sheets (SRS 6.1) on the PC and on the owner's Google Drive; daily automatic backup at the owner's time;
  sent later when there is no internet; every backup kept with its date; restore from the PC or from Drive with the Owner's password
  and a safety copy first; full Excel download. Owner only. See section 4.

### Specifications and plan

All specifications live in [`docs/`](docs/README.md): the original blueprint, the new SRS (PDF), the decisions where they differ,
the build order, and the owner's **AI Basic Actions** list for Phase 3 ([docs/AI-ACTIONS-SPEC.md](docs/AI-ACTIONS-SPEC.md)).

### Not yet (next phases)

* Automatic WhatsApp sending (needs an approved WhatsApp Business setup), product photo upload (now a photo link).
* AI Assistant and MCP server — **Phase 3**, exactly as listed in [docs/AI-ACTIONS-SPEC.md](docs/AI-ACTIONS-SPEC.md).

## 7. Project layout

```
src/lib/schema.ts            database tables (money is stored in paisa, never floating point)
src/lib/permissions.ts       Owner / Cashier permissions
src/lib/services/            business rules: sales, products, customers (khata), purchases & suppliers, reports, users, import
src/lib/i18n.ts              all screen text in English / Roman Urdu / Urdu
src/lib/messages.ts          translations of server messages
src/lib/offline.ts           offline bill queue (browser)
src/lib/barcode.ts           Code 128 barcode generator
src/app/actions/             server actions used by the screens (each checks the logged-in user)
src/app/(app)/               screens: sale, products, customers, purchases, bills, reports, total-mall, day-close, labels, settings
src/app/receipt/[id]/        80 mm printable receipt (never shows cost/profit)
tests/                       automated tests
```
