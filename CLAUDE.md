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
- **Dinesh approves every invoice.** Numbers are given only on approval (`acc_take_number`), in member order. Cancelled invoices stay in the register and keep their number. Only the **last** invoice of the series can be deleted, giving its number to the next one (Tanay, 31 Dec 2026): `deleteLastInvoice` / `acc_delete_last_invoice`, only with no payment, before the GST return is due, once a fresh read shows Tally no longer has the number, and with a copy kept in `acc_deleted_invoices`. Never loosen those checks without Tanay's OK.
- Rates live in `acc_billing_items` with `effective_from/to` — a rate change closes the old line and opens a new one (history kept, with `source`).
- GST: 18% on SAC 997212. Place of supply = member `state_code` (from GSTIN, or set for URP). Same state as FTG (33) → CGST 9 + SGST 9, else IGST 18. Each tax rounded to the rupee.
- Part months are prorated by days and flagged (matches Dinesh's Outsource Pro 22–31 Dec seat: ₹2,258).
- A sent invoice can be **revised under the same number** only until the 11th of the next month (before GSTR-1) and is re-sent as a reply in the same Gmail thread; after that, credit note.
- Amount in words must match Dinesh's style ("Rupees thirty three thousand and forty only").
- Supabase returns at most 1,000 rows per request: any list that can grow past that (ledgers, vouchers, invoices, payments, bank lines) must be read with `allRows()` from `src/lib/db.ts`.
- **Never email a member twice** (Tanay, 2 Jan 2027). `sendInvoice` takes the invoice first (`sent_at` set while still `approved`) and frees it only when the mail surely did not go. No clear answer from Gmail → held until Dinesh checks the Sent folder (`allowResend`, or "I sent it myself"). A second invoice to the same member in the month with the same total, or also for the membership, is held until he confirms it on its own page. An invoice dated later than today waits for its day, unless he sends it from its own page. Document emails: one a day per member. Credit notes: not the same amount twice. Any new kind of email needs a check like these.
- **Paid in advance** (`advance.ts`, Tanay 31 Dec 2026): a receipt is an advance only when the member owes nothing sent and the amount is exactly the unsent invoice's (in full, or less 10% TDS if they deduct it). Only then does the invoice email say the payment was received. Never guess from another amount; Dinesh can always set the receipt aside.
- **Bank → Tally:** match bank lines to Tally vouchers by the bank reference, never by amount and date alone when both have one (`matchLines`). Never put a line that Tally already has, or a ledger name Tally doesn't have, in the download. Never change a rule someone saved by hand, and never learn from Google Pay, cash or cheque lines. Hints (`hints.ts`) may offer a ledger for those, but only an open invoice matching amount and name may fill a line in; every other hint waits for Dinesh's click. Splits and conflicts are Dinesh's to confirm.
- **Tanay's mails:** the bank automation may read only mails sent from tanay@findthegap.in to ftgaccounts, and only while a receipt with no payer name is waiting. Store the facts, never the mail. What it finds is only offered (`mailpay.ts`). Don't widen this without Tanay's OK.
- **Member documents in Drive:** only add files and folders inside the member details folder (`docs_root_url`). Never write code that deletes, moves, renames or shares Drive files. Emails asking for documents go only when Dinesh presses Send.
- **Posting to Tally** (`tallypost.ts`, live 28 Dec 2026 on Tanay's decision; widened 29 Dec): bank lines, sent invoices and vendor bills, each checked, sent as one voucher and read back, one after another. Only after Dinesh presses Post on what is shown to him. Several with one approval only for bank lines that are routine (`routine.ts`, checked again on the server) and for invoices after the first has gone in clean; never for bills. If one of a batch needs a look, the rest are not sent. Create only: never write code that alters, cancels or deletes in Tally, or creates ledgers. Never resend a voucher whose outcome isn't known; read Tally instead. Automatic posting without his click needs Tanay's OK.
- **Vendor bills** (`bills.ts`, `tallydocs.ts`): files go to the private bucket `acc-bills` and are read by n8n `Jfu7q2sz9ynwR4sE` (Gemini). What was read is a draft; figures are never corrected silently, only flagged. Keep `acc_entities.tally_post_sales` / `tally_post_bills` off until `tally_docs` has been filled in from real vouchers in that company's Tally.
- Every change goes through `src/lib/invoices.ts` or `src/app/actions.ts` and writes `acc_audit_log`.

Start every session by reading `HANDOFF.md`, and update its Status and Log before you finish.

## Commands
- `npm run dev` (needs `.env.local`, see `.env.example`)
- `npx tsx scripts/test-lib.ts` — money/words/GSTIN/GST/proration tests + sample PDFs
- `npx tsx scripts/seed-ftg.ts` — generates the one-time FTG import SQL (already applied 7 Dec 2026)

- `npx tsx scripts/test-kyc.ts` and `scripts/test-tally.ts` — document checklists; Tally and bank matching; `scripts/test-mailpay.ts` — payments in Tanay's mails; `scripts/test-advance.ts` — members paying early; `scripts/test-send.ts` — no invoice emailed twice (stand-in `server8.mjs`); `scripts/test-docs.ts` — sales and purchase vouchers, bill drafts, routine lines

## Related automations (outside this repo)
- Bank credits: Apps Script in tanay@findthegap.in + n8n workflow fill the "Bank Recd - 26-27" sheet daily from YES Bank e-statements. Accounts OS reads that sheet (`src/lib/banksync.ts`) to mark invoices paid — the sheet stays the source of truth.
- Dues check: scheduled Claude task every 5 days; to be switched to read the Accounts OS register.

## Vercel deploy rules (cost savings, set by Tanay 12 Dec 2026 — follow in every session, no need to be asked)

Every Vercel build costs money (build CPU minutes are the biggest line on the bill), so:

- **Batch your work.** Commit as often as you like, but push once when a piece of work is finished and tested — not after every small fix. One push = at most one build per project.
- **At most one build a day (Tanay, 22 Dec 2026).** Finished work is pushed with `[skip deploy]` and goes live in one evening build, after Dinesh stops at 6 pm IST. Build sooner only for a fault that could put wrong entries in Tally, send a wrong invoice or stop Dinesh working, or when Tanay asks. Say in the reply whether a change is live or waiting. While code is waiting, every push needs `[skip deploy]`, notes-only ones too: the gate compares with the last deployment, so any push without it builds the waiting code.
- **The build gate** (`scripts/vercel-ignore.sh`, the `ignoreCommand` in `vercel.json`) decides on Vercel whether a push builds:
  - only `*.md`, `docs/`, `tests/`, `test/` (and the extra folders named in `ignoreCommand`, e.g. `migrations`) changed since the last deployment → **no build**;
  - `[skip deploy]` in the commit's **first line** → no build (the change goes live with the next build);
  - `[force deploy]` in the first line → always builds (use only to force a redeploy);
  - pushes to any branch other than `main` (previews) build **only** with `[preview]` in the first line.
  - Markers anywhere else in the message are ignored, so describing them in the body is safe. Test on a preview only when a change is risky; otherwise test locally.
- Use `[skip deploy]` for handoff/notes-only or test-only commits that touch other files, and for intermediate pushes when more commits are coming soon.
- **Do not add new serverless function files** (a new file directly under `api/` in a Vite/static project) unless there is no other way — each one is packaged separately on every build and stored for every deployment. Add new endpoints as a new route inside an existing function (a `view`/`action` parameter or the app's router).
- Never weaken or remove the build gate, never set a project's build machine above the current setting, and never turn previews back on for every branch without Tanay's OK.
- After a push that should deploy, check the deployment reached READY (Vercel MCP `list_deployments`); if the gate skipped something that should be live, push again with `[force deploy]` in the first line.
- Old deployments are cleaned up by the retention policy set in each Vercel project (Settings → Build and Deployment → Deployment Retention). Don't change it, and roll back only to recent deployments.
