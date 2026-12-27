# Specifications

The software is built from **both** of these documents together (owner's decision, 14 Dec 2026):

| File | What it is |
| --- | --- |
| [Blueprint-2026-12-13-qasim-hardware.docx](Blueprint-2026-12-13-qasim-hardware.docx) | Original project specification and development blueprint (Phase 1 + 2 were built from it; AI/MCP = Phase 3). |
| [SRS-v1-2026-12-12-hardware-store-pos.pdf](SRS-v1-2026-12-12-hardware-store-pos.pdf) | New SRS: Section A (Sanitary / Hardware / Electric) and a separate Paints section, returns, expenses, backup, reports. |
| [AI-ACTIONS-SPEC.md](AI-ACTIONS-SPEC.md) | Owner's AI Basic Actions list — **Phase 3, not built yet**. |

## Decisions where the two documents differ

* **Only two roles: Admin/Owner and Cashier** (final role decision, 16 Dec 2026). No Manager / Storekeeper / Accountant logins.
* The bill profit panel (cost, sale, profit, discount) is shown to whoever makes the bill; the receipt never shows cost or profit.
* Dashboard keeps the big buttons from the blueprint, with small cards and alerts under them.
* **Three separate sections** (owner's decision, 15 Dec 2026): 🔧 Hardware / Sanitary, 💡 Electric and 🎨 Paints. Each has
  its own bill, stock tab, bill list, report tab, cash on the day close and balance on the customer khata. One bill holds
  items of one section only. Existing items whose category looks electrical (wire, cable, switch, light, bulb, bijli) were
  moved to Electric once; the section of any item can be changed on its edit page.
* The side menu is grouped (Make a bill · Shop · Accounts · Settings) so no screen appears twice.
* **Final role decision (owner, 16 Dec 2026)** — replaces the earlier "Cashier runs the shop" note:
  * **Admin/Owner** can do everything: products add / edit / delete / import, purchase and sale prices, stock adjustment,
    supplier purchases and payments, Total Mall, all reports, settings, users, backup, reopening a closed day.
  * **Cashier can**: make, hold and print bills; take cash, Easypaisa, JazzCash, card, bank and split payments; give udhaar
    and receive udhaar payments; customer returns / refunds; count cash at day closing; see stock quantity, profit and
    purchase price; edit a saved bill **only with a written reason** (who and when are recorded automatically, the
    original bill and the full edit history stay visible).
  * **Cashier cannot**: change purchase or sale price; add / edit / delete / import products; adjust stock; do supplier
    purchases or supplier payments; see Total Mall; open settings, users or backup; permanently delete any bill or
    financial record (no role can — bills are edited or cancelled, never removed).
  * Follow-up decisions (same day): "money stuck in stock" is Owner only; the Cashier can only **reprint** a barcode
    label exactly as last printed (a new label, new barcode or new price is Owner only) and every label print is saved;
    a Cashier's expense needs a written reason and the Owner sees the Cashier's expenses separately on Day Closing; a sale
    below zero stock needs the warning and a written reason and is listed for the Owner until the stock is fixed; a paid
    bill shows "Paid" instead of an empty due date; the AI Assistant menu is hidden until the AI is built; the shop name is
    "Meezan Hardware and Paint Store" everywhere (the Google Drive folder made under the old name keeps being used).
  * **Bill powers** (27 Dec 2026): the Owner can type a different price for an item on one bill (the product keeps its own
    price); a bill discount can be typed in rupees or percent; an item that is not in the product list ("Bahar ki cheez")
    can be billed by name and price without stock, and counts no profit when its purchase price is not written. In
    Settings the Owner can set the Cashier's largest discount and whether they may bill outside items; beyond that an
    Owner types their password on the Cashier's screen, and who approved is recorded. No limit is set until the Owner does.
  * After "Complete Sale" the receipt is shown on the same screen and prints with one click (or by itself, if ticked on
    that computer). Every new bill is also saved by itself as a PDF on the shop PC, `bill-pdf/2026-12/MH-000072.pdf`
    unless the Owner picks another folder in Settings; a cancelled bill's PDF is written again, marked CANCELLED. While
    the folder is away (a USB), bills wait and are saved when it is back. The PDF never shows cost or profit.
  * The Owner writes the shop's name, second line, phone, address, logo, receipt footer and the software's colour in
    Settings (`src/lib/services/shop-profile.ts`); they are used on every screen, receipt, PDF, quotation and message.
    Until then the values in `src/lib/shop.ts` are used. A backup restored on a new PC brings them along.
  * 27 Dec 2026: any colour can be picked for the buttons and another for the menu (`src/lib/theme.ts` keeps the words
    readable). The side menu is short: daily screens first, the rest under "More", one "New Sale" with a tab per section.
    The dashboard shows four large numbers, moving charts, today's money line by line, low stock and late udhaar; the
    other details open on request. The stock list shows a red / amber / green bar and the margin (share of the sale price).
  * 27 Dec 2026: the Owner has an Activity Log screen (`src/lib/services/activity.ts`): who did what and when, with the old
    and new value, a link to the record, and a "Needs a look" filter for cancelled bills, changed prices, corrected stock,
    wrong passwords and the like. Nothing on it can be changed or deleted. A supplier's name, phone and note can be
    corrected. A product's photo comes from the computer or the phone's camera, is made small in the browser, and is kept
    in the database so every backup carries it.
  * 27 Dec 2026: beside the daily backup there is a quick copy of the database every hour, when the day is closed and when
    the software is shut (only if something changed, newest 24 kept), and a second folder such as a USB that gets every
    backup and quick copy (`src/lib/services/backup-copies.ts`). While the USB is away nothing is lost: it is filled when it
    is back, and the dashboard says so after a day. Both can be restored from the Backup screen, also on a new PC.
  * 27 Dec 2026: the Owner can give a login a 4-digit PIN for the login screen and the screen lock (`src/lib/services/pin.ts`).
    After 5 wrong tries the PIN stops until that login uses its password; easy ones (1234, 0000) are refused; a new password
    from the Owner takes the PIN away. The Owner's approval on a Cashier's screen still needs the password. The bill screen
    has short sounds (item added, mistake, bill saved) that can be turned off on each computer.
  * 27 Dec 2026: Windows gets one setup file (`windows/`, built by `.github/workflows/windows.yml`): Node.js inside, no black
    window, its own window through Edge or Chrome, print without the print window (Owner can turn it off). The program and the
    shop's data are in separate folders, so an update or removal cannot touch the data. START.bat keeps working.
  * Every rule is enforced on the server (`CASHIER_PERMISSIONS` / `OWNER_ONLY` in `src/lib/permissions.ts`), proved in
    `tests/roles.test.ts`. Where the SRS or AI-ACTIONS-SPEC.md says profit or purchase price is hidden from the Cashier,
    this decision wins: the Cashier sees them (but never Total Mall), and the AI follows these same permissions.
* Backup will be both: the database file (for full restore) and Excel sheets (for viewing) on Google Drive.

## Build order

1. ✅ Profit panel, hold bill, screen lock, login record, brand/size, units, customer type/address, below-cost warning, udhaar on receipt
2. ✅ Customer return and exchange, expenses, day summary and day lock
3. ✅ Paints section (two sections, shades, colour boxes, mixing formulas, expiry, paint low stock, shade report, cash per section)
4. ✅ Google Drive backup and restore (database file + Excel sheets, daily at the owner's time, sent later without internet, restore with password and safety copy)
5. ✅ Contractor / shopkeeper / regular-customer rates, quotation (print, turn into a bill at the quoted price), dashboard cards and alerts, purchase transport cost shared into each item's cost, and a suggested new sale price when buying
6. ✅ More reports: best selling, slow stock (30/60/90/180 days, money stuck), expense report, work per login, paint shades, click any total to see its bills, Excel download of the report
6b. ✅ Three separate sections (Hardware / Sanitary, Electric, Paints), grouped menu, app review fixes
7. AI assistant — see [AI-ACTIONS-SPEC.md](AI-ACTIONS-SPEC.md)

## Optional, later (owner's decision, 14 Dec 2026)

* **Online server** for syncing the shop data and viewing it from outside the shop. Optional future work, not part of the
  current steps. Until then the shop PC is the only place the data lives, and the Google Drive backup (step 4) is the
  copy the owner can open from anywhere.
* The **AI assistant and MCP server** (step 7) also come later, exactly as listed in [AI-ACTIONS-SPEC.md](AI-ACTIONS-SPEC.md).
