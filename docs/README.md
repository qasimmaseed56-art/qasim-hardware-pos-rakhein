# Specifications

The software is built from **both** of these documents together (owner's decision, 14 Dec 2026):

| File | What it is |
| --- | --- |
| [Blueprint-2026-12-13-qasim-hardware.docx](Blueprint-2026-12-13-qasim-hardware.docx) | Original project specification and development blueprint (Phase 1 + 2 were built from it; AI/MCP = Phase 3). |
| [SRS-v1-2026-12-12-hardware-store-pos.pdf](SRS-v1-2026-12-12-hardware-store-pos.pdf) | New SRS: Section A (Sanitary / Hardware / Electric) and a separate Paints section, returns, expenses, backup, reports. |
| [AI-ACTIONS-SPEC.md](AI-ACTIONS-SPEC.md) | Owner's AI Basic Actions list — **Phase 3, not built yet**. |

## Decisions where the two documents differ

* One person runs the software for now: no separate Manager / Storekeeper / Accountant logins yet.
* The bill profit panel (cost, sale, profit, discount) is shown to whoever makes the bill; the receipt never shows cost or profit.
* Dashboard keeps the big buttons from the blueprint, with small cards and alerts under them.
* **Three separate sections** (owner's decision, 15 Dec 2026): 🔧 Hardware / Sanitary, 💡 Electric and 🎨 Paints. Each has
  its own bill, stock tab, bill list, report tab, cash on the day close and balance on the customer khata. One bill holds
  items of one section only. Existing items whose category looks electrical (wire, cable, switch, light, bulb, bijli) were
  moved to Electric once; the section of any item can be changed on its edit page.
* The side menu is grouped (Make a bill · Shop · Accounts · Settings) so no screen appears twice.
* **Cashier runs the shop** (owner's decision, 16 Dec 2026): the Owner is not always there, so the Cashier can do
  everything, profit, purchase price, reports and Total Mall included. Only cancelling or editing a saved bill, reopening a
  closed day, settings, logins / passwords and backup / restore stay with the Owner (`OWNER_ONLY` in
  `src/lib/permissions.ts`). Where AI-ACTIONS-SPEC.md says the AI must hide profit / purchase price / Total Mall from a
  Cashier, the AI follows these same permissions instead.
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
