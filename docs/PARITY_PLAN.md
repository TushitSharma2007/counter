# Counter vs Petpooja: what we have, what's missing, build order

This plan comes from the Petpooja POS screens and the "10 NO. FINAL OUTLE.xlsx" workbook at Coffee Century's 10 No. outlet (photographed 3 Dec 2026). The aim is to match every feature they use and then go past it. We don't copy their look.

Key: **Have** = built and live · **Part** = partly built · **New** = to build.

## 1. Billing screen

| Petpooja | Counter | Notes |
|---|---|---|
| Dine-in / Delivery / Pick up | Have | Counter also has a "counter" order type |
| Customer mobile, name | Have | |
| Customer address and locality (delivery) | Not needed | Deliveries go through Zomato and Swiggy, not the outlet's own riders (owner, 7 Dec) |
| Item search, category rail, item grid | Have | |
| Save · Save & Print · Save & eBill | Part | Print and WhatsApp share exist. Add "Save" (unpaid, open bill) and an eBill: a bill link sent by WhatsApp/SMS |
| KOT · KOT & Print | **New** | See §2 |
| Hold | Have | |
| Split | Have | Split payment exists. Add **split bill** (one table, several bills) |
| Advance order | **Have** (7 Dec) | Date, time, note and advance taken; waits under Running; the advance pays first on its bill, any excess is given back; cancelling gives the advance back |
| Not paid / Cash / Card / UPI / More, "It's paid" | Part | Add "Not paid" (pay later the same day, closed before day close) and **Due** (see §4) |
| Discount per item | Have, and better | Tap a line in the bill → % or ₹ discount with a reason. Petpooja can't do this. |
| Bill discount, role limits, manager PIN | Have | |
| Item notes | Have | |
| Tables | Part | Table number exists. Add a **table map**: tables per outlet, occupied/free, move or merge tables |

## 2. KOTs — built 7 Dec 2026 (reverses the 10 Nov decision to have no KOT or kitchen display)

- **A KOT is a ticket for the kitchen or bar.** It is printed or shown on screen when items are sent, before the bill.
- **CRUD:**
  - create a KOT from the cart;
  - add more items as a new KOT on the same order;
  - edit a KOT (change qty, remove an item with a reason; a cancel needs a manager PIN once it's printed);
  - cancel the KOT;
  - reprint it.
- **Numbering:** one KOT number series per outlet per day (KOT 1, 2, 3…).
- **Live View** (like Petpooja's): a card per open order with a running timer and statuses: *New → Preparing → Ready → Dispatched/Served*.
  - Custom order statuses per outlet.
  - Works on any screen, so a spare tablet can be the kitchen display.
- **Printing:** KOT print layout (58/80 mm, large item text). Print routing per category (coffee to the bar, food to the kitchen) is a later step.
- **Reports:** KOT cancellations and edits go in the audit log and a report.

## 3. Orders list and live view

| Petpooja | Counter |
|---|---|
| Orders list: all / dine-in / delivery / pick-up; saved, printed, cancelled, paid; edit, reprint, cancel | Part: Bills list with reprint and void; **edit a paid bill** built 7 Dec (change payment mode with a manager PIN, or void and bill again with changes). Add filters |
| Online orders tab | **To build**: Zomato and Swiggy orders (see §11) |
| Get past orders | Have (bills by date) |
| Delivery boys, assign an order, assignee-wise summary | Not needed: Zomato/Swiggy deliver (owner, 7 Dec) |

## 4. Payments and cash

| Petpooja | Counter |
|---|---|
| Cash flow (cash in/out) | Have (shift cash in/out) |
| Expense, with reason, explanation, employee and "paid from" | **Have** (8 Dec): expenses, and "Cash out → Expense" at the counter takes it from the drawer and puts it in Expenses too |
| Withdrawal (owner takes cash) | **Have** (8 Dec): "Cash out → Owner took cash" |
| Cash top-up | **Have** (8 Dec): "Cash in → Change top-up" |
| Currency conversion | Not needed for an Indian kiosk; skip unless asked |
| Due payment (customer pays later) | **Have** (7 Dec): "On due" at payment (whole or split part), Dues at the counter to take it back (any mode, part payments), the Dues list in Customers with CSV |
| **Denomination count** (the workbook's opening/closing sheet) | **Have** (8 Dec): see §7.1 |

## 5. Menu, inventory and costing

| Petpooja | Counter |
|---|---|
| Menu, item on/off, tax, discount presets | Have, except **discount presets** (named discounts such as "Staff 20%") |
| Counter management (several billing counters per outlet) | Have (one device = one counter, own bill series) |
| Inventory: raw materials, recipes, auto deduction | Have: recipes per item, per size and per add-on; stock taken out when a bill syncs |
| **Cost management** | Have (built 8 Dec): cost, price without GST, profit and food cost % per item and size, flags for no recipe and over 35%; **profit by item** from real sales, costed with the stock cost at the moment of sale |
| SOP per menu item | Have (built 8 Dec): "How to make" written by the owner in the recipe dialog, for items and batches made here; the kitchen view has a How to make list and a button on each ticket line that has one |
| Production execution (raw → semi-finished, e.g. cold brew concentrate, syrups) | Have (built 8 Dec): a material can be *made here* with a batch recipe; Make a batch takes its inputs out and puts the batch in at their cost, so drinks using it are costed through it |
| Opening–closing stock report | Have (built 8 Dec): per material at an outlet for today, yesterday, 7 days or this month: opening, bought, made, received, sold, used in batches, wasted, sent, count difference, closing, valued at cost; CSV |
| Indent management (calculate what to order) | **New**: pick items or use par levels → the materials and quantities to order, and send it to the store/vendor |
| Store (central store → outlets) | Part: transfers exist. Add a central store as a location |

## 6. Reports (Petpooja's list → ours)

- **Have:**
  - category summary, item summary, sales summary (bill-wise), employee (staff-wise) summary, payment mix, hourly;
  - discount report, void report, GST summary;
  - **built 9 Dec:** executive sales report (the Summary tab: sales, payment modes with dues and advances, money received outside bills, order types, cash in drawers, expenses, items taken off tickets), variation summary (Sizes), counter (device) summary, order-type summary, cancelled KOTs (every item taken off a sent ticket, with who and why).
- **New:**
  - order report (order-wise status and collection);
  - group summary;
  - cover/pax summary (dine-in);
  - tip summary;
  - locality-wise summary;
  - NC (no-charge) items and price-changed-at-billing list;
  - assignee (delivery) summary.
  - Pax, tips, localities, no-charge items and delivery assignees aren't recorded at billing yet, so these wait until billing captures them.
- **All reports:** time-wise view, print, CSV and **Excel (built 9 Dec)**: every table downloads as .xlsx (numbers stay numbers, amounts formatted, header frozen), and "Whole report in Excel" gives one workbook with a sheet per table, the Summary first. The writer is our own (`apps/pos/src/lib/xlsx.ts`, no dependency).

## 7. The Excel workbook, built in (to confirm with the café)

### 7.1 Daily cash reconciliation (the OPENING/CLOSING sheet)

- **Opening and closing cash** are counted **by note and coin**: ₹500, 200, 100, 50, 20, 10, 5, 2, 1 × count = value, which gives a total.
- **POS figure vs actual,** side by side for cash, UPI and card. Actual cash = closing count − opening count (adjusted for expenses and withdrawals paid from the drawer). Actual UPI comes from the bank/UPI app.
- **Difference** per mode, highlighted when it isn't zero, plus a FINAL row.
- **In Counter (built 8 Dec):** a denomination pad when starting and closing the day (type the count or tap −/+, it multiplies); UPI received and the card machine's total typed at close (blank = not checked); a POS / Actual / Difference table per mode with a Final row on the close screen, the closed-day screen, the printed slip and the log book. Both note counts are kept.
- **How "actual" works here:** the drawer's POS figure already includes opening cash, receipts, top-ups, withdrawals and drawer expenses, so actual cash is simply the closing count (no subtraction needed). POS UPI/card = sales plus dues and advances taken that way.

### 7.2 Cup stock reconciliation (the "FINAL CUP CLOSING" sheet)

- **Cups are tracked by size:** 360, 350, 240 and 150 ml, per day.
- **Our reading of the columns** (the first four confirmed 7 Dec; the expected-vs-actual pair is still being checked with the café):
  - DIS = cups issued to the counter that day (e.g. 71/100/125/92 = 388);
  - P.C / PET = cups used according to POS sales;
  - W.C = wasted cups;
  - R.C / F.C = remaining / final counted;
  - T.O.C / A.T.C = expected vs actual total closing.
- **The sheet:** each size gets an expected vs counted line, and red marks a mismatch. A monthly sheet adds up the days.
- **In Counter:** cups are just inventory materials (one per size), and every recipe takes its cup. The opening–closing stock report (§5) then produces exactly this sheet automatically, with a daily cup count screen for staff.

## 8. Daily summaries and live Google Sheets

| Want | How (free where possible) | Catch |
|---|---|---|
| Daily summary by **email** and **Telegram** | **Built 8 Dec.** `daily-summary` edge function, woken hourly by GitHub Actions; Brevo or Resend free tier; one Telegram bot | Email: Brevo needs a verified sender address; Resend needs a verified domain |
| Daily summary on **WhatsApp**, automatic | WhatsApp Cloud API through `NotificationAdapter` | **Not free.** Meta charges per business-initiated message (small per message in India). Needs Meta Business verification and a dedicated number not used on normal WhatsApp. Free alternative now: Telegram bot, or a one-tap `wa.me` share from the owner's phone. |
| **Google Sheets** that keep themselves updated | **Built 8 Dec.** Google Sheets API with a free service account. The café shares its sheet with the service account's email; a scheduled job writes the day's numbers every N minutes and at day close (sales, payment modes, cash count, cup closing, stock, expenses). | The Sheets API has per-minute quotas, so we write in batches every 5–15 min, not per bill |
| Excel download | **Built 8 Dec.** xlsx export of every report and the reconciliation sheets | none |

The daily summary content is the executive sales report, cash reconciliation, cup closing, low stock and top items.

**Decided 7 Dec 2026:** daily summaries go by Telegram and email for now (WhatsApp Cloud API later, when paid). The Google Sheets belong to the seller's own Google account.

**Google Sheet as built (8 Dec):** the owner opens Google Sheet on the home page, makes a sheet, shares it with Counter's service-account email as an Editor and pastes its link. The `sheets-sync` edge function, woken by the same hourly GitHub Action, rewrites the tabs About, Daily (sales by day and outlet with the payment split, dues received, discounts, GST, voids, expenses), Items (by day, outlet and size), Day close (each drawer: opening, expected, counted, short or over, UPI and card counted), Stock (as it is now, in kg / L / pcs, with value and low marks) and Expenses, covering last month and this month so far. The café's own tabs are never touched. "Update now" works at most once a minute; a sheet that isn't shared shows "Share the sheet with … as an Editor". Text that starts like a formula is written as text. Cup closing joins the sheet once the café sends its column. Set-up on the seller's side: a Google Cloud project with the Sheets API on, a service account, and its key file as the `GOOGLE_SERVICE_ACCOUNT_JSON` secret.

**Daily summary as built (8 Dec):** the owner opens Daily summary on the home page, picks the hour, adds up to 5 email addresses and up to 5 Telegram chats (Connect Telegram makes a one-time link; adding the bot to a group works too), previews today and sends a test. The summary has sales and bills against the same weekday last week, each outlet, the payment mix (with dues and advances), each counter's day close (cash, UPI and card short or over, or still open), top 5 items, discounts, voids, expenses and low stock.

Switching it on (once, by the seller):
1. Telegram: create a bot with @BotFather, then `pnpm exec supabase secrets set TELEGRAM_BOT_TOKEN=<token>` and point the bot at us: `curl -X POST https://<ref>.supabase.co/functions/v1/telegram-webhook -d '{"setup":true}'`.
2. Email: a free Brevo account with a verified sender, then `pnpm exec supabase secrets set BREVO_API_KEY=<key> SUMMARY_FROM_EMAIL=<sender>` (or `RESEND_API_KEY` with a verified domain).

## 9. Also on Petpooja's screens

- **Feedback:** a customer rating after the bill (via the eBill link).
- **LED display / dual screen:** a customer-facing screen showing the bill and the UPI QR. This is a second browser window on the same PC.
- **Captain app:** waiters take orders on a phone and send KOTs to the counter. In our model this is a manager/cashier device with the "captain" role.
- **Language profiles:** Hindi (i18n keys).
- **Shortcuts:** keyboard shortcuts list.
- **Manual sync:** a "Sync now" button next to the sync indicator.
- **Service renewal:** have (HQ subscription).
- **Alerts:** low stock, a big discount, a bill edited after printing, cash mismatch at day close.

## 10. Build order (each step: plan → migration + RLS + pgTAP → pure logic + tests → screens → e2e)

1. **KOTs + Live View + order statuses.** This changes billing most, so it goes first.
2. **Save (unpaid) bills, due payments, advance orders, edit a paid bill** (built 7 Dec). Delivery address and riders dropped: deliveries go through Zomato and Swiggy (§11).
3. **Day close v2** (built 8 Dec): denomination count, POS vs actual per mode, withdrawals and top-ups, expenses paid from the drawer.
4. **Inventory v2:**
   - recipe cost and margins (built 8 Dec);
   - SOPs (built 8 Dec);
   - production (semi-finished items) (built 8 Dec);
   - opening–closing stock (built 8 Dec);
   - cup closing;
   - indent;
   - central store.
5. **Reports v2:** the full list in §6, xlsx export, executive report (built 9 Dec: Summary, Sizes, Counters, Order types, Taken off KOTs, Excel).
6. **Automation:** scheduled daily summary (built 8 Dec) (email + Telegram now; WhatsApp when the API is set up) and Google Sheets sync (built 8 Dec).
7. **Tables map, split bill, discount presets, feedback, customer display, captain role, Hindi.**

## 11. Zomato and Swiggy (decided 7 Dec 2026: the outlets don't deliver themselves)

- **The catch:** Zomato and Swiggy have no public order API. Orders reach a POS only through their approved integration partners. Two routes:
  1. **Middleware** such as UrbanPiper: one API for both platforms. Paid per outlet, and needs an agreement with the café.
  2. **Becoming a partner ourselves:** apply to each platform's POS integration programme. Slow, and needs a business entity and their approval.

  Either way it sits behind an `AggregatorAdapter`, like payments.
- **Until then (free):** "Zomato" and "Swiggy" as order sources at the counter.
  - Record the platform's order ID, and bill at the platform's price.
  - Payment mode is "Online (Zomato/Swiggy)", settled later by the platform.
  - Commission % per platform per outlet.
  - Reports show sales per platform, and what should arrive after commission against what the platform actually paid.
  - KOTs and stock work as for any order.
