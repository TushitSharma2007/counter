# CLAUDE.md — Multi-outlet Café POS + Loyalty Platform

> Working name: **Counter** (POS) and **Imprint** (Loyalty). Keep product names in one config file (`packages/config/brand.ts`) so they're easy to rename.

## 1. What we're building

A **Petpooja-style business management system** for food & beverage outlets. It starts with one client, a **coffee kiosk with multiple branches**, but it must be built as a **multi-tenant SaaS** from day one. Kiosk #1 is just tenant #1.

It has two products:

1. **POS / business management** (`apps/pos`): billing, menu, inventory, expenses, staff, shifts, day close and reports across branches. It updates **live** everywhere: an order billed at Branch A shows on the owner's phone dashboard within a second or two.
2. **Loyalty** (`apps/loyalty` + `packages/loyalty-core`): a digital stamp/points card. The customer **taps their phone on an NFC "stamp" kept in the café** (or scans a QR next to it), logs in once, and collects stamps with a signature stamp animation. Website/PWA first; a native app + App Clip come later. It **plugs into the POS**, but it is **also sold on its own** to cafés that use a different POS (or no POS).

It runs **on every device**: phones, tablets and PCs, as one responsive installable **PWA**, plus thin installers around it: a portable Windows .exe and an Android APK (§13). No app-store listings for now.

### Non-negotiables
- **Multi-tenant**: every row belongs to an `org_id`. No data leaks between tenants. This is enforced in the database (RLS), not just in the UI.
- **Multi-outlet**: one org has many outlets (branches). Menus, prices, stock, staff and reports can be per outlet or org-wide.
- **Offline-tolerant billing**: Indian kiosk internet drops. Billing must **never stop** because the network is down. Orders queue locally and sync when the network returns.
- **Live**: owner and manager dashboards and the loyalty status update in realtime.
- **Free to run now, upgradeable later**: use only free tiers today. Every external service (DB, messaging, SMS, WhatsApp, payments, storage) sits behind an adapter, so it can be swapped for a paid provider without touching feature code.
- **Design quality**: it must look like a crafted product, not generic AI output. See §9.

---

## 2. Stack (all free tiers)

| Concern | Choice | Free tier notes | Upgrade path |
|---|---|---|---|
| Frontend | **React + TypeScript + Vite** (SPA, PWA) | n/a | n/a |
| Routing / data | TanStack Router + TanStack Query | n/a | n/a |
| Styling | Tailwind CSS v4 + our own component layer (Radix primitives underneath) | n/a | n/a |
| PWA / offline | `vite-plugin-pwa` (Workbox) + **Dexie** (IndexedDB) | n/a | n/a |
| Backend / DB | **Supabase** (Postgres, Auth, Realtime, Storage, Edge Functions) | 500 MB DB, 1 GB storage, 50k MAU, 200 concurrent realtime connections, 500k edge fn calls/mo. **Free projects pause after 7 days of no activity**, so the dev project needs a keep-alive. | Supabase Pro ($25/mo), or self-hosted Postgres. Data access goes through `packages/db` so it can be swapped. |
| Hosting | **Cloudflare Pages** (+ Pages Functions for the loyalty auth-cookie proxy) | Unlimited bandwidth. Commercial use allowed. | Same, or Workers Paid. (Do **not** use Vercel Hobby: its terms forbid commercial use.) |
| Validation | **Zod**, with schemas shared between client and edge functions | n/a | n/a |
| Owner alerts | **Telegram Bot API** (free) | n/a | WhatsApp Cloud API / MSG91 / Gupshup through `NotificationAdapter` |
| Customer messages | **Web Push (VAPID)**, free. On iOS this only works once the PWA is installed. | n/a | WhatsApp / SMS adapters |
| Payments | **UPI intent QR** (`upi://pay?pa=…&am=…&tn=…`) generated locally, free, with no gateway. Cashier confirms receipt manually. | n/a | Razorpay / Cashfree / PhonePe PG through `PaymentAdapter` for auto-confirmation |
| Customer login (loyalty) | Supabase Auth: **Google OAuth** (free) + **email OTP** through a free SMTP (Resend free tier or Brevo free tier) | n/a | **Phone OTP**: SMS via MSG91/Twilio (paid, and needs Indian DLT registration), behind `CustomerAuthAdapter` |
| Loyalty stamp (NFC) | **NFC tag inside a stamp-shaped object in the café.** The phone's OS reads the URL natively, so no app and no Web NFC are needed. Production: **NTAG 424 DNA with SUN** (unclonable, a new signed URL on every tap). Prototype: NTAG213/215. | n/a | n/a |
| Loyalty stamp (QR) | QR in the café that the customer scans with their phone camera: either a **rotating QR on a counter display** (recommended; tokens generated on the display, TOTP-style, no polling) or a printed static QR with stricter limits | n/a | n/a |
| Stamp link domain | A **short, dedicated domain** used only for tag/QR links (`https://<stamp-domain>/s/…` and `/q/…`). Set in `packages/config/brand.ts` (placeholder until bought). It is written into NFC tags, so it must never change; the main brand domain can. | n/a | n/a |
| QR scanning (in-app fallback) | Native `BarcodeDetector`, with `@zxing/browser` fallback (needed on iOS) | n/a | n/a |
| Stamp animation | Browser **Web Animations API** (`element.animate`) + SVG, plus `navigator.vibrate` haptics. No animation library: 0 KB, which keeps the loyalty card under its 120 KB budget. | n/a | n/a |
| Printing | Browser print with 58mm/80mm thermal CSS | n/a | ESC/POS through WebUSB/Web Bluetooth, or a small local print bridge |
| Charts | Recharts, or hand-built SVG for small sparklines | n/a | n/a |
| Monorepo | **pnpm workspaces + Turborepo** | n/a | n/a |
| Tests | Vitest (unit), Playwright (e2e) | n/a | n/a |
| Errors | Sentry free tier | n/a | n/a |

**Golden rule:** feature code never imports `@supabase/supabase-js`, a Telegram client or any vendor SDK directly. It calls our adapters in `packages/db`, `packages/notify` and `packages/payments`.

---

## 3. Repo layout

```
/
├─ apps/
│  ├─ pos/                 # Staff POS + owner/manager back office (one PWA, role-based UI)
│  ├─ loyalty/             # Customer card PWA (no login wall) + standalone merchant console
│  └─ hq/                  # Counter HQ: the seller's console, runs only on their PC (pnpm hq)
├─ packages/
│  ├─ ui/                  # Design system: tokens, components, icons. The only place styles are defined.
│  ├─ db/                  # Supabase client, typed queries, repositories, offline outbox
│  ├─ pos-core/            # Pure TS bill totals, GST, cart (no React, no Supabase)
│  ├─ loyalty-core/        # Pure TS rules engine + stamp/QR/NFC verification (no React, no Supabase)
│  ├─ notify/              # NotificationAdapter: telegram | webpush | (later) whatsapp | sms
│  ├─ payments/            # PaymentAdapter: upi-intent | (later) razorpay | cashfree
│  ├─ config/              # Brand names, feature flags, plan limits, shared tsconfig/eslint
│  └─ types/               # Generated DB types (supabase gen types) + shared domain types
├─ supabase/
│  ├─ migrations/          # SQL migrations. The ONLY way schema changes.
│  ├─ functions/           # Edge functions (loyalty API, webhooks, scheduled jobs)
│  └─ seed.sql             # Demo tenant: "Demo Coffee Co." with 3 outlets, menu, staff
├─ docs/
│  ├─ LOYALTY_SPEC.md      # Full loyalty flow, screens, API, tables, security, pilot modes
│  ├─ NFC_STAMP_HARDWARE.md# Tags, the stamp object, programming (ESP32), placement
│  └─ PROMPTS.md           # The order of work, as prompts (for the human)
├─ tools/
│  └─ nfc-provisioner/     # ESP32 sketch (PlatformIO) + Node host script to write/provision tags
└─ CLAUDE.md
```

The loyalty product must be deployable **without** `apps/pos`. `packages/loyalty-core` must not import anything from POS code.

---

## 4. Tenancy, roles and auth

```
org (tenant / business)
 └─ outlet (branch / kiosk)         many per org
     └─ device (registered tablet/PC/phone at the counter)
user ── membership(org_id, role, outlet_ids[])
```

- **Roles:** `owner`, `manager`, `cashier`, `captain`, `kitchen`, `store` (central store only), `loyalty_staff` (loyalty-only tenants). Kitchen staff sign in with a PIN and land on the live kitchen view; they can't bill. Captains sign in with a PIN on a paired phone, start from the table map and send KOTs; no payments, discounts or cash drawer.
- **Each login gets its own screen:** kitchen PIN → live kitchen tickets (`/kitchen`); cashier or manager PIN → billing (`/counter`); owner/manager email → My outlets (`/home`), with billing and the live kitchen per outlet.
- Owners see all outlets. Managers and cashiers see only the outlets assigned to them.
- **Staff login:** email/phone + password for owners and managers. Cashiers use a **4–6 digit PIN on a registered device** for fast switching at the counter. A shared kiosk tablet must never stay logged in as the owner.
  - Supabase Auth has no PIN login, so an edge function (`auth-pin`) verifies *registered device token + PIN* and issues that cashier's session.
  - A registered device caches the bcrypt PIN hashes of the PIN staff at **its own outlet** (via `device_roster`), so cashiers can **switch while offline**, with a local 5-try lockout. Accepted trade-off: someone with the device and dev tools could brute-force a PIN offline; server logins still lock out after 5 tries, and revoking the device cuts it off. Bills queued offline are attributed to the cashier and sync once the session refreshes.
  - Owners never sign in with a PIN, so a shared counter device can never hold an owner session.
- **Owners and managers on their own phone:** after email sign-in they land on **My outlets** and can bill at any outlet they have access to. The first time at an outlet, the phone gets its own *personal* device row and code there (`devices.kind = personal`, no secret: their own session proves who is billing), so its bill series never clashes with that outlet's counter tablet. Each install (a browser, or an installed app) is its own device (`devices.install_id`), even under the same login. Personal devices can never be used for PIN sign-in. Shared counter tablets (`kind = counter`) stay fixed to one outlet.
- **Every merchant gets an org.** A loyalty-only (standalone) merchant is an `orgs` row with POS modules switched off in `feature_flags`. There is one tenancy and RLS model; `loyalty.merchants.org_id` is never NULL.
- **Customer identity (loyalty):** customers log in with **Google** or **email OTP** (both free), and we also collect their phone number on their profile. **Phone OTP login** is wired through `CustomerAuthAdapter` but switched off until we pay for SMS. Sessions are long-lived (≈1 year, refreshed silently), so a regular customer logs in once and only taps after that. Full flow: `docs/LOYALTY_SPEC.md`.
  - The session is kept in a **server-set httpOnly cookie on our own domain** (a Cloudflare Pages Function proxies Supabase auth), not in `localStorage`. Safari deletes script-written storage after 7 days without a visit, and NFC taps on iPhone open Safari rather than the installed PWA.
  - Web Push on iOS only works in the installed PWA; treat it as a bonus channel, never the only one.
- **Every table** has `org_id` plus an RLS policy based on the `memberships` table. Outlet-scoped tables also have `outlet_id` and check the outlet list. Write RLS policies in the same migration that creates the table. Add a test that tenant A cannot read tenant B.
- Use `plan` and `feature_flags` on `org` to gate modules (e.g. `inventory`, `loyalty`, `multi_outlet`), so plans can be sold later.

---

## 5. POS modules (build in this order)

### Phase 1: sellable MVP for the kiosk
1. **Org/outlet setup + staff** (roles, PINs, device registration).
2. **Menu**: categories, items, **variants** (size: S/M/L), **add-ons/modifiers** (extra shot, oat milk), per-outlet price overrides and availability toggles, tax (GST) slab per item, veg/non-veg/egg mark.
3. **Billing screen** (the most important screen in the product):
   - Category rail + item grid, built for **one-handed tablet use**.
   - Cart with modifiers, qty, notes, item- and bill-level discounts (role-limited).
   - Order types: counter / takeaway / dine-in (table optional) / delivery (manual).
   - Payments: cash (change calculation), UPI (dynamic QR shown **full-screen on the same tablet**, turned toward the customer; no separate customer-facing screen assumed), card (manual), **split payment**, **on due** (the customer pays later; needs their phone and name; paid back at any counter under Dues) and **advance orders** (an order for a later day with an advance taken now, which pays first on its bill).
   - Attach a customer by phone, which auto-links their loyalty card (§6). The cashier sees the cardholder's **name** before confirming.
   - Print / share the bill: browser print with **58 mm and 80 mm** layouts (ESC/POS over Bluetooth/USB later), WhatsApp share link through `wa.me` (free).
   - Hold/park orders, reprint, void with a reason (manager PIN).
4. **KOTs and the live kitchen view** (reinstated 2026-12-07): the counter sends kitchen tickets (KOT 1, 2, 3… per device per business day) before or with the bill; a running order is the bill-to-be and the bill takes its id. Sent items come off only through the ticket, with a reason (a manager approves once the kitchen has made it). Every counter and kitchen screen at the outlet sees running orders and tickets live, and the kitchen moves them new → preparing → ready → served. Offline first, like bills. Outlet setting `kots_enabled`; KOT printing is a per-device switch.
5. **Shifts & day close (log book)**: opening cash, cash in/out with reasons, expected vs counted cash, short/over, payment-mode split. Each close is kept in a **log book** the owner and managers browse by outlet and day, like a ledger. Closing sends no message itself; each drawer's close is in the owner's daily summary (§13).
6. **Live owner dashboard**: today's sales across outlets, orders per hour, top items, payment mix, outlet comparison. Updates live.

### Phase 2
7. **Inventory**: raw materials, units (g/ml/pcs), **recipes** (1 latte = 18 g beans + 200 ml milk + 1 cup), auto stock deduction when an order is settled, purchases/GRN, vendor list, wastage, low-stock alerts, branch-to-branch transfers.
8. **Expenses** and a simple **P&L** per outlet and per org.
9. **Reports**: sales by item/category/outlet/staff/hour, discounts, voids, taxes (GST summary), CSV/PDF export.
10. **Customer CRM**: visit history, spend, last visit, segments (new / regular / lapsed).

### Phase 3 (paid integrations, once there's revenue)
11. Zomato/Swiggy order sync (orders are typed in by hand since 11 Dec 2026), payment-gateway auto-confirm, WhatsApp campaigns, e-invoicing, multi-brand (one org, several brands).

---

## 6. Loyalty system (integrated AND standalone)

> **The full loyalty spec is in `docs/LOYALTY_SPEC.md`. Read it before touching anything loyalty-related.** The hardware side is in `docs/NFC_STAMP_HARDWARE.md`. This section is the summary.

### 6.1 Concept
The customer has **one digital card per outlet** of a merchant, on one PWA page at `/c/:merchantSlug`. It shows stamps or points, progress to the next reward, unlocked rewards and outlet info. The customer **does not install an app**. They can "Add to Home Screen", and they get Web Push if they allow it.

### 6.2 How a customer gets stamped (customer-driven; the cashier does nothing)
1. **In the café there is a physical "stamp"**: a stamp-shaped object with an **NFC tag inside**. Next to it is a **QR code** for phones without NFC.
2. The customer **taps their phone on the stamp** (or scans the QR with the camera). The phone OS opens our link, e.g. `https://<domain>/s/<outletTagId>?picc=…&cmac=…` for NFC or `https://<domain>/q/<token>` for QR.
3. **First time:** a branded landing page → **log in with Google or email OTP** (phone OTP later) → short profile (name, phone, optional birthday) → the stamp is applied. The pending stamp token is held server-side for 5 minutes, so logging in doesn't lose the stamp.
   **Returning customer:** already logged in, so the stamp is applied instantly.
4. The server verifies the tap/scan, runs the rules engine and records the stamp. The customer sees the **stamp animation** (§6.5): the ink stamp presses down onto their card, with a haptic thump, then progress updates ("3 more for a free coffee").
5. If a reward unlocks, a reward-unlocked moment shows. They redeem it at the counter by showing a **redeem screen**: a one-time code + QR that the cashier confirms in the POS or merchant console.

### 6.3 Making a static stamp safe (this is critical)
Anyone can photograph a printed QR or copy a basic NFC tag's URL and stamp themselves from home. So:
- **NFC in production uses NTAG 424 DNA tags with SUN/SDM**. Each tap generates a fresh URL containing an encrypted tap counter + CMAC. The server verifies the CMAC with the tag's AES key and **rejects any counter it has already seen**. A copied URL is useless.
- **The QR, recommended mode: a rotating QR** shown on a counter display (a spare phone/tablet running `/display/:outletId`, or the POS tablet). It is an HMAC-signed token that changes every 20–30 s and works once per customer. The display generates tokens **locally, TOTP-style**, from a revocable per-display secret scoped to one stamp point; the server verifies them without any polling (polling an edge function would use ~50k calls per outlet per month).
- **The QR, fallback mode: a printed static QR.** This is allowed, but those stamps go into a **"pending" state that staff approve** on the POS/merchant console with one tap (realtime), **or** they only count if a POS bill exists for that customer within the last X minutes (integrated mode).
- **Always enforced (server-side):** login required; with bill match, one bill gives one stamp (optional cooldown and daily cap, off by default); stamp tokens are single-use; every stamp is logged with method, outlet, device fingerprint and IP for the owner's anomaly view.
- **Pilot mode (basic NTAG215 tags):** the tag's built-in UID + tap-counter mirror makes every tap URL different, and the server rejects reused counters. The tag writes UID and counter as **one combined block** (`?t=<token>&m=<14-hex UID>x<6-hex counter>`), not as separate params. Because that counter isn't signed, basic stamps also need **bill match** (café uses our POS) **or staff approval** (no POS). After the pilot, switch to NTAG 424 tags and **Automatic** mode. See `docs/LOYALTY_SPEC.md` §5.3.
- **Single-use links:** reopening a stamp link from history, refreshing, or pressing back never gives another stamp (`docs/LOYALTY_SPEC.md` §5.1a).

### 6.4 Configurable rules engine (`packages/loyalty-core`)
Rules are **data, not code**. They are stored as JSON on `loyalty_programs` and validated with Zod. A pure function `evaluate(program, cardState, event) → { stampsAdded, pointsAdded, rewardsUnlocked, reasons[] }` handles everything and is unit-tested heavily.

The merchant must be able to configure, from a friendly UI (not a JSON editor):
- **Program type:** stamp card (visits) | points (₹ spend → points) | hybrid.
- **Stamps needed for a reward** (e.g. 9), with **multiple reward tiers** (5 stamps → free cookie, 10 → free coffee).
- **What earns a stamp:** any purchase | minimum bill ₹X | specific items/categories (e.g. only coffees) | 1 stamp per qualifying item vs per visit.
- **Limits:** max stamps per day (caps **stamps**, not visits), cooldown minutes, which outlets participate.
- **Card reset:** when the final tier resets the card, extra stamps **carry over** to the new card.
- **Rewards:** free item (pick from menu), % off, ₹ off, BOGO. Each has a validity (days) and is single-use.
- **Expiry:** stamps expire after N days of inactivity (optional).
- **Bonus rules:** double stamps on certain days/hours, birthday reward, welcome stamp on sign-up, referral stamp.
- **Card design:** logo, colours, stamp icon and card name, applied to the customer card page (per-merchant theming via CSS variables).

Show a **live preview** of the customer card while the merchant edits the rules.

### 6.5 The stamp animation (signature moment; polish this)
It should feel like a real rubber stamp hitting paper: the stamp drops in with a slight overshoot, the card squashes ~2%, an **ink impression spreads** (SVG mask with a slightly uneven, textured edge, not a perfect circle), and the stamp lifts away leaving the mark in the next empty slot. Add a short haptic (`navigator.vibrate([12, 40, 18])`) and an optional soft "thunk" sound (off by default). Total ≈ 900 ms, then the progress counter ticks. (This is the **one exception** to the 200 ms motion rule in §9.) Under `prefers-reduced-motion`, use a simple fade-in of the mark. Each merchant's stamp icon and ink colour come from their card design. **No confetti.** A reward unlock gets its own, slightly bigger moment.

### 6.6 Integration vs standalone
- **Standalone merchants** use the loyalty merchant console (`apps/loyalty/merchant`): live stamp feed, approve pending stamps, confirm redemptions, manage stamps/tags and QR displays, customer list, and campaigns (Web Push now, WhatsApp later).
- **POS merchants** get the same features inside the POS. The POS talks to loyalty **only through the loyalty API** (edge functions under `supabase/functions/loyalty-*`) with typed calls in `packages/loyalty-core/client.ts`. It never writes loyalty tables directly. That keeps the loyalty product separable later (its own project/DB if needed).
- Loyalty emits events (`stamp.added`, `reward.unlocked`, `reward.redeemed`) to the `loyalty.events` table. Outbound webhooks are a Phase 2 feature so third-party POS systems can integrate.
- Redeeming a reward in the POS applies it as a discount line on the bill and marks it used, atomically.

---

## 7. Data and sync rules

- **Money is integer paise** (`bigint`), never floats. Format with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
- **IDs are UUIDv7 generated on the client**, so offline-created orders keep stable IDs.
- **Bill numbers:** per **registered device**, per financial year, gapless and human-readable (`BR1-T2/2526/000123` = outlet BR1, tablet T2). They are assigned **locally at billing time**, even offline, so the printed number is final (GST requires the serial number at issue). The server enforces uniqueness and flags gaps; a device's series is never reused if the device is re-registered.
- **Timestamps:** `timestamptz` in UTC. Display in `Asia/Kolkata`. A "business day" can end after midnight (configurable day-close hour).
- **Offline outbox (`packages/db/outbox`):** writes go to Dexie first → background sync pushes them through an idempotent RPC (`upsert_order(payload, client_id)`). Orders, payments and stock movements are **append-only events**, so conflicts are rare. Menu and prices are server-authoritative and cached for offline use.
- **Realtime:** Supabase Realtime `postgres_changes` filtered by `outlet_id` (pending loyalty approvals) or `org_id` (owner dashboard). Unsubscribe on unmount. Keep channel counts low (free tier limit: 200 concurrent connections).
- **Sync status is always visible:** a small indicator showing "Live" / "Offline – 3 bills queued" / "Syncing…".
- **Migrations only:** never change the schema in the dashboard. Run `supabase gen types` after every migration.
- **Audit log** for voids, discounts above a threshold, price changes, stock adjustments and loyalty manual adjustments.

### Core tables (starting point; refine as you build)
`orgs, outlets, devices, profiles, memberships, categories, items, item_variants, modifier_groups, modifiers, item_outlet_overrides, tax_rates, customers, orders, order_items, order_item_modifiers, payments, shifts, cash_movements, kots, raw_materials, recipes, stock_movements, purchases, vendors, expenses, audit_log`

Loyalty (own `loyalty` schema): `loyalty.merchants, loyalty.outlets, loyalty.customers, loyalty.programs, loyalty.cards, loyalty.stamp_points (NFC stamps + QR codes/displays per outlet), loyalty.tag_keys (encrypted AES keys + display secrets, server-only), loyalty.stamp_intents (single-use, short-lived), loyalty.stamps, loyalty.rewards, loyalty.events, loyalty.push_subscriptions`. **`docs/LOYALTY_SPEC.md` §8 is the source of truth** for loyalty table names and columns.

`loyalty.merchants.org_id` is always set: standalone merchants get an org with POS modules switched off (§4).

**Phone numbers:** one phone number can belong to only one cardholder per merchant (enforced when a card is created or a phone is changed). Phone changes are logged and shown in the suspicious-activity view.

**Backups:** the free tier has no usable backups, so a nightly GitHub Action dumps production. The repo is public, so the dump is encrypted to `tools/backup/public-cert.pem` first; the private key is only on the seller's PC (`.counter-backup`). The job fails when it can't back up. See `docs/BACKUPS.md`.

---

## 8. Devices and responsiveness

Design each screen for its **primary device first**, then adapt:

| Screen | Primary device | Notes |
|---|---|---|
| Billing | 10" tablet, landscape | Also works on a phone (bottom-sheet cart) and on a PC with keyboard shortcuts (`/` search, `Enter` pay, number keys for qty) |
| Owner dashboard | Phone | The owner checks it on the go; thumb-friendly |
| Back office (menu, inventory, reports) | PC/laptop | Dense tables, bulk edit, keyboard navigation |
| Customer loyalty card | Phone | Loads in under 1.5 s on a 4G budget Android phone; **first-route JS under 120 KB gzipped** (checked in CI). The QR scanner, redeem screen and merchant console are lazy-loaded. |

- Touch targets ≥ 48px on POS screens. No hover-only interactions.
- Test on low-end Android (4 GB RAM, Chrome) as the baseline, not on a MacBook.
- Use `navigator.wakeLock` on POS counter screens so screens don't sleep.

---

## 9. Design direction — must NOT look like AI slop

The product should feel like a **well-made tool for a busy counter**: calm, warm, fast and confident. Think of a good ledger book crossed with a specialty coffee bar, not a SaaS landing-page template.

**Do:**
- Define design tokens in `packages/ui/tokens.css` (colour, type scale, spacing, radius, shadow, motion) and use **only tokens** everywhere.
- **Type:** a characterful but legible pairing, e.g. a grotesk for the UI (*Geist*, *Inter Tight* or *Manrope*) plus a distinctive display face for numbers and headings (*Fraunces*, *Instrument Serif* or *Space Grotesk*). Use `font-variant-numeric: tabular-nums` for every price, quantity and total.
- **Colour:** a warm neutral base (paper/off-white and deep espresso brown-black) with **one** confident accent per tenant. Use semantic colours only for state (paid, pending, void, low stock). The dark mode for KDS/night shifts is designed deliberately, not inverted.
- **Hierarchy through layout and type weight**, not boxes. Use fewer cards, more alignment, real whitespace and hairline dividers.
- **Micro-interactions with purpose:** an item-added tick, a satisfying "stamp" press animation on the loyalty card (an ink-stamp feel), and number tickers on the dashboard. Keep motion under 200 ms and respect `prefers-reduced-motion`.
- Use a **real icon set** (Lucide or Phosphor) consistently at one stroke weight.
- Empty states should say something useful and give a next action ("No items yet. Add your first drink").
- Copy is short, human and Indian-English friendly ("Bill paid", "Day closed"). Use ₹ and lakh/crore formatting. English only (owner decision, 10 Dec 2026).

**Don't:**
- Purple/blue gradients, glassmorphism, glowing blobs, or gradient text.
- Emoji **anywhere** (icons, copy, error messages, notifications), or confetti.
- Default shadcn look, stock-template look or identical rounded-2xl cards with drop shadows everywhere.
- Generic hero-style headers inside an app, or "Welcome back! 👋" banners.
- Centred everything, giant padding on data screens, or tiny grey text on grey.
- Lorem ipsum. Use realistic Indian café data in seeds (Cold Coffee, Hazelnut Latte, Masala Chai, Veg Puff, ₹149, Bhopal outlets).

Before calling any UI done, screenshot it at phone, tablet and desktop sizes (Playwright) and review it against this section.

---

## 10. Free-tier guardrails

- Keep realtime subscriptions minimal and scoped. Aggregate dashboard numbers through Postgres views/RPCs, not by streaming every row.
- Paginate everything. No unbounded `select *`.
- Archive or roll up old order data into daily summary tables (`daily_outlet_sales`) so reports stay fast and the DB stays under 500 MB longer.
- Add a cheap scheduled keep-alive (GitHub Actions cron hitting a health RPC) for **non-production** Supabase projects that would otherwise pause.
- Track usage per org (`orgs.usage`) so we know when a tenant needs a paid plan.

---

## 11. How to work in this repo (instructions for Claude Code)

- **Plan before building** each module: list the tables, RLS, API/RPCs, screens and edge cases, then implement.
- **Make targeted edits.** Don't rewrite whole files I've touched; preserve my manual changes. When unsure whether I edited something, ask.
- **TypeScript strict.** No `any`. Zod at every boundary (forms, RPC inputs, edge functions, loyalty rules).
- **Business logic lives in pure functions** (`packages/*/src/logic`) with Vitest tests: bill totals, tax, discounts, rounding, split payments, loyalty `evaluate()`, NFC counter/SUN verification, QR token signing, stock deduction.
- **GST math:** support tax-inclusive and tax-exclusive pricing per org (**inclusive by default**). Round per line or per bill (configurable). Org setting `gst_scheme`: `regular` (tax invoice with CGST/SGST lines) or `composition` (bill of supply, no tax lines). GSTIN is an org setting.
- **Shared packages run on Deno too:** `loyalty-core`, `config` and the Zod schemas are pure ESM with no Node-only imports, so edge functions import them through the functions' import map.
- **Every migration** includes RLS policies, indexes on `org_id`/`outlet_id`/`created_at`, and a test.
- **No vendor SDK in feature code**; go through adapters (§2).
- **No secrets in the client.** HMAC keys for QR/NFC tokens, the Telegram bot token and VAPID private keys live in Supabase secrets / edge functions only.
- Commit in small, working steps with clear messages. Run `pnpm lint && pnpm typecheck && pnpm test` before saying something is done.
- If a requirement here conflicts with reality (an API limit, a browser support gap), **tell me and propose an alternative** instead of quietly working around it.

### Commands (set these up first)
```
pnpm i
pnpm dev              # all apps
pnpm dev --filter pos
pnpm dev --filter loyalty
pnpm db:start         # supabase start (local)
pnpm db:migrate       # supabase migration up
pnpm db:types         # supabase gen types typescript --local > packages/types/db.ts
pnpm test / pnpm e2e / pnpm lint / pnpm typecheck
pnpm nfc:provision --mode basic|424 --stamp-point <id>
```

Development happens on **Windows** (PowerShell / Git Bash). Scripts must be cross-platform: no bash-only npm scripts.

---

## 12. First milestone (start here)

1. Scaffold the monorepo, tokens and a base component set in `packages/ui` (Button, Input, Sheet, Dialog, Tabs, Table, Toast, NumberPad, PriceTag, StatusPill, SyncIndicator).
1b. `packages/loyalty-core` rules engine + tests (pure logic, no dependencies, so it is built early).
2. Supabase: `orgs`, `outlets`, `profiles`, `memberships` + RLS + seed of "Demo Coffee Co." with 3 Bhopal outlets.
3. Auth (owner email login + cashier PIN on a registered device).
4. Menu CRUD with variants and add-ons.
5. Billing screen with cash/UPI QR/split payment, offline outbox and print.
6. Realtime owner dashboard across outlets.
7. Loyalty, following the build order in `docs/LOYALTY_SPEC.md` §10: rules engine → customer login + card page → rotating-QR stamping + stamp animation → NFC stamp (NTAG213 prototype, then NTAG 424 DNA SUN) → redemption → merchant console.

Show me the billing screen and the customer loyalty card **early** (after the first rough version) so I can review the design before building further.

---

## 13. Decisions log

Decided 2026-11-04, after the first doc review. The sections above already reflect these; this is the "why" in one place.

| Decision | Why |
|---|---|
| Customer session in an httpOnly cookie via a Pages Function | Safari deletes `localStorage` after 7 days without a visit; NFC taps on iPhone open Safari, not the PWA |
| Bill numbers per device, assigned locally (`BR1-T2/2526/000123`) | GST needs the final serial number on the printed bill, even offline |
| One phone per cardholder per merchant; cashier sees the name | Phone isn't verified (no SMS OTP yet), so bill match could be abused |
| NTAG21x mirror as one `m=<UID>x<counter>` param | That's the only layout the tag can produce with both mirrors on |
| Rotating QR generated on the display (TOTP-style) | Polling an edge function costs ~50k calls/outlet/month on a 500k free tier |
| Cashier PIN through an edge function + offline PIN hashes | Supabase Auth has no PIN login; switching must work offline |
| Every merchant gets an org | One tenancy + RLS model for POS and standalone loyalty |
| Nightly database dump via GitHub Actions, encrypted to a public key in the repo before upload, kept 90 days; a missing secret fails the job (11 Dec 2026) | Free tier has no usable backups; anyone can download a public repo's artifacts; skipping quietly hid that no backup had ever run |
| Loyalty first route ≤ 120 KB gzipped, CI-checked | Budget Android on 4G |
| Shared packages are pure ESM | Edge functions run on Deno |
| `maxPerDay` caps stamps; stamps carry over on card reset | Product decision |
| Imprint at the counter (12 Dec 2026): the operator taps the stamp on the customer's phone; a stamp needs a bill with their number at that outlet in the last 5 minutes (owner can change), else none; no gap, no daily cap. Each outlet runs its own card and sets its own stamps for the reward. A first-time customer confirms the masked number on the newest bill ("Is this your number?") instead of typing; the paid screen says "Tap the stamp on their phone", then who was stamped | Owner decision: cashiers already type the number, so the bill is the proof; outlets want their own count |
| A free reward is a menu item the owner picks; its code at the counter puts it on the bill at ₹0 (`order_items.loyalty_reward_id`), its recipe comes out of stock like a sale, and the reward points at the bill once it syncs. Taking the line off an unpaid bill gives the code back. A bill with only a free reward has no payment. The owner sees every reward (earned, given, not used, expired) on the Loyalty card page; reports and the daily summary count those given (13 Dec 2026) | Owner: free rewards must be on record, in stock and in reports |
| GST: `regular` or `composition` per org; prices inclusive by default | Client's registration not confirmed yet |
| UPI QR full-screen on the counter tablet; 58/80 mm browser print | Assumed hardware until the client confirms |
| `loyalty-core` built right after the design system | Pure logic, no dependencies |
| Stamp animation uses the Web Animations API, not `motion` | React + router already use ~100 KB of the 120 KB card budget |
| POS screens follow a Petpooja-like working layout (not copied): dark top bar, category rail, item grid, bill panel | Owner feedback: the first UI was too calm and editorial for a busy counter |
| Staff PINs are exactly 4 digits; the pad signs in on the 4th digit | One tap less on every staff switch |
| Bill maths and the cart live in `packages/pos-core` (pure, tested, Deno-safe) | Totals must be exactly right and shared with edge functions |
| An owner's own phone is also a counter at whichever outlet they are at (personal devices) | Owner request: walk into any outlet, sign in once, bill from the phone |
| Menu: everyone reads, only owners change items and prices, managers set sold out / outlet prices at their outlets; items and categories are switched off, never deleted | Cashiers bill from it; past bills keep their history |
| Menu tables use composite foreign keys `(id, org_id)` | The database itself stops a row pointing at another tenant's data |
| Counter tablets are added with a one-time 8-character pairing code (10 minutes, single use); the owner's password never goes on a tablet | Owner signs in on their own phone, types nothing secret on shared hardware |
| Only owners add, edit or switch off staff; managers reset PINs of cashiers at their own outlets and pair/revoke tablets there | Least privilege; managers run the floor, owners run the business |
| New staff logins come from the `staff-create` edge function, which then calls `add_staff` as the owner; PIN-only staff get an unmailable `@staff.invalid` address | Only the server can create logins, but the database still decides who may add staff |
| No item photos anywhere in the app | Owner decision: menus are text, codes and food marks; keeps the app light and fast |
| Bills sync with the device's own credential (counter tablet key, or the owner's login on a personal phone), not the cashier's session | A cashier who signed in offline has no session, but their bills must still sync |
| Voids are approved with a manager's PIN checked on the device (offline-capable); the server checks the approver manages that outlet and writes the audit log | Voids must work at a busy counter with no internet |
| ~~No khata (customer credit / due) in this product~~ Reversed 2026-12-07: bills can go on due; dues and advances are *receipts* (made on the device, offline-first) and cash ones count in that drawer | Owner decision, 2026-11-10; reversed by the owner on 2026-12-07 for Petpooja parity |
| A paid bill is never rewritten: a wrong payment mode is corrected with a manager's approval (audit log keeps the old one); changed items mean void and bill again under a new number that says which bill it replaces | GST serial numbers are final once printed |
| A running order keeps the bill on screen (`draft`) on the server, not just its KOTs | Any counter can pick up a saved or advance order, even one with nothing sent to the kitchen |
| ~~No kitchen display (KDS/KOT)~~ Reversed 2026-12-07: KOTs, running orders and a live kitchen view, with the `kitchen` role | Owner decision, 2026-11-10; reversed by the owner on 2026-12-07 to match everything Petpooja offers (see `docs/PARITY_PLAN.md`) |
| A running order and its KOTs sync as one snapshot; counter edits carry a version (highest wins), the kitchen's progress is a separate column | Two counters and the kitchen can change the same order without overwriting each other, offline included |
| Taking a sent item off needs a reason; after the kitchen marked it ready, a manager's PIN. Unapproved ones are flagged in the audit log, never refused | Same rule as discounts: a change already told to the customer must never be lost |
| Day close is a log book (one page per outlet per day), not a daily Telegram message | Owner decision: a record to look back through, not a notification |
| Daily summary by Telegram and email at an hour the owner picks (evening = that day, morning = the day before); an hourly GitHub Action wakes a public `daily-summary` function that sends only what's due, once per recipient per day (`summary_sends`). One bot for every café; a chat joins only through a one-time link the owner makes. Locked subscriptions get none | Owner decision 7 Dec 2026 (WhatsApp later, when paid). GitHub cron is free and already keeps the project awake; a public trigger needs no secret because it can't send early or twice |
| Day close counts notes (₹500…₹1) and checks UPI and card against what was received; cash out says what it was for (expense, owner took cash, other), and a drawer expense is also written to Expenses | The café's opening/closing Excel sheet, built in; one entry so P&L and the drawer never disagree |
| Google Sheets: the seller connects their own Google account once in Counter HQ (scope `drive.file`, token kept server-only in `private.google_account`); Counter makes a folder per café (owners can edit) and a sheet per outlet, and rewrites only its own tabs every hour. The Cash tab copies the café's Excel layout, one tab per month | Owner decision 9 Dec 2026. Service accounts have no Drive space so can't make sheets; the seller's own Drive keeps every café's sheets in one place |
| KOTs print by default; the bill panel has **KOT** (no slip) and **KOT & Print**, any KOT can be printed again from Running orders, and a device with no printer switches it off. **Print bill** before payment prints the bill marked *not paid yet* with no number | Owner request 9 Dec 2026: almost every order needs a paper KOT, and customers ask for the bill before paying. The GST serial is given only at payment, so a pre-payment print can't carry it |
| A personal device is per install, not per person; whatever the server refuses shows under Bills with the reason and a fix (a bill or KOT whose number was taken gets the next number in this device's own series) | 10 Dec 2026: one login open in the Windows app and a browser shared T1, so both gave out the same KOT number and the second was refused for good, out of sight |
| Tables are a list per outlet (name, area, seats), not a drawing; a table is busy when a running order has its name. Moving changes the order's table; joining moves the other order's KOTs onto this one and closes it as "Joined with Table X" (never when that order holds an advance) | 10 Dec 2026: works offline on the running-order sync already there; one bill, one GST number |
| Split by person gives whole items to people and makes every bill at once (all or none); the first bill keeps the running order's id, its KOTs and the customer. Not offered when an advance is held; an equal share of one bill is a split payment | 10 Dec 2026: no half-paid table to track, and no fractions of an item on a GST bill |
| A counter prints KOTs sent from other devices only when switched on there (Running orders), once each, remembered on that device | 10 Dec 2026: a captain's phone has no printer; off by default so two counters never print the same ticket |
| The customer's screen is a second window of the same app on the counter PC, fed by a BroadcastChannel: their bill, the UPI QR, a thank you. Never a name or phone number | 10 Dec 2026: works offline with no sign-in, and needs no second device |
| Feedback: one rating per bill, for 14 days, from a QR on the receipt (also on the customer's screen and in the WhatsApp text). The bill's UUID is the key; `/feedback` is its own small page that loads none of the POS. Each outlet can switch it off | 10 Dec 2026: no login for the customer, and nobody can rate a visit without the bill |
| The central store is an `outlets` row with `is_store` (one per business, fixed when made): no device can be put there, and lists of outlets that sell leave it out (`listManagedOutlets` too, unless asked `withStore`). New queries listing outlets must add `not is_store` | 10 Dec 2026: the stock ledger, transfers and access rules work on it as they are |
| Stock orders suggest: warning level + daily use (last 14 days) x days to cover, less stock and what is on order. The store sending is a transfer and a vendor delivering is a purchase; either closes the order, and what didn't come is not carried over | 10 Dec 2026: no par levels to set up per outlet; the next order works out the rest by itself |
| Zomato and Swiggy orders are typed in at the counter (Delivery, then the platform and its order ID): their prices (a markup per outlet, or a price per item), payment mode `online` (in no drawer), `gst_scheme = platform` (they pay the GST, section 9(5)), no customer number, no feedback QR. What they keep is one all-in % per outlet and platform, copied onto each order; orders billed before it was set use the rate set later. Payouts cover order days, never the same day twice, and are checked against what was due | 11 Dec 2026: automatic sync needs a middleman such as UrbanPiper or their approval; this gives one kitchen, stock and P&L now, and shows short payments |
| Discount presets are named by the owner ("Staff 20%"); the name is the reason on the bill, and the manager-PIN limit still applies | One tap for the cashier without loosening the rule |
| Imprint pilot (12 Dec 2026): NTAG213 tags written from a phone with NFC Tools (Advanced NFC commands; `pnpm nfc:commands`, also shown in Counter under Loyalty card), each with a write password kept on its stamp point; customers start with an anonymous account plus name and phone; the refresh token lives in a cookie set by the loyalty worker, and the page refreshes with Supabase itself; the stamp link is the loyalty site's workers.dev address until the short domain is bought | No ESP32 or reader needed; no login wall at the counter; Safari keeps server-set cookies; Supabase limits refreshes per address; password-protected tags can be rewritten when the domain changes |
| Imprint QR and console (13 Dec 2026): for phones without NFC, a QR screen paired once with a code (any phone or tablet at `/display`, or the Counter billing screen, which shows it after a bill with a number and on the customer screen); one device per QR screen. The merchant console is `packages/loyalty-console`, shown as Counter's Loyalty card page and on the Imprint site at `/merchant` (loyalty-only cafés, whose HQ set-up link lands on `/merchant/welcome`) | Some budget phones have no NFC; cafés on another POS need the same screens without Counter |
| Cup closing (14 Dec 2026): a cup is a stock material marked *cup*, taken out by each drink's recipe (cold drinks a 350 ml cup, hot drinks their own size, set per recipe); staff count every size at opening and closing on the counter without seeing what is expected, and each count sets stock; a drink taken off its KOT after the kitchen made it wastes its cup, and staff mark other wasted cups. The outlet's sheet has a Cups tab: last night, from the store, opening (expected and counted), sold, wasted, closing (expected and counted) | The café's cup closing Excel, made automatic; staff only count and check |
| Takeaway is the default order type; the counter's Running and Kitchen buttons are one **Kitchen** button that opens a full-screen board laid out like the kitchen screen (In kitchen / Ready / Advance, tap a card to open its bill, print a KOT again, the KOT printer switches); the live kitchen screen is one tap from it (14 Dec 2026) | Owner request: most sales are takeaway, and one place for everything sent to the kitchen |
| Opening on time (14 Dec 2026): each outlet has a set opening and closing time (owner, outlet details). The day opens with the first drawer started that business day and closes with the last drawer closed; minutes late at opening, and early or late at closing (a time before the day-close hour is the night after), show in the log book, the sheet's Timings tab and the daily summary | Owner: the café's Excel tracked how late each outlet opened; drawer times come from the device, so offline days count too |
| Weekly sales target (14 Dec 2026): the owner sets each outlet's ₹ target for the week from Sunday on the dashboard; each day is measured against a seventh of it and the week so far against all of it (with ahead or behind pace). A week with no target keeps the last one. Shown on the dashboard, the sheet's Target tab and the daily summary | The café's Mother File set a target every Sunday and coloured each day red or green against it |
| Monthly accounts for the CA (14 Dec 2026): a second Google Sheet per outlet ("· Accounts"), a column per month of the financial year with a year total: profit and loss, month-end balance sheet, stock, daily sales, purchases, expenses, fixed assets, owner entries. Counter fills what it records; stock is valued from the ledger at the last price paid, so a month's closing is the next month's opening. The owner types only bank, supplier dues, loans, other assets and money owed, capital, other drawings and fixed assets, in Counter (owners only; balances carry forward). Drawings come off capital and discounts come from the bills, fixing the café template's two mistakes | Owner: the CA gets the accounts without anyone filling the Excel; typing into the sheet would be lost on the hourly rewrite |
| Close the day (14 Dec 2026): the business day stays open until staff press **Close the day** (top bar, or the drawer). Bills, KOTs, receipts, cup counts and wasted cups go on the open drawer's day however late it is; past the day-close hour the counter shows "Still on <day>" with a Close the day button. A drawer left open more than two days no longer holds the server's day back | Owner: the day must not end by itself at midnight; late nights belong to the day they started |
| The hourly wake-up (daily summary, Google Sheets) runs in the database with pg_cron at 7 past each hour (14 Dec 2026); where it calls is set once on the live project with the secret key, so a local stack calls nothing. The GitHub job stays as a backup | GitHub's free schedule ran the "hourly" job only every 10 to 20 hours, so sheets and summaries came late |
| Dispatches (14 Dec 2026): what the central store sends (an order, or a plain move to an outlet) leaves the store at once and waits "on the way" until the outlet accepts it on the counter (**Stock in**, device key) or in Inventory, with what actually came. Short is written off at the store as wastage ("Short at <outlet>"), extra also leaves the store. Running low: less than 30% left at an outlet of what the store last sent it, shown on that counter and on the store's Orders tab; the next dispatch clears it. Whoever runs the store can send to any outlet | Owner: stock must be checked at the outlet before it counts, and both ends must know when an outlet runs low |
| Cup refill (14 Dec 2026): the Cups tab adds SRC (sealed: cups accepted from the store, not opened yet, carried from day to day) and TOC (open at the counter: the rest of the stock) at each close, and a sheet formula "Open from SRC" = when TOC is 24 or fewer, enough to bring it to 50, never more than SRC; then TOC after opening and SRC left | The café's cup sheet refilled the counter from the sealed stock by this rule |
| Opening by notes (14 Dec 2026): the drawer opens on counting notes; each note shows what the last close left on that counter and says if it is short or extra, with "Matches last close" or "Not what last close left". The first count on a counter is where it starts; closing still counts note by note, and that count is the next opening's check | Owner: the cash in the drawer is checked note by note at every opening and closing |
| A personal device keeps a cash drawer too (14 Dec 2026), unless switched off on it (Start the day: "No cash drawer on this device", or This counter settings); the switch is remembered per device | The test café bills on the owner's PC as its only counter, so it had no drawer and no Close the day; an owner's phone that only looks in turns it off once |
| Central store screen (15 Dec 2026): the store can have a paired tablet (never a personal device; nothing is billed there, enforced on orders). Store staff (role `store`, PIN on that tablet, only at the store) land on `/store`: Inventory locked to the store, with purchases and their rates (which set the cost), batches made, counts, wastage, orders and sending to any outlet; no recipes, profit or materials setup. Owners and managers open it from the Central store row on Home | Owner: the store's own people buy (with rates), make and send, on their own tablet, without seeing sales |
| Owner dashboard (15 Dec 2026): one more Google Sheet per café, "<café> · Owner dashboard", in its folder, written after the outlets' sheets each hour: today, this week and this month per outlet and all together; a row per week (from Sunday) and per day per outlet with sales against target, discounts, dues given and paid back, cash short or over at close, expenses, purchases and late openings, red where under target, short or late. Linked from Google Sheets in Counter | The café's Mother File, across every outlet, without anyone typing it |
| Hazri link (15 Dec 2026): staff attendance stays in Hazri (its own project, staff check in and now check out on their phone at the shop). The owner makes a read-only key in Hazri (Settings, Connect to Counter); the seller pastes it in Counter HQ and picks the Hazri shop for each outlet. The key is kept server-only (`private.hazri_links`); the hourly sheets sync reads Hazri's `integration` function and writes each outlet's Attendance tab: IN, OUT, MENUT (minutes worked), hours, status, who checked out | Owner: IN, OUT and minutes worked per staff per outlet in the sheets; two separate databases joined server to server, Counter never writes attendance |
| Owner-only folder (15 Dec 2026): each café's folder (outlet sheets, CA workbooks, owner dashboard) is shared only with the café's current owners, checked every hour: a new owner gets it, an owner removed or switched off loses it. The seller's Google account owns the files and is never removed; a café that shows no owner at all keeps its sharing (a hiccup, not a change). New cafés and new outlets get every sheet on the next run | Owner: the sheets are for the owner only |
| Central store page and Recipes page (17 Dec 2026): Home's Central store row opens `/central-store`, the store on its own page with a **Preparation** tab first (what the store makes: New preparation, Recipe & steps, Make a batch, recent batches); the store tablet opens on it too. `/recipes` lists every item and size with what it uses, cost and food cost, with search and a category filter. Only owners write recipes; store staff and managers make batches | Owner: the batch system was hidden behind the Materials tab and recipes had no place of their own |
| Daily snapshot (17 Dec 2026): `/snapshot` (from the Dashboard and My outlets) shows yesterday in cards, one at a time with Skip (to the end) and Next: gross sales against the average of the same weekday in the three weeks before (weeks with no sales left out) with four bars; each outlet against the average outlet (only with two or more); orders and average order value against the same day last week; and the share of counter bills with the customer's number (Zomato and Swiggy left out), per outlet and against all outlets; then "All caught up". One RPC, `daily_snapshot`, returns the four days per outlet; the sums are worked out in the app | Owner: the Petpooja-style morning snapshot, with no new tables |
| Live outlets (18 Dec 2026): `/live-outlets` for owners and managers (managers see their outlets) has Status (open since, minutes late, sales, last bill, running orders, tickets in the kitchen, items sold out), Live orders (running orders across outlets and the latest bills, refreshed on every bill), Sold out (with Back in stock), Closing (last 7 business days: drawers closed, cash short or over, cups counted, stock counts), Approvals and Activity (the audit log plus drawers opened and closed). **Lock outlet**: the owner locks an outlet with a note; its counters show "Billing is locked" on their next check (`counter_stock`, every 3 minutes) and the server refuses bills made more than 5 minutes after the lock, so a bill already printed offline still syncs. **Purchase order approval**: a stock order placed (`place_stock_order`) by anyone but the owner waits for the owner; until then the store can't send it and a vendor delivery can't be taken in (a trigger); turning it down cancels it with the reason. The store sending on its own is a dispatch and needs no approval | Owner: the Petpooja menu items (live orders, store status, out of stock, closing stock, PO approval, user logs, lock outlet) in one place |
| Staff and shifts in the sheets (18 Dec 2026): Hazri now keeps a shift per employee and marks late from the shift start (plus grace), not the shop's opening; staff with no shift use the opening time. The outlet sheet's Attendance tab shows each person's shift and when the shop opened and closed that day (from the counter's drawers, as on the Timings tab). A new Staff tab puts each person's bills and sales (who billed, from Counter) next to their days, hours and late days (from Hazri) per month, with sales per hour worked; people are matched by name, so they need the same name in both | Owner: staff work shifts, so arriving after opening is not late; performance needs hours worked from Hazri |
| Sheets keep the café's edits (18 Dec 2026): every worked-out cell is a formula (Cash values, totals, ATC and differences; cup differences; target percentages; hours; average bill; P&L, balance sheet and stock lines; a Total row of SUMs over each day-by-day tab). Day-by-day tabs (Cash blocks, Daily sales, Items, Categories, Cups, Timings, Target, Expenses, Attendance, and the CA workbook's Daily sales, Purchases and Expenses) are rewritten only for today and yesterday, and days missing from the sheet are added in place; older rows are never touched, so typed numbers and the café's own formulas stay. About, Stock, Staff, P&L, Balance sheet, Fixed assets and Owner entries are still rewritten hourly | Owner: changing a number in the sheet must change the totals, and must not be lost the next hour. A late correction in Counter to a day older than yesterday no longer reaches the sheet |
| Daily target (18 Dec 2026): besides the week's, the owner can set an outlet's target for any one day (dashboard, Day target); that day is measured against it instead of a seventh of the week's, and it works with no week target. Blank goes back to the seventh. The Target tab shows where each day's target came from, above or below it, and where the week should be by that day | Owner: busy days (weekends, festivals) need their own target |
| Silent printing and remove-all (18 Dec 2026): Counter for Windows prints bills and KOTs straight to the Windows default printer with no dialog (a preload bridge, `counterShell.print`); if that fails, or in a browser, the usual print dialog opens. An item card in the bill has an X in the corner opposite its count that takes every one of that item off the bill; what the kitchen has a ticket for stays, and comes off through the ticket with a reason | Owner: the print dialog slowed every bill; one tap to clear an item. Browsers can't print without a dialog, so this needs the Windows app (and the receipt printer set as default) |
| Counter.exe updates itself (19 Dec 2026): on start and every 6 hours it reads `counter-desktop.json` on the `apps-latest` release; when the Windows app's own code (`apps/desktop`, its git tree id) changed, it downloads the new exe in the background, checks its SHA-256 and copies it over itself once Counter closes. Copies from before this need one swap by hand; their data (pairing, queued bills) is in the PC's app-data folder, so nothing is set up again | Owner: going to every outlet to reinstall is not practical. Only shell changes download anything, so an ordinary push costs the counters no data |
| No sign-out on a weak connection (19 Dec 2026): every screen asks `isSignedIn` (packages/db), which counts a session whose hourly renewal failed for lack of internet as still signed in (the saved session stays on the device and renews when the internet is back); only no session, or a renewal the server refused, goes to sign-in or the PIN | Owner: Counter kept asking to log in again. After a night, a PC waking from sleep or an internet drop, the first screen change renewed the token offline and the app took the failure for signed out |
| Fewer taps per bill (20 Dec 2026): Bill paid closes by itself after 6 seconds when there is no change to hand back (any tap on it keeps it open); a per-device switch on it prints every bill as soon as it is paid; an item whose only choice is its size is added by the size tap. A plain bill is item, Pay, Bill paid | Tap count of the counter's common actions: New bill and Print were a tap each on every bill, and sized items needed a second confirm |
| Back office menu (20 Dec 2026): on a PC every owner page has a grouped menu down the left (Overview, Sales, Menu and stock, Money, Team and outlets, Settings; one list in `owner-nav.ts`); on a phone or tablet Home lists the same groups. Settings kept as sheets on Home open from anywhere with `/home?open=…`. Never on a shared counter device | Owner: the tile wall didn't feel like a real POS back office; everything should be one click away and organised |
| Owner overview, dashboard and reports hub (20 Dec 2026): Home shows today across outlets (sales, bills, average, cash against last week), a Needs a look list (stock orders waiting, outlets locked, items sold out) and each outlet's state (open since, not open yet, closed) with its sales. The dashboard has Today, Yesterday, 7 days, This month and Last month (`dashboard_range`): gross and net sales, bills, average bill, discounts and cash, each against the same weekday last week (one day) or the run before; sales by hour and by day, payment modes, order types (Zomato and Swiggy apart), outlets, best and slowest items, and money out. Reports opens on a hub: every report in groups with a search and starred favourites (kept on the device), plus the reports on their own pages; each report opens alone with a report picker | Owner: the back office should feel like Petpooja's, organised and full of features, without copying it |
| Menu screen (21 Dec 2026): Menu items lists every item by category with a category rail on PC (a picker on phone), search, an outlet to show prices and sold out at, and a Show filter (all, on the menu, off, sold out). Tick items (or pick all) for one action on all of them: sold out or back in stock at the outlet, and for owners off or on the menu, change prices (raise or lower by % or ₹, to the nearest rupee, sizes too, with a preview), move to a category, GST slab or food mark, through one owner-only `bulk_update_items` (up to 500 items; price changes go in the audit log). Excel downloads the menu, a row per size | Owner: the back office should feel like a real POS menu screen; changing prices or GST one item at a time was slow |
| Inventory overview (21 Dec 2026): Inventory opens on an Overview for the picked outlet: stock worth at cost, running low, run out, stock used and wasted in the last 7 days (at cost), stock orders open; a calendar of the month's days with a stock count (`stock_count_days`), missed days in red, with Count stock; running out soonest, from each material's use over the last 14 days (sold, in batches, wasted); and what was used and wasted most. Stock gets a search, a Running low / Run out filter and CSV; Purchases a date range, vendor and bill-number filter, a total and CSV, and each vendor's total. The open tab stays in the address. Sending from the store and accepting at the outlet are unchanged | Owner: an inventory dashboard like Petpooja's, keeping Counter's own stock flow |
| Forgotten drawers (21 Dec 2026): an open drawer keeps bills, KOTs and receipts on its day through the next day at most (`billingDay` in pos-core); a drawer older than that was forgotten, and bills go on today. A counter opening with an earlier day still open asks to close it (Close that day now / Later) and keeps a banner, red once forgotten. Each counter reports what it holds after syncing (queued, refused with reasons, the open drawer's day; `report_device_sync`, `devices.sync_report`); `outlet_status` takes today as the outlet's day unless a drawer is still on yesterday, and lists drawers never closed and refused entries, shown on Home (pill and Needs a look) | Coffee Century's counters billed three days on drawers never closed, so every bill went on 18 Dec and nobody could see it from the back office |
| Late closes reach the sheets (21 Dec 2026): when a drawer is closed for a day older than yesterday, that day's rows in the day-by-day tabs (Timings, Cups and the rest) are written once more on every hourly run for 48 hours after the close; Cash blocks still marked as open were already rewritten | A counter closed days late left its closing off the sheet, because only today and yesterday are rewritten |
| Counters never stall (24 Dec 2026): every request to the server gives up after 30 seconds (`fetchWithTimeout` in packages/db), and a sync running over 2 minutes no longer stops the next one. A new version of Counter loads by itself once the counter has been left alone for 5 minutes with nothing on the bill and the drawer closed, and an open Counter checks for one every hour | Coffee Century's counters closed the day in front of the owner but the close never reached the server: one request stuck on a dropped connection held every send back until Counter was restarted, and counters left open for days still ran code from before the fixes |
| No GST registration (26 Dec 2026): a third GST setting, **Not registered** (`gst_scheme = unregistered`), in HQ and the owner's business details. Its bills print as a plain **Bill**, with no GST lines and no GST statement, and the whole price counts as sales (as on composition) | The Heaven Cafe & Restro has no GST registration; it can issue neither a tax invoice nor a bill of supply |
| Put on due (26 Dec 2026): any paid bill has **Put on due** in Bills, beside Change payment, like Aurevyn's Credit; it opens the payment change on On due with the reason "Will pay later". A bill billed with no customer number asks for the customer's name and number there; they are saved on the bill and in customers with the change (`change_payments` takes `customer`), so the due shows under Dues. A manager's PIN approves it, as with any payment change | The Heaven Cafe & Restro settles many tables on credit, and the number is often not taken at billing |
| Clear due and Cash + UPI (27 Dec 2026): a bill on due has **Clear due** in Bills, which opens Dues on its customer's number and what that bill owes; Dues and Change payment both offer **Cash + UPI** (type the cash, the rest is UPI). A due paid back in both is two receipts, so the cash counts in today's drawer | Owner: paying back a due was hard to find, and customers often pay part cash, part UPI. Clearing a due is a receipt, not a payment change, so it lands in the drawer of the day it was paid |
| Shift table from the bill (27 Dec 2026): a dine-in bill with a table has **Shift** beside it, which opens Tables on "where to?": a free table moves it there, a busy one joins its bill (as before). A bill with nothing sent yet just changes its table. The table map's button is now **Shift or join** | Owner: moving a table was hidden behind the table map's Move or join |
| In front of the operator (27 Dec 2026): typing a customer's number on a bill shows "Owes ₹X from bills on due" with **Clear due**; Bills shows how each bill was paid (Cash, UPI, Cash + UPI, On due, Due cleared), an **On due (n)** filter when any are, and Clear due on each such row; a bill's actions (Change payment, Put on due, Clear due, Void) sit above its receipt, not below. What a bill still owes is the customer's balance (server, less payments here not synced yet) laid over their bills, oldest cleared first. Top bar labels stay under the icons up to 1800px wide | Owner: the new features must be visible without looking for them, and the screen must not feel cluttered; the top bar squeezed the search box at 1536px |
| Cash + UPI and On due on the bill (27 Dec 2026): the bill's payment row is Cash, UPI, Card, **Cash + UPI**, **On due**; Pay opens on that choice. Cash + UPI takes the cash on the number pad and shows the UPI QR for the rest (two payments, cash in the drawer). Split stays for anything else. The row's extra choices aren't kept on the cart; the next bill starts on its usual mode | Owner: the new options must be in front of the cashier, not inside the payment window |
| Short dedicated stamp-link domain for `/s/` and `/q/` only | It's baked into tags; the brand domain can change |
| Counter HQ (sign up cafés, customer IDs `C-1001…`, subscriptions) runs only on the seller's PC; the secret key stays in its local server (127.0.0.1), never in a page | Owner decision: no hosted admin. A key in a browser bundle would expose every tenant |
| Custom price per café, as subscription periods marked paid by hand | Owner decision; no payment gateway yet |
| After the last period ends + grace days (default 7), the back office locks; billing never does | A café is never stuck mid-rush; the lock is still a reason to renew |
| New owners get a one-time set-up link sent on WhatsApp, not an invite email | Supabase's free email only reaches the project's own team |
| Owners can update only their business details on `orgs`, not plan, modules or customer ID | Column-level grant; otherwise owners could switch on paid modules |
| Discounts come off before GST (a bill discount is shared across lines by value); cashiers may give up to 10%, more needs a manager PIN; big discounts go in the audit log, unapproved ones flagged but never refused | GST must be on the reduced value; a printed, paid bill must never be lost |
| Inventory is a ledger (`stock_movements`); sales take recipe stock out in the database when bills sync, voids put it back; each movement keeps the cost at that moment | Stock is traceable; offline bills deduct once they sync; P&L gets a true cost of items sold |
| Recipes per item, per size (replaces the item recipe for that size) and per add-on (on top) | A large latte uses more milk; an extra shot uses more beans |
| Margins and food cost are worked out on the price without GST; profit by item uses the cost of the stock each sale actually took (`stock_movements.order_item_id`), not today's cost; food cost over 35% is flagged | GST isn't the café's money; costs change between purchases |
| Things made in-house (cold brew, syrups) are materials marked *made here* with a batch recipe of bought materials only (no batch inside a batch); a batch's cost becomes that material's cost | Sales stay costed through the ordinary stock ledger, and no recipe loops are possible |
| SOPs ("How to make") are per item, not per size, plus one per batch made here; the owner writes them, counters and the kitchen read them with the device key (`outlet_sops`) | One set of steps per drink is what staff follow; kitchen tablets may have no session |
| The subscription lock is enforced by database triggers on back-office tables; billing, voids, shifts, the owner phone, sold-out toggles and PIN resets are never locked; the secret key (HQ) bypasses | A screen-only lock can be bypassed; a café must never be stuck at the counter |
| Customer phone lists: owners and managers browse; anyone billing can look up only the number typed | Privacy |
| Keep-alive pings the live project daily with its public key | The free project paused once (Dec 2026) and every café would stop syncing |
| Counter also ships as a portable Windows .exe (Electron) and an Android APK (Trusted Web Activity), both thin shells around the live app, rebuilt by GitHub Actions on every push and published at the `apps-latest` release; Counter HQ is a .exe on the seller's PC that starts HQ from the project folder | Owner request (2 Dec 2026): shareable installers that update when pushed. Shells load the live app, so pushes reach installed copies without reinstalling; the APK signing key lives outside the repo (C:Users<you>.counter-signing) and in GitHub secrets |

**Still open:** kiosk GSTIN, stamp-link domain (placeholder in config), NFC reader model (RC522 or PN532). Not built yet: daily sales roll-up tables (`daily_outlet_sales`, needed only when the database nears 500 MB), Sentry error reporting (needs a Sentry account/DSN).
