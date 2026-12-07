# Accounts OS

Bokaria Group accounts portal. First module: **Find The Gap (Antispot coworking) billing** — replaces Dinesh's AutoCrat mail-merge (two Google Sheets + two Docs templates) with one tool: member master with dated rates → monthly drafts → Dinesh reviews and approves → numbered → emailed from ftgaccounts@intermode.in → permanent register, payments, dues.

## Stack
- Next.js 15 (App Router, server actions), deployed on Vercel.
- Data: Supabase project **tte-tool** (`vpbaycyfeolbaerciywi`), all objects prefixed `acc_` (Tanay chose not to pay for a separate project). Server-only access with the service role key; RLS on with no policies and `anon`/`authenticated` revoked on `acc_` tables. Migrations in `supabase/migrations`.
- PDFs: pdfkit, Open Sans (in `fonts/`), layout copied from FTG's Google Docs template (`src/lib/pdf.ts`).
- Auth: Google sign-in, allow-list in `acc_app_users` (roles admin / accountant / viewer), signed cookie (`src/lib/session.ts`).
- Sending: Gmail API `gmail.send` as the entity's `sender_email`; refresh token in `acc_mail_connections` (connected from Settings).
- Cron: `vercel.json` → `/api/cron/prepare` on the 25th prepares next month's drafts and emails Dinesh. Nothing is approved or sent automatically.

## Rules that matter
- **Dinesh approves every invoice.** Numbers are given only on approval (`acc_take_number`), in member order, never reused. Cancelled invoices stay in the register.
- Rates live in `acc_billing_items` with `effective_from/to` — a rate change closes the old line and opens a new one (history kept, with `source`).
- GST: 18% on SAC 997212. Place of supply = member `state_code` (from GSTIN, or set for URP). Same state as FTG (33) → CGST 9 + SGST 9, else IGST 18. Each tax rounded to the rupee.
- Part months are prorated by days and flagged (matches Dinesh's Outsource Pro 22–31 Dec seat: ₹2,258).
- A sent invoice can be **revised under the same number** only until the 11th of the next month (before GSTR-1) and is re-sent as a reply in the same Gmail thread; after that, credit note.
- Amount in words must match Dinesh's style ("Rupees thirty three thousand and forty only").
- Every change goes through `src/lib/invoices.ts` or `src/app/actions.ts` and writes `acc_audit_log`.

Start every session by reading `HANDOFF.md`, and update its Status and Log before you finish.

## Commands
- `npm run dev` (needs `.env.local`, see `.env.example`)
- `npx tsx scripts/test-lib.ts` — money/words/GSTIN/GST/proration tests + sample PDFs
- `npx tsx scripts/seed-ftg.ts` — generates the one-time FTG import SQL (already applied 7 Dec 2026)

## Related automations (outside this repo)
- Bank credits: Apps Script in tanay@findthegap.in + n8n workflow fill the "Bank Recd - 26-27" sheet daily from YES Bank e-statements. Accounts OS reads that sheet (`src/lib/banksync.ts`) to mark invoices paid — the sheet stays the source of truth.
- Dues check: scheduled Claude task every 5 days; to be switched to read the Accounts OS register.
