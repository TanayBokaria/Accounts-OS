# Accounts OS — handoff

Keep this file current. Anyone (person or Claude session) picking up the work starts here, then reads `CLAUDE.md` for the rules.

_Last updated: 2 Jan 2027_

## What this is
Find The Gap (Antispot coworking) billing tool, the first module of Accounts OS. It replaces Dinesh's AutoCrat mail-merge and the invoices he types by hand. Dinesh approves every invoice before it goes out (Tanay's rule).

- **App:** https://accounts-os-kappa.vercel.app (Vercel project `accounts-os`, team `tanaybokaria-8545s-projects`, `prj_EodBZ93hvOPGzZWRh3ObPnvHK6uG`). Deploys on every push to `main`.
- **Repo:** github.com/TanayBokaria/Accounts-OS
- **Data:** Supabase project `tte-tool` (`vpbaycyfeolbaerciywi`), tables `acc_*`, storage bucket `acc-invoices`.
- **Sign in:** Google, intermode.in accounts only (OAuth client is "Internal" to the intermode.in Workspace).
  - Allowed users are in `acc_app_users`: tanay@intermode.in (admin), tanay@findthegap.in (admin, but it can't pass the Internal client), ftgaccounts@intermode.in (Dinesh, accountant).
- **Sends from:** ftgaccounts@intermode.in, CC tanay@findthegap.in.

## Status
| Step | State |
|---|---|
| Schema (migrations 0001–0020) | ✅ applied |
| Seed: 34 members, 38 rate lines, Dec invoices FTG/306–339 (₹10,01,534). FTG/305, 340–343 (made by Dinesh by hand) imported. Next number on 31 Dec: FTG/346/26-27 | ✅ applied |
| App build | ✅ passes (`npx next build`) |
| GitHub repo + Vercel project (functions in Mumbai, bom1) + env SUPABASE_URL, SESSION_SECRET, CRON_SECRET, APP_URL | ✅ |
| `SUPABASE_SERVICE_ROLE_KEY` in Vercel | ✅ Tanay pasted |
| Google OAuth client: GCP project `accounts-os` (number 789071900727) in intermode.in, owned by **admin@intermode.in**, Internal, Gmail API on, Drive API on (23 Dec), scopes openid/email/gmail.send; `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in Vercel | ✅ Google accepts client + redirect |
| Live smoke test (all pages, PDF, CSV) with a 10-minute viewer test session | ✅ 7 Dec |
| Dinesh signs in and connects ftgaccounts in Settings (Gmail send + Sheets read-only) | ✅ 8 Dec 17:42 |
| Bank receipts sync from the "Bank Recd" sheet (on page open if older than 10 min, daily cron 11:00 IST, Sync now button) | ✅ live |
| January drafts (prepared 25 Dec) | 35 drafts, ₹10,62,590, none approved at 18:10 on 31 Dec. 34 are dated 1 Jan; Veer Maritime is dated 21 Jan |
| Go live: January invoices from the tool | 🎯 1 Jan 2027 |
| **Bank → Tally** (`/bank`, `/tsb/bank`): every e-statement line gets a ledger from rules, Dinesh's bank sheet and what he enters in Tally; he checks, downloads one Excel file and imports it into Tally. Refuses names Tally doesn't have, never includes what is already in Tally, warns when a download never arrived | ✅ live for FTG and TSB; Dinesh using it from 22 Dec |
| n8n workflow `LjP2DsxkXJ5XJi5v` posts each real statement to `/api/bank/statement` (nodes "Real Statement?" → "Send to Accounts OS", errors don't stop the sheet path) | ✅ published 11 Dec |
| Statements 30 Nov – 10 Dec backfilled into `acc_bank_txns`, all days add up | ✅ 11 Dec |
| Works on phones and tablets (Menu button below 1100px, tables become cards on phones, fixed Approve/Send bar, home-screen icon) | ✅ 18 Dec |
| **Tally helper, stage 1 (read only)**: PowerShell helper on Dinesh's PC (ports 9000/9001, 10–6 Mon–Sat) reads companies, ledgers, debtor balances, sales and bank vouchers; learns ledger rules after each bank read. See `docs/tally-helper.md` | ✅ installed and running since 21 Dec |
| **Tally helper, stage 2 (post approved entries straight into Tally)** | ✅ live for FTG and TSB from 28 Dec 2026 evening (helper 1.4.0), off switch per business in Settings → Tally. Posted by 31 Dec 12:46: FTG 8 bank lines, 2 invoices, 1 bill; TSB 31 bank lines, 2 bills |
| **Invoices and vendor bills into Tally** (`/invoices`, `/bills`, `/tsb/bills`) | ✅ live 30 Dec: invoices FTG only; bills FTG and TSB |
| **Cancel check in Tally, delete the last invoice, paid in advance** | ✅ live 31 Dec |
| **The Stubborn Baker (TSB)**: second business (migration 0006), own nav section, Bank → Tally at `/tsb/bank` | ✅ live 21 Dec: account 000563700001813 set; statements auto-forwarded from tanvi.bokaria@gmail.com to tanay@findthegap.in, opened by n8n with TSB's password and sent to Accounts OS only (never Dinesh's FTG sheet); 88 ledger rules (86 learned from Tally); 1–20 Dec backfilled. First forwarded statement confirmed end to end 22 Dec; 122+ ledger rules |

## Waiting on (31 Dec 2026, 18:10)
Done today by Dinesh: FTG/346 deleted here and in Tally (12:32), D Earth's rate ended 31 Dec, every bank line since 1 Dec cleared for FTG and TSB, SingX January checked by him (11 × ₹7,000 + ₹3,000 internet = ₹94,400).
- **Dinesh**
  - Nexotok (₹8,000 from 1 Jan, draft ₹9,440): the draft says 20 Jan to 19 Feb but is dated 1 Jan, and the member is on calendar months, with the dates typed into the rate line's text, so February's draft would come out wrong. If the cycle is 20th to 19th: member page → Billing "From joining date each month", day 20, and take the dates out of the rate text. No GSTIN entered: confirm they have none.
  - S.R. Trading 3929 (₹1,878): was the GST (₹143.32 + ₹143.32) left out in Tally on purpose?
  - Dot 6 receipts not matched to an invoice: ₹1,770 (19 Dec), ₹500 and ₹90 (26 Dec). Also ₹1,180 from an unnamed co-working customer (19 Dec).
  - Tally's "Load companies on startup" set for both companies, in one window.
  - One sample of his monthly TDS journal. The feature isn't built until he sends it.
  - What he asks individuals for as KYC documents.
- **Tanay:** does Sofia Ashraf renew after 15 Jan 2027? If yes: rate line, active, email address.
- **Raja:** a restore test of the Tally backup; block ports 9000/9001 on Dinesh's PC from other PCs only (Lakshmi's tool uses the same ports on her own PC).
- **Offered to Tanay, not answered:** daily check of the bank balance against Tally.
- **To check when it happens:** 88 Academics' January invoice (first "paid in advance" email and match); the first invoice approved in January takes FTG/346.

## Open questions
- "INVOICE" vs "TAX INVOICE" title: check with the CA. It's `acc_entities.invoice_title`.
- Outsource Pro: one line of 3 seats from Jan 2027 (Dinesh, 22 Dec 2026). Done.

## Next pieces of work
- **KYC upload to Drive (built 23 Dec, Tanay OK'd Drive access; live since 23 Dec 13:00).** Upload on the member page, straight from the browser to the member's folder under `acc_entities.docs_root_url`; find or create the folder; checklist by firm type; add only, never delete. Needs a Drive scope on ftgaccounts' connection (probably full `drive`, as `drive.file` can't see folders the app didn't make) and Dinesh reconnecting. 21 of 37 members have a folder linked. Checklists as Dinesh's own emails ask for them:
  - **Private limited** (Nexotok, 21 Dec 2026): incorporation certificate; MOA and AOA; MCA master data; mobile and email of MD/CEO; PAN, TAN, GST; all directors' Aadhaar and PAN; bank details/cancelled cheque; business write-up on letterhead.
  - **Partnership/LLP** (Tri-Bee, 23 Jan 2026): partnership deed; list of partners/MCA data; registration of firm; Form A; all partners' PAN and Aadhaar; firm's PAN, TAN, GST; bank details/cancelled cheque; write-up.
  - **Proprietorship** (Lexworth, 8 Oct 2026): PAN, TAN, Aadhaar, GST; address proof, mobile and email of proprietor; bank details/cancelled cheque; write-up on letterhead attested by the proprietor.
  - **Individual:** no separate list found in his mail; proposed PAN, Aadhaar, address proof, mobile and email, bank details, with GST/TAN only if they have them. To confirm.
- **Writing to Tally (Tanay's goal, 23 Dec):** scorecard (built 23 Dec) → Dinesh approves and the tool posts → coworking invoices → automatic posting last, one entry type at a time. Salaries, bonuses, advances, drawings, deposits and splits always wait for Dinesh. Before the first write: backups and a restore test, trial on a copy company, unique ID per entry, read-back, daily limit and off switch, tighter helper self-update.
- Aveline (reception@intermode.in) raises FTG's concentrate invoices directly in Tally with plain numbers (149 on 21 Dec), a separate series from FTG/n. The tool already reads them; they could help suggest who a Google Pay receipt is from.
0. **Instaspaces renewals (Tanay, 21 Dec):** Instaspaces (Pegasus) is billed only when they send a renewal request, and Dinesh does it by hand today. Later: spot the renewal request when it arrives, draft the invoice in Dinesh's exact format with the right company details, and send it once he approves. Peacock Wealth Management is no longer a member.
1. ~~Payments~~ done 7 Dec (sheet sync). Old note: the bank-credits automation (Apps Script in tanay@findthegap.in + n8n) should also POST each matched receipt to Accounts OS. That marks invoices paid and makes the Dues page live. Then switch the "FTG coworking dues check" scheduled task (`trig_01D9mNag6sEeutfFh2kS8xT9`) to read the register.
2. Reminder emails for unpaid invoices after N days, with Dinesh approving.
3. More Accounts OS modules (Tuk Tuk, Old Union Farm, portfolio): add an `acc_entities` row each; the billing code is already per-entity.

## Log
- **2 Jan 2027, 15:10: choose who gets an invoice, and future dates wait (Tanay's yes). BUILT AND TESTED, NOT LIVE: waiting for the 3 Jan evening build.** No migration.
  - Invoices page and month page: approved invoices are ticked; untick to leave one out (not remembered after a reload). `sendInvoice` refuses one dated later than today ("Dated later:") unless sent from its own page after a confirm. Revisions are exempt.
  - Tanay said no to background sending. Don't build it.
  - Why: Nexotok joins only on 20 Jan, but FTG/379 was approved dated 2 Jan. Dinesh is asked to delete it before sending the other 32, set the member to start 20 Jan, billed from the 20th, and make the first invoice on 20 Jan.
- **2 Jan 2027: "Send all" on the Invoices page, and no email sent twice (Tanay asked for both). Put live 2 Jan, afternoon, before the January invoices went out: that day's build.** No migration.
  - Dinesh looked for the button on Invoices; it was only on the month page (`/runs/…`). `send-all.tsx` now shows one card per month: sends every approved invoice one by one, drafts only link to where they are approved.
  - Rule in CLAUDE.md, "Never email a member twice". `MailUnsure` in `google.ts` = Gmail gave no clear answer (no reply, 5xx). `reviseSent` clears `sent_at`, so a revision can go out.
  - Tests: `scripts/test-send.ts`; `test-advance-flow.ts` and `test-post.ts` re-run: all pass.
- **31 Dec, 11:50: paid in advance. Put live 31 Dec, late morning, at Tanay's request (second build that day).** `src/lib/advance.ts`. A receipt for exactly the unsent invoice's amount (in full or less TDS), from a member who owes nothing sent, is shown as an advance on Dues, the month page and the invoice. The invoice email adds "We have received your payment of ₹… on …", and the receipt is matched after sending even when it came up to 62 days early. Set aside on Dues stops all of it. No database change.
  - Live data: only 88 Academics (₹28,080 on 30 Dec, January ₹30,680 less ₹2,600 TDS).
  - Tests: `scripts/test-advance.ts`; `scripts/test-advance-flow.ts` (needs the stand-in `server8.mjs`). `test-post.ts` re-run in full: all pass.
- **31 Dec, 11:30: deleting the last invoice (Dinesh asked through Tanay). LIVE 31 Dec 11:27.** Migration `0020_delete_last_invoice.sql` applied and build put live 31 Dec, late morning, on Tanay's yes: that is the 31 Dec build (function tested on a real Postgres with pglite).
  - Delete button only on the last number. Tally must not have it any more (Alt+D there first); a cancelled entry there still blocks it. The page watches Tally and opens the button by itself. For a sent invoice he ticks that the client won't use it.
  - First use: FTG/346, deleted by Dinesh 31 Dec 12:32 after he removed it in Tally. The number is free again.
  - First vendor bill posted: Touch Me Electricals 0582/26-27, ₹1,195, checked against the PDF and Tally: exact. S.R. Trading 3929 was caught as already in Tally.
- **31 Dec, 00:45: cancelled invoices are checked in Tally (Tanay asked). LIVE 31 Dec 11:27.** No migration.
  - `tallycancel.ts`: cancelling asks Tally for its sales at once; the invoice page says "still in Tally, press Alt+X" (never delete), and clears by itself once Tally shows it cancelled. States: in_tally, cancelled, gone (deleted instead), never, looking. If the company is closed, it is checked when it opens (`checkCancelled`). Looks only: nothing is cancelled in Tally from here.
  - Cancel is refused while the invoice is on its way to Tally. The form warns if it is in Tally, if money was received, and after the 11th (credit note).
  - Invoices page lists "Cancelled here, still in Tally" and "Cancelled in Tally, not here"; the second kind is no longer offered for posting.
  - `matchKnownFirst`: of two identical bank lines, the one not posted is no longer taken for already in Tally. Never happened in live data since 1 Nov.
  - **Tanay said no** to reading his mails for cancellations. Don't build it.
  - Tests: `scripts/test-twins.ts` added; the cancel cases are in `scripts/test-post.ts`.
  - 30 Dec: FTG/345 and 346 posted and read back correct, GST status included; FTG/344 corrected by Dinesh. First real vendor bill tried was a proforma (removed, right). FTG/346 (meeting off) and D Earth's rate: both done 31 Dec.
- **30 Dec, second build 12:10 (Tanay: "take all pending items live now").** Everything below marked "waits for the evening build" is in it. Invoice posting (FTG) and vendor bill posting (FTG, TSB) switched on after it, on the same instruction. Older notes below saying these are off are history.
- **30 Dec, 11 am: how Dinesh enters things in Tally (read from both books).**
  - Coworking invoices (FTG): type Sales, accounting view, number = FTG/n, bill ref New Ref = the number, one income ledger, party GSTIN/state/place of supply filled in. Same as `docImport`.
  - Vendor bills (FTG and TSB): type **Journal** (numbered by hand), voucher number = the vendor's bill number ("Default" when there is none), New Ref = the bill number, round-off on its own line, **TDS as a separate Journal** ("<bill no> TDS"). No reference field.
  - `tally_docs` filled in for both. Bill posting changed to match, live 30 Dec 12:10. Samples deleted.
  - The first posted invoice should also be looked at in Tally's GSTR-1 report: rate details are taken from the ledger, not sent.
  - **FTG/345 and 346** were emailed by Dinesh by hand (28 and 29 Dec), so they are still "approved" here and not in Tally. New button "I sent it myself" on an approved invoice (in the 30 Dec evening build) marks them sent; then they are the first two to post.
  - **FTG/344 in Tally has its GST (135 + 135) on Input CGST/SGST instead of Output.** Told Tanay; Dinesh must correct it in Tally. The register check compares only totals and party, so it did not catch this.
  - TSB was not visible in the morning: two Tally windows, only one gets port 9000. Approved by Tanay 11:47 and built: a post whose company (or Tally) isn't open goes back in line (`waitForCompany`), the helper is asked to look again every 45 s (`lookAgain`), and `resumePosts` goes on by itself; given up after 12 h. `not-open.tsx` says what to do on Bank, Bills and Invoices. No helper change.
- **29 Dec, night: invoices, routine lines and vendor bills into Tally — BUILT AND TESTED; live build 30 Dec 00:05 (invoice and bill posting were off then; on since 30 Dec 12:10).** Tanay asked for 1, 3 and 4 of the roadmap.
  - **Order matters:** migration `0019_tally_docs.sql` applied 29 Dec 22:45 on Tanay's yes. Deployed 30 Dec 00:05, which used that day's build.
  - Then read samples from Tally (helper on, Mon–Sat 10–6): `npx tsx scripts/sample-request.ts <from> <to>` prints the SQL. From the answers fill `acc_entities.tally_docs` (shape: `DocConfig` in `tallydoc.ts`), check that `docImport` matches how Dinesh's own vouchers look (bill-wise, GST fields, narration, voucher type), then delete the samples. An admin turns on Invoices / Vendor bills in Settings → Tally.
  - Routine lines work as soon as it is deployed: same switch as bank posting.
  - Bill reader: n8n `Jfu7q2sz9ynwR4sE`, published. Tried on one made-up bill only.
  - End-to-end tests: `scripts/test-post.ts` against the stand-in Tally and the real helper; all pass.
- **7 Dec 2026**
  - Studied Dinesh's setup.
  - Built schema, seed, app and the PDF to match his template.
  - Found December errors: SingX at ₹8,000/seat (reissued), Outsource Pro total off by ₹1, Capestone words typo.
  - Created repo and Vercel project.
  - Deployed. Smoke-tested all pages.
  - Fixed: imported December invoices are now in a Dec-2026 run. The home page had offered to "prepare December" again, which would have duplicated drafts. `prepareRun` now also skips anyone already billed for the month.
  - Synced December receipts (bank sheet up to 6 Dec) into `acc_payments` (source `bank_sheet`). 18 invoices are paid. 16 are due, totalling ₹3,57,844, which matches the scheduled dues check.
  - Late-November receipts (k network, Interiorise, I SOL, Zedcon) are treated as November's, as the dues check does.
  - Veer Maritime: member since 21 Oct, ₹36,000 + IGST, billed 21st to 20th, deducts TDS.
    - Added as a member. Their November invoice FTG/304 is imported.
    - The ₹38,880 received on 4 Dec paid FTG/304 in full (₹36,000 × 1.08 + TDS).
    - Their next invoice (21 Dec – 20 Jan) is a draft in the December run, dated 21-12-2026.
    - Anniversary members' drafts are now dated the day their period starts.
  - Instaspaces paused. Their invoices are one-off GST-registration-plan renewals per booking (FTG/303 Synergy in Nov, FTG/339 Pegasus in Dec), not monthly. Tanay to confirm.
  - December count: 34 invoices (FTG/306–339) is complete. FTG/303 and 304 were November.
  - Until the automatic link is built, re-run this sync by hand.
- **7 Dec 2026, evening:** bank receipts sync (`src/lib/banksync.ts`, migration 0003).
  - **Source.** The app reads Dinesh's "Bank Recd - YY-YY" sheet (current and previous month blocks) with the ftgaccounts Google connection, read-only scope `spreadsheets.readonly`. Only co-working rows count (Co-working Income column) dated from the register start (1 Dec 2026).
  - **Keys.** Each receipt is keyed `date|amount|n`.
  - **Matching.** Member: `bank_names` exact, then name contains, then a distinctive word. Invoice: the oldest unpaid sent invoice dated ≤ receipt + 3 days. TDS counted when amount = taxable × 1.08, or the remark says TDS and the member deducts TDS.
  - **Unmatched receipts** (cash or GPay with no payer, day passes) are listed on Dues for Dinesh to Match or Set aside. His choices are kept across syncs.
  - **Removals.** Rows deleted from the sheet are removed. `paid_amount` is recomputed from payments every time.
  - **Data.** `bank_names` is filled from the Automation - Name Map tab. 88Academics and Instaspaces are marked as deducting TDS.
  - **Settings needed.** The Google client needs the `.../auth/spreadsheets.readonly` scope added on Data Access.
- **8 Dec 2026**
  - The receipts sync hadn't run because ftgaccounts wasn't connected. Caught up by hand: Annai Golden ₹8,260 on 7 Dec → FTG/319. 15 invoices due, ₹3,49,584.
  - Tanay added the `spreadsheets.readonly` scope; the Google Sheets API must be enabled too.
  - Dinesh signed in as ftgaccounts, but hasn't clicked Settings → Connect yet.
  - Added a "Change type…" picker (private cabin / dedicated desk / office suite…) on invoice lines and member rate lines. It swaps the space type in the description without retyping.
  - The home page now shows a gold "Check & approve N" / "Send N approved" button when a month has work waiting.
  - **Member documents.** Member KYC and contract folders, from ftgaccounts' Drive folder `1xeL8TmfsXpScS2m9o-hDRWQ_D-IdmoOR` (migration 0004).
    - 21 members are linked: `acc_members.docs_url`, shown as a gold button on the member page and 📁 in the list. Editable under Details.
    - No folder yet: Annai Golden, AR Machineries, Atelier 101, Auger, Eastmount, I SOL, Illum, k network, Lexworth, Maharshi, Sampath P, SingX, SM Global, Tri-Bee.
    - Folders with no member: Peacock Wealth Management (created 8 Dec, maybe a new member?), Onsemble Global, Launch Ecom Solutions (likely former members).
  - **Live updates (`src/app/live-update.tsx`, `/api/version`), no Vercel add-on, free.**
    - Every 5 minutes, and whenever the tab comes back into view, an open tab refreshes its figures.
    - If a new deployment is live (commit SHA differs), it reloads into it.
    - It never reloads while someone is typing or has unsaved changes (`data-unsaved` on editors). In that case it shows a "newer version ready" banner and reloads as soon as they are free.
  - Correction: my 8 Dec catch-up missed two 7 Dec rows. Now added: Southshade ₹8,260 → FTG/308, and Adonmo ₹86,400 + ₹8,000 TDS → FTG/328. Annai re-keyed to `2026-12-07|8260|2` (it sits below Southshade in the sheet). 13 due, ₹2,46,924.
  - The sheet is now read at most once a minute (was 10) whenever home or Dues is opened, or the tab's 5-minute refresh runs. So there is effectively no lag once ftgaccounts is connected.
  - **First live sync failed.** Older month blocks in the sheet have their "Date | Particulars" header one row higher, so the parser picked the Oct/Sep blocks. Fixed: each block's header is found on its own row.
  - **Sync now works.** 18:20 run: all 22 December receipts in the sheet match the recorded ones, nothing missing. 13 invoices due, ₹2,46,924.
- **11 Dec 2026: Bank → Tally (migration 0005, `src/lib/statement.ts`, `tally.ts`, `bank.ts`, `xlsx.ts`, page `/bank`).**
  - **Statement capture.** The n8n FTG workflow posts each e-statement's text to `/api/bank/statement` (header `x-ingest-token` = env `BANK_INGEST_TOKEN`). The parser keeps every credit and payment.
    - UTR/RRN comes from the narration: the e-statement's "Reference No" column is empty, and the YES… ids exist only in netbanking downloads. Tanay OK'd UTRs as voucher numbers.
    - Each day is checked: opening + deposits − withdrawals = closing. Gaps between statements are flagged on the page.
  - **Ledger per line:** Dinesh's own pick, then a remembered rule, then (for money in) the Bank Recd sheet's name for that date and amount, which is Dinesh's Tally ledger name.
  - **Export.** Tally's Accounting Voucher format, two rows per voucher (party then `Yes Bank Acc No: 000563700001108`), Bank Receipt / Bank Payment / Contra / Journal. Lines are marked exported; "Download again" is for re-imports.
  - **Ledger list.** Dinesh's Tally ledger list is pasted on `/bank`. Names not on it are flagged.
  - **Next:** TDS split inside receipts (decision pending with the CA), bill-wise "Agst Ref", and a monthly Sales-voucher export.
  - **Wired up (11 Dec, later).** n8n now posts each statement's text to Accounts OS as a parallel branch. `BANK_INGEST_TOKEN` was rotated (the value is in Vercel and in the n8n node header; keep them equal if either is changed). Redeployed so the new value is live.
  - **Backfill.** 30 Nov – 10 Dec statements were taken from n8n executions 13477–14686 and posted to the endpoint. 11 statements, every one balances (opening + deposits − withdrawals = closing, and each opening = previous closing).
  - **Parser fix.** ACH and tax (CBDT) debits print their reference in the Cheque/Reference column on the amounts line. That code is now the voucher reference, not part of the narration. Test added to `scripts/test-statement.ts`.
- **11 Dec 2026: The Stubborn Baker (migration 0006).** Tanay's sister's business, same office; Dinesh keeps its books in a separate Tally company. Only Bank → Tally for now; no credits sheet, no billing.
  - `acc_entities` row `TSB`, with `modules = {bank}`. GSTIN is nullable now, and TSB's isn't on file. New per-business columns: `tally_receipt_type` / `tally_payment_type` (TSB: "Receipt" / "Payment"; FTG keeps "Bank Receipt" / "Bank Payment"). TSB's bank ledger is "YES Bank".
  - Two starting rules come from Dinesh's TSB sample (`Tally_TSB_Voucher_format.xlsx`): Google Pay collections (GOOGLEINDIADIGITALSERVICES) → "URP Customers - Direct Sales"; "Tanvi Kotak CC6031" → "KOTAK CREDIT CARD -Xxxx5418/6031".
  - Bank code is per business now: `loadLines(code, …)`, `exportTally(code, …)`, `/api/tally/export?e=TSB`, and `importLedgersAction(…, code)`. `setLedger` takes the business from the line itself. The page is the shared `src/app/bank/view.tsx`, used by `/bank` (FTG) and `/tsb/bank`.
  - **Statement routing.** `/api/bank/statement` accepts an optional `entity` (e.g. "TSB"). Without it, the business is found from the "Account No:" on the statement. When `entity` is given, the account number on the statement must match that business. A business's first statement fills in its `bank_account`.
  - Dinesh's TSB sample has amounts as text ("17,302.00"). We write numbers, as in FTG's sample. Tally reads both; switch only if his import complains.
  - **To go live:** Tanay to say which mailbox gets TSB's YES Bank e-statements, and the PDF password if it differs. Then add an n8n route (or extend the Apps Script) that POSTs the text with `entity: "TSB"`. Dinesh to paste TSB's ledger list on `/tsb/bank`.
- **12 Dec 2026: Tally ledger lists loaded.** Dinesh emailed both lists ("List of Ledgers for FTG and TSB": `FTG Master.xlsx`, 1,978 ledgers; `TSB Master.xlsx`, 422), sent from ftgaccounts@intermode.in to tanay@findthegap.in. They were loaded through `POST /api/bank/statement?action=ledgers` (same `x-ingest-token`), which replaces a business's whole list in `acc_tally_ledgers`. This is an action on the existing route, not a new function, per the deploy rules. To refresh: send the new export the same way, or paste it on the business's Bank → Tally page.
  - Two FTG names had line breaks inside a cell. They were collapsed to spaces: "BREADNBUTTER HOSPITALITY PVT LTD" and "Nitikshaa Label Tech - (from 2023-2024)". Some names have double spaces (e.g. "Prashant  Bokaria Yes Bank"). Those are kept exactly as they are, because Tally matches names exactly.
  - 35 FTG members now have `tally_ledger` set from the list: 33 exact matches (ignoring case and punctuation), plus Illum → "ILLUM STRATEGIC PARTNERS LLP" and Thagai → "THAGAI (Deepesh)", the only Thagai ledger. Ask Dinesh to confirm Thagai.
  - `resolve()` now converts a bank-sheet or member name to Tally's exact spelling when they differ only in case, spaces or punctuation (e.g. "Ava Ananta Capital,"). It does this only when exactly one ledger matches. `memberLedger` matches the member's own name as well as its bank names.
- **12 Dec 2026: build gate.** `scripts/` was added to the gate's ignored folders (`vercel.json` ignoreCommand is now `bash scripts/vercel-ignore.sh supabase/migrations scripts`), so changes to test or seed scripts don't trigger a Vercel build. I checked first that nothing in `src/` or `next.config.ts` imports from `scripts/` (only two code comments mention it). From now on, follow the CLAUDE.md deploy rules: batch the work, push once it's finished and tested, and use `[skip deploy]` for notes or test-only pushes.
- **18 Dec 2026: works on phones.** Tanay asked for this so he and Dinesh can use the tool on their phones.
  - **Header.** Below 1100px wide, the desktop menu becomes a Menu button that opens a full-screen list grouped by business (`nav.tsx`, which now also holds the user name and Sign out).
  - **Phones (≤760px):**
    - Every list table has `cards` plus a per-table class (`runs`, `reg`, `dues`, `mem`, `unm`, `bank`, `lines`, `rates`, `minv`). CSS grid areas in `globals.css` turn each row into a card, using the classes on the `td`s. A new table needs the same treatment.
    - Fields use 16px text, so iPhones don't zoom in on tap. Buttons are at least 42px high.
    - Stat tiles show two per row.
    - The month's invoice page has a fixed bottom bar for "Approve N ticked" and "Send N" (`.mbar`). `main:has(.mbar)` leaves room for it.
    - The PDF frame is hidden on phones; a "View invoice PDF" button replaces it.
  - **Home screen.** `app/manifest.ts`, `apple-icon.png` and `public/icon-*.png` let them "Add to Home Screen". These paths are open in the middleware.
  - **Bug fixed.** On the Bank → Tally page, the ledger `<datalist>` was inside the `<table>`, which caused a React hydration error. It is now outside the table.
  - **Tested** with Playwright at 390px (iPhone) and 820px (iPad) against a local stand-in database with generated data (kept outside the repo). No page runs off the side. Desktop at 1280px is unchanged. No console errors.
- **18 Dec 2026: two bank credits were missing from the sheet** (found because Vaibhav Agarwal / Baseraa83 said he had paid FTG/323).
  - **Cause:** a bug in the n8n workflow `LjP2DsxkXJ5XJi5v`, node "Build Sheet Updates", not in Accounts OS. It skips a credit as "Already in sheet" when the sheet has a row with the same amount within ±3 days. It didn't take into account that the matching row had been written for a *different* credit. Missed:
    - Baseraa83 ₹8,260 on 16 Dec, matched against I SOL's ₹8,260 on 15 Dec;
    - Google Pay ₹1,400 on 3 Dec, matched against Brewbean's ₹1,400 on 2 Dec.
    - In the whole log, these were the only two "Already in sheet" skips.
  - **Fix (published, version `c473c325`):**
    - Before the duplicate check, every logged key from earlier runs (`YYYY-MM-DD|amount|balance`) claims its own sheet row, so only rows nobody accounts for (typed by hand) can absorb a new credit.
    - The summary email now lists every credit skipped this way.
    - Tested by running the node locally on the real inputs of runs 15218 (17 Dec), 13882 (4 Dec) and 15299 (18 Dec). The old code reproduces the misses; the new code writes them; the 18 Dec run is unchanged. The saved code was compared byte for byte with the tested file.
  - **Repair:**
    - Added the two rows to "Bank Recd - 26-27" in the automation's format, highlighted yellow with a note: row 46 "Vaibhav Agarwal" ₹8,260 (16-12) and row 47 "Brewbean Hospiitality" ₹1,400 (03-12, matched by amount; Dinesh to confirm).
    - Added a NOTE row in "Automation - Log". The original log rows stay, and they now claim these two sheet rows.
    - The next bank-sheet sync marks FTG/323 paid.
- **19 Dec 2026: the tools learn from Dinesh's corrections.** Tanay asked for this after Dinesh renamed two "CHECK: UPI/…harishpandi824@okicici" rows to DOT 6 DESIGN STUDIO.
  - **Payer names (migration 0007, `acc_payer_names`).**
    - `src/lib/payers.ts` `learnable()` pairs the sheet rows Dinesh has named (Coworking or PFC; not "CHECK:" or "(fill in payer)") with bank credits in `acc_bank_txns`. A date+amount group is used only when both sides have the same count and it is one payer key and one name, so nothing is guessed.
    - `payerKey()` in `statement.ts` takes the UPI ID, or the IMPS or NEFT sender; it returns none for cash, cheque and Google Pay.
    - `learnPayers()` (`src/lib/learn.ts`) stores the result, updates names when Dinesh renames, and never brings back a name he set to Forget.
    - Served at `POST /api/bank/statement?action=payers` (same `x-ingest-token`).
  - **n8n (published version `6492b1c9`).**
    - A new HTTP node, "Learned Payers", runs between Read Sheet Data and Build Sheet Updates. It continues on error, so a failure only means no learned names that day.
    - Build Sheet Updates adds the learned names after the Name Map tab, which always wins. Rows named this way get "Name learned from an earlier correction" in Remarks. The email lists newly learned payers that aren't already covered by the Name Map.
    - Tested locally on run 15380 (19 Dec): the two ₹1,770 UPI credits come out as DOT 6 DESIGN STUDIO instead of CHECK. The saved code was compared byte for byte with the tested file.
  - **Dues.**
    - Matching a receipt by hand (`assignReceiptAction`) adds the sheet's name to the member's `bank_names`, so it auto-matches next time.
    - A "Payer names learned from the sheet" list with Forget / Use again sits at the bottom of Dues.
  - **First run.** 33 names were learned from Nov–Dec, all checked; most duplicate Name Map rows. DOT 6 was also added to the Name Map by hand (row 71).

- **21 Dec 2026 — numbering out of step; copy lists fixed (data only, no code).**
  - Dinesh is still invoicing by hand. He sent FTG/341 (SingX, internet ₹3,540, 18 Dec) and FTG/343 (Veer Maritime ₹42,480, 21 Dec) from ftgaccounts@ while the tool's counter was still at 340. Both imported into the register from his sent mail (`invoice.import`), the duplicate Veer draft removed (`invoice.skip`), and `acc_number_series` moved to 344 (`numbering.adjust`).
  - **FTG/340 and FTG/342 are not in ftgaccounts@ sent mail.** Ask Dinesh what they were.
  - Copy lists now match what Dinesh sends: Veer (+Deepak, Kalpesh, Prashant Jerome; `accounts@veermaritime.com` kept on Tanay's instruction even though Dinesh left it out), Adonmo (+4), AE Talentbridge (+hr@), Zedcon (+abul.hassan@).
  - Next: a daily check of ftgaccounts@ sent mail for `FTG/nnn/26-27` attachments that aren't in the register; it should import them, move the counter, and warn before anyone approves.
- **21 Dec 2026: Tally helper, stage 1 (read only).**
  - **Dinesh's setup:** TallyPrime Edit Log 7.0, Gold. Both companies are open at once and the data is on the server, but Tally runs on Dinesh's PC. Raja confirmed port 9000. The PC is on 10–6, Mon–Sat. **Backups not confirmed yet; confirm before stage 2.**
  - **Migration `0008_tally_helper.sql` (applied):**
    - `acc_tally_agents`: one active key, sha256-hashed, shown once.
    - `acc_tally_jobs`: queue. The check constraint allows **only Export requests**.
    - `acc_entities.tally_company`; `acc_tally_ledgers.closing / synced_at / source`.
  - **Code:**
    - `src/lib/tallyxml.ts` (pure): requests, parsers, company matching.
    - `src/lib/tallyagent.ts`: poll/result, scheduling (companies every 6 h, ledgers every 3 h), stale-job retry, shrink guard, status, `duesVsTally`.
    - The helper's endpoints are a POST handler in the existing `src/app/api/tally/export/route.ts`. No new function. Middleware lets POST through; the key is checked in the route.
    - Server actions `tallyKeyAction` (admin only), `tallyRevokeAction`, `tallyRefreshAction`, `tallyCompanyAction`.
    - UI: `src/app/settings/tally.tsx`, `TallyCompare` in `dues/page.tsx`, header dot (`layout.tsx` → `nav.tsx`).
  - **Helper:** `public/tally-helper/helper.ps1` + `install.ps1` (downloads sit behind sign-in).
    - ASCII only, PowerShell 5.1 compatible, TLS 1.2, WebClient with UTF-8.
    - Refuses non-Export requests; one copy only (mutex); log at `%LOCALAPPDATA%\AccountsOS\TallyHelper\helper.log`; `-Test` for a checked single pass.
  - **Tests:**
    - `scripts/test-tally.ts`.
    - End to end with a fake Tally (`/home/claude/work/mock/tally.mjs`), a writable PostgREST mock (`server2.mjs`) and the real helper under pwsh 7: all paths pass.
    - **Not yet run on Windows or against a real Tally.** If the first real read fails, check `acc_tally_jobs.result.sample`.
  - **Next:**
    - Raja installs it.
    - Then link any members whose `tally_ledger` isn't set (shown under "Not compared" on Dues).
    - Stage 2 is posting bank vouchers, after the backup check.
  - Install changed to one line, as on the Tuk Tuk purchase tool: `iex (irm https://accounts-os-kappa.vercel.app/tally-helper/install.ps1)`. `/tally-helper/` is public and served as text/plain (next.config headers). The installer downloads helper.ps1 itself when it isn't next to it.
  - **First real run (21 Dec, Dinesh's PC "AZLINA").**
    - Companies were read in 0.4 s and FTG linked itself. TSB wasn't open in Tally at the time.
    - Reading all 1,978 FTG ledgers *with balances* timed out at 100 s (the WebClient limit in helper 1.0.0).
  - **Fix (migration 0009, helper 1.1.0):**
    - Split into `ledgers` (names and groups only, every 6 h) and `balances` (Sundry Debtors with closing balances via `CHILDOF $$GroupSundryDebtors`, every 2 h, stored with `closing_at`). Dues compares on `closing_at`.
    - A failed read waits an hour before being retried automatically. Refresh always queues.
    - Helper 1.1.0 uses HttpWebRequest with an 8-minute Tally timeout.
    - It **updates itself**: poll answers `{update:{version}}`; the helper downloads `/tally-helper/helper.ps1`, checks that it parses and has the version, swaps it in (keeping helper.old.ps1) and restarts hidden.
    - On its first poll after starting, a helper sends `started`, and its unfinished jobs are re-queued at once.
    - `result` also updates `last_seen`; Settings shows "reading from Tally…" while a job runs.
    - Tested with pwsh 7: a 1.0.9 copy updated itself to 1.1.0; a 105 s read finished; abandoned jobs were re-queued on start.
  - **Helper 1.0.0 (installed today) can't update itself.** Run the install line once more on Dinesh's PC to get 1.1.0. After that, updates are automatic.
  - 21 Dec, 14:15: Tally stopped answering after an old-style full read (all ledgers with balances) was sent at 08:39 UTC. Tally serves one request at a time, so it froze while working through it, and Dinesh's screen probably froze too. Fixes: the server hands out one job per poll; a "company not open" answer (CMPINFO COMPANY 0) gets a clear message. Heavy all-ledger balance reads are never queued now.
  - 21 Dec, 15:00: helper 1.1.0 reinstalled.
    - Reads now take: companies 0.01 s, FTG names (1,984) 0.08 s, FTG debtor balances (778 ledgers under Sundry Debtors, members in "Coworkers-Debtors") 2.1 s. The earlier freeze came from the all-ledger balance read.
    - **TSB not visible.** Tally's company list shows only FIND THE GAP, so TSB is probably open in a second Tally window. Only one window can answer on port 9000. Ask Dinesh to open TSB in the same window (Alt+F3, Select Company).
    - **Dues vs Tally.** Most FTG members show Tally in *credit*: Dinesh books receipts daily but December sales invoices later. The comparison now labels this ("paid; invoice not yet in Tally") and shows Cr amounts. Stage 3 (posting sales invoices from Accounts OS) removes the gap.
  - **Helper 1.2.0 (21 Dec): one window or two.**
    - The helper checks ports 9000 and 9001 (config `tallyPorts`) every 10 min and routes each read by `SVCURRENTCOMPANY` to the window that has that company open.
    - It looks again and retries once when a window closes or a company has moved (connection refused / "Could not find Company" / CMPINFO COMPANY 0).
    - It answers the AOSCompanies job itself from all windows. It reports `instances` on poll, so the server stops queueing companies jobs and links businesses from the report.
    - Between checks it doesn't touch Tally unless there's a job (it used to ping every minute).
    - Tested: 1.1.0 updated itself to 1.2.0; one window, two windows, switching both ways, and a company open nowhere.
    - Second window = second TallyPrime copy on port 9001 (Raja, once).
- **21 Dec 2026: phase 1, #1 invoices vs Tally and #5 member ledgers (migration 0010, helper 1.2.1).**
  - **Sales read.** `sales` job: vouchers under Sales from 1 April to today (`$$IsSales` filter, GUID, number, party, ledger lines), every 3 h, for businesses with the `billing` module. Stored in `acc_tally_vouchers`; vouchers deleted in Tally drop out.
  - **Numbering.** `keepNumbersAhead` moves `acc_number_series` past the highest `PREFIX/n/fy` in Tally, cancelled ones included. It only ever moves forward and only for series Accounts OS keeps (audit `numbering.adjust`). Tally numbers in another format (e.g. plain "45") are never used for this.
  - **Invoices page, "Accounts OS against Tally".**
    - Lists: in Tally but not here; different in Tally (amount, party, entered twice); numbers used nowhere (gaps, counting cancelled numbers on both sides); not in Tally yet; count of vouchers without our number.
    - The register only starts at the import (FTG/306), so older Tally invoices aren't expected in it.
  - **Members.**
    - "Party ledger in Tally" field with the live debtor list and a suggestion (`src/lib/ledgermatch.ts`; 35/35 right on the real FTG list).
    - Ledgers link automatically when the name matches exactly (spacing aside) after each balance read.
    - "no Tally ledger" pill on the Members page.
  - **Fix: CMPINFO.** `<CMPINFO><COMPANY>0` appears in *every* Tally answer, not just "company not open". Removed that check (server and helper 1.2.1).
  - **First real sales read:** 459 vouchers in 0.4 s.
    - FTG coworking invoices are entered in Tally up to FTG/305 (21 Nov), so December's aren't in Tally yet.
    - FTG/305 (Dot 6, ₹3,540) is in Tally but not in the register.
    - Gaps: 340 and 342.
    - A second sales series numbered 1–149 (café/PFC clients) is correctly left out of the comparison and the numbering.
  - The idle helper now checks in every 180 s (was 60), about two-thirds fewer Vercel calls; "online" means seen in the last 7 min.
- **21 Dec 2026: 1,000-row limit fix.** Supabase returns at most 1,000 rows per request, so the Bank → Tally ledger picker showed only 1,000 of FTG's 1,984 Tally ledgers (Dinesh noticed some missing, e.g. "Pramod - Salary Advance").
  - New `allRows()` in `src/lib/db.ts` pages through 1,000 rows at a time, with a stable order.
  - Used now for: the ledger list (Bank → Tally and the member pages), debtor balances, Tally sales vouchers, the invoice register (Tally comparison, Dues, CSV export), bank-sheet payments and open invoices in the sync, and bank credits in payer learning.
  - Tested with 1,506 ledgers in the mock (which now caps at 1,000 like Supabase): all 1,506 reach the picker.
  - Any new query that can pass 1,000 rows must use `allRows`.
- **21 Dec 2026: optimisation pass (migration 0011, no helper change).**
  - **Bank sheet read.**
    - Dinesh's "Bank Recd" tab has one ~12-column block per month, newest on the left. The old `A1:AZ250` read covered only about 4 months; August was already cut off.
    - Now `A1:ZZ5000`, in one shared `readBankSheetRows()`. The sync reads fresh; Bank → Tally may reuse a read up to 5 min old.
    - The n8n path is unaffected: the Apps Script sends the whole tab.
  - **Receipts sync.**
    - Home and Dues render from the database at once and run the sync with `after()` (`syncState()` + `syncIfStale()`). `SyncStatus` refreshes once 4 s later.
    - `acc_entities.last_bank_sync_try/_error` keep the last try. A failed try waits 5 min; two tabs don't sync within 30 s; "Sync now" and the cron always run.
    - Writes per sync on Dinesh's real sheet: about 68 → 1. "Seen" is stamped in one batch; a row is re-written only when its match or name changed.
  - **Google access token** kept per instance until 5 min before expiry (`google.ts`). It's dropped on a 401 and on reconnect.
  - **Pages.** Home, Dues and Settings run their queries in parallel.
  - **Bank → Tally export** marks lines exported with one write per ledger, not per line.
  - **Vercel.**
    - `/api/version` is static (`force-static`, built once) and skips middleware.
    - `LiveUpdate` refreshes every 10 min (it was 5).
    - Unused `@supabase/ssr` and `@fontsource/open-sans` removed.
  - **Tally check-ins.** Work is planned every 10 min, or on start or when the open companies change (`acc_tally_agents.planned_at`). An idle check-in makes 4 DB calls instead of 22.
  - **Tally sales reads.** The full year is read once per 20 h (`result.full`); other reads cover the last 60 days.
  - **Indexes.** 6 foreign-key indexes added, as Supabase's advisor suggested.
  - **Not done, by choice:** scoping the PDF fonts to the PDF routes (risk to sending), and skipping lint in builds.
- **21 Dec 2026: TSB setup, part 1 (migration 0012).**
  - New Tally read `bank`: Receipt, Payment, Contra and Journal vouchers that touch the business's `tally_bank_ledger`, with narration and the other ledgers. Stored in `acc_tally_bank_entries` as amount_in/out.
  - Scheduled every 6 h (last 60 days) for businesses with the `bank` module.
  - Uses: learning Dinesh's ledgers from history, and telling which statement lines are already in Tally.
- **21 Dec 2026: TSB setup, part 2.**
  - n8n `LjP2DsxkXJ5XJi5v` (published): if the FTG password fails, "Retry With TSB Password" → "Extract Statement Text (TSB)". New "FTG Account?" If node: only account …1108 (or a statement with no account number) goes to the sheet path; anything else goes to "Other Account Result" (no sheet writes, email subject "…sent to Accounts OS only"). "Send to Accounts OS" runs for both; Accounts OS picks the business by account number. Tested with a TSB and an FTG test PDF (executions 15644, 15645).
  - `acc_entities.bank_account` for TSB = 000563700001813.
  - First Tally `bank` reads never finished: the helper's result POST failed (likely Vercel's ~4.5 MB request cap, since the read covered every receipt/payment/journal) and jobs stayed "running". Fixed (5d9931c):
    - `bankVouchersRequest(company, bankLedger, from, to)` filters in TDL to vouchers with a line on the bank ledger (`$$FilterCount:AllLedgerEntries:AOSBankLine > 0`). Works: 1,483 TSB vouchers in 1.1 s.
    - **Tally ignores the date range for this collection** and returns the whole current FY (1 Apr – latest). Harmless at this size; Jan–Mar (last FY) can't be read this way.
    - Helper 1.3.0: answers over 200 KB are gzipped + base64 (`responseGz`, server gunzips); if sending the result fails, it reports the job failed with the reason instead of leaving it running. Self-updated on Dinesh's PC within minutes.
  - Matched the 551-page netbanking history (1 Jan – 21 Dec, 2,113 lines) against Tally: every one of the 1,483 Tally vouchers (1 Apr – 10 Dec) matched a statement line (same amount and direction, within 5 days). Tally entries stop at 10 Dec.
  - Learned 86 rules (`created_by` "Learned from Tally (Apr–Dec 2026)"): a key (payer UPI ID, IMPS/NEFT name, narration phrase) is kept only if ≥95% of matching history lines went to one ledger, with at least 2 uses. Over the history they give the right ledger for 1,210 of 1,470 lines, the wrong one for 9, none for 251 (mostly salaries, where Dinesh splits one person across Salary Payable / Advance / Bonus, and cheque-to-self cash). Generic phrases ("RETURN", "INTERNAL TRANSFER", "BONUS 2026"…) were dropped. On the 22 lines after 10 Dec, 17 get a ledger automatically.
  - Backfilled 1–20 Dec into `acc_bank_txns` (statement "YES Bank netbanking history … (backfill)", balances add up: 2,88,056.60 → 3,02,619.51). 52 lines marked `exported_by = 'already in Tally'` with Tally's ledger; 21 (11–20 Dec) left for Dinesh. Earlier months not loaded (only to keep the SQL small); `/home/claude/work/tsb/s/backfill.ts` with FROM=… regenerates.
  - (Confirmed 22 Dec.) First auto-forwarded TSB e-statement going through the Apps Script. Gmail auto-forwarding keeps the From (account.statement@yes.bank.in), so the script's query should catch it; check its label "FTG/Statement processed" and `acc_bank_statements` for TSB.
- **21 Dec 2026: TSB rules, part 2 (0bc56eb).**
  - Rules can now be "A + B" (every part must appear; longest rule wins), and a rule's voucher type is used (before, `voucher_type` on a rule was stored but ignored).
  - Added 34 TSB rules: "<bank name> + SALARY" → that person's Salary Payable ledger and "<bank name> + SALARY + ADV" → their Salary Advance ledger (catches "Salary Adv", "Adv Salary", "Salary Advance"); "CHQ PAID + SELF" / "SELF-ANNANAGAR" → Cash as Contra; "1813@YESB" (UPI paid to the account number, not Tanvi's UPI ID) → URP Customers - Direct Sales; "ACH DR + 0000170834282" → HDFC Loan.
  - Over 1 Apr – 10 Dec (1,483 lines): 1,334 get a ledger (90%), 25 differ from Tally (half are Dinesh's own one-offs), 149 left for Dinesh (one-off suppliers, the two TDS ledgers, early-year "Pradeep", Diwali bonus, loans).
  - In Tally on 31 Oct, Parimala's and Komathi's salary advances look swapped (Parimala → "Salary Advance - Gomathi", Komathi → "Salary Advance - Parimala S"). Rules use the right way round; ask Dinesh. **Wrong: see 22 Dec, Tally was right.**
  - AirMenus never appears by name on TSB's statement. Payouts probably arrive inside the Razorpay settlements (all booked to "RAZORPAY SOFTWARE PRIVATE LIMITED"). Asked Tanay.
- **21 Dec 2026: learning from Tally (src/lib/banklearn.ts).** Runs after every Tally `bank` read (every 6 h, per business with a bank ledger set):
  1. Matches bank lines to Dinesh's Tally vouchers (same direction and amount, ±5 days, nearest first, one-to-one). Unexported lines that match get `exported_by = 'already in Tally'`, so lines he entered straight in Tally stop showing as pending and can't be imported twice.
  2. Learns rules from the last 180 days. Candidate texts are the payer's UPI ID or bank name, wordy parts of the narration, and "name + SALARY/SALARY + ADV/BONUS/RENT/ADVANCE". A rule is kept only with ≥2 lines and ≥95% to one ledger, still right after the longer rules have had their turn, and not already done by a saved rule. Saved as `created_by = 'Learned from Tally (auto)'`.
  3. Updates a learned rule when the evidence moves to another ledger. Never touches rules saved by hand.
  - Failures don't fail the Tally read: they land in the job's `result.learned`. Changes are written to `acc_audit_log` (`rules.learn`).
  - Bank page now has a **Rules** card listing every rule (search, who made it) with **Turn off**. Turning off keeps the row with `ledger = ''` and `created_by = 'Turned off by …'`, so it's ignored when filling lines and never relearned. Ticking "remember" for the same words turns it on again.
  - Offline check (trained Apr–Sep, tested on unseen Oct–Dec lines): 239 right, 12 wrong, 109 left, learning in ~0.1 s. Against today's rules, a 180-day run would add about 4 (e.g. "CHAITHRAA JS", "PRADEEP + BONUS").
  - Live test 21 Dec 22:05: TSB bank read → learned {matched 52, marked 0, added 0, updated 0}, i.e. the 1–10 Dec lines were already marked and the saved rules already cover them. Nothing to do until new lines and new Tally entries arrive.
- **22 Dec 2026: first auto-forwarded TSB statement confirmed end to end.** Arrived 09:49 IST, picked up by the 09:58 Apps Script run (n8n execution 15665, "Other Account Result", no sheet requests). 4 lines saved; all amounts, references and running balances match the PDF text, and the opening balance follows on from the 20 Dec backfill (3,02,619.51 → 3,45,159.85).
  - The PDF wraps narrations, so a space can be lost at a line break ("RAZORPAYPAYMENTS PVT LTD"). Rules ignore spaces, so matching is unaffected.
  - Pending TSB lines 11–21 Dec: 19 of 25 get a ledger. G RAJARAMAN is left blank: 7 of 8 payments went to "Rajaraman", 1 (23 Jul) to "Bakery Expenses", so it misses the 95% bar in banklearn.ts. Possible improvement: let a run of recent same-ledger entries outweigh one old exception.
  - The bot email for TSB still carries an "Open the sheet" link to the FTG sheet (cosmetic, from the Apps Script).
- **22 Dec 2026: learning follows recent entries (banklearn.ts `streakLedger`).** A payee rule that misses the 95% bar is still learned when the latest 5 lines all went to one ledger AND the rest look like a rare exception (≥80% agree) or a clean switch (never went back). Not used when ledgers alternate, or when the narration explains the difference (Salary vs Adv/Bonus…). Payee keys only, never loose narration words.
  - Weekly walk-forward replay on TSB (Jun–Dec, 1,040 lines, learned rules only): 737 right / 22 wrong / 281 blank → 738 / 22 / 280. A looser first version added 3 wrong with 3 right and was dropped. `scripts/test-learn.ts` covers the cases.
  - **Learning now reads Tally's narrations, not only the bank lines held here** (`learningPairs`). Bank lines start 30 Nov (FTG) / 1 Dec (TSB), so it was really learning from 3 weeks; 97% of TSB vouchers carry the bank's text, so rules now rest on the full 180 days.
  - **Bad rule found and fixed:** on 21 Dec 19:25 UTC the learner added FTG "GOOGLEINDIADIGITALSERVICES…" → Brewbean from a few December lines; over 180 days only 9 of 31 were Brewbean. `unsupported()` now removes rules created_by exactly "Learned from Tally (auto)" that the evidence contradicts. Hand-made and batch-imported rules are never removed.
  - `BANK_ONLY`: texts that name only the payer's bank or our branch ("NEFT CR-FDRL", "FUNDS TRF-NUNGAMBAKKAM-") are never learned.
- **22 Dec 2026: matching bank lines to Tally vouchers now goes by the bank reference (banklearn.ts `matchLines`).** It used to pair by amount + nearest date, so same-amount payments could be crossed.
  - This produced a false "Parimala/Komathi advances are swapped in Tally" report (31 Oct, ₹20,000 each). **Tally was right**; ignore the earlier note in this file asking Dinesh about it.
  - It also wrongly marked FTG 4 Dec ₹5,000 Mangai R "already in Tally" (paired with Ajhodi Yadav's 5 Dec ₹5,000), hiding a payment that is not in Tally. Unmarked by hand, along with the crossed ledger names on FTG's two 1 Dec ₹16,520 receipts (THAGAI / A KANNAN).
  - Now: reference or identical text first; amount/date only when one side has no reference. TSB full year: 1,481 of 1,483 vouchers pair (the other 2 are one receipt he split in two).
- **22 Dec 2026: failed FTG import of 15 Dec.** Dinesh confirmed the 6–14 Dec file (23 vouchers) didn't go into Tally. Three ledger names came from the bank sheet and don't exist in Tally. The 23 lines are pending again (old values in `acc_audit_log`, `tally.unexport`); ledgers set by hand on 3: NAVU BISTRO LLP, Amethyst Cafe Pvt Ltd - Chennai (₹6,250), - Pondicherry (₹32,100). To check: all 23 in Tally after his new import.
  - `exportTally` now refuses a file with any ledger not in Tally's list; the Bank page names them. Refresh in Settings → Tally also re-reads bank vouchers.
  - `notInTally()` + red box on the Bank page (`bank/missing.tsx`): lines a person downloaded that a Tally read ≥12 h later still doesn't have. "Put back to pending" resets only those (re-checked on the server).
  - Using Dinesh's splits from the Bank Recd sheet: built the same day, see below.
- **22 Dec 2026: exact ledger names.** `objects()` squashed double spaces, so 29 FTG ledgers (e.g. "Dinesh -  Salary", "Pramod -  Salary", "TDS  on Professional", "Winsum Projects  & Services") were stored with one space, unlike Tally. Now kept exactly, and `resolve()` snaps every suggested ledger (chosen, rule, sheet) to Tally's spelling when exactly one matches.
  - Learning knows "Salary For <month>" as its own kind, so "SAGAR SUMAN + SALARY FOR" → Sagar - Salary beats the hand rule "SAGAR SUMAN" → Salary Advance. FTG replay: 316 right/61 wrong → 335/48.
  - Still missing from the register: FTG/305 (Dot 6, ₹3,540, in Tally), FTG/340 (Sofia Ashraf), FTG/342 (Dot 6).
- **22 Dec 2026: the Bank Recd sheet feeds Bank → Tally (src/lib/sheetmatch.ts, migration 0013).**
  - Splits: neighbouring rows on one date that add up exactly to one bank line, in exactly one way, are offered as a split (₹4,205 = Ms. Dorathy 3,025 + Co-workings (URP) 1,180). Not used until Dinesh clicks Confirm split (`acc_bank_txns.split`). Exported as one voucher: a row per payer, then the bank row. **First split import into Tally still to be checked.**
  - Sheet names → Tally ledgers: rules with direction 'sheet' (13 loaded from Apr–Dec evidence; asked once for new names, e.g. "Co-workings (URP)", which was PFC URP Customer in Tally on 11 Nov). Shown in the Rules card.
  - Google Pay, cash and cheque lines: the sheet decides, "remember" is off by default, and nothing is learned from them. Rule and sheet disagree → both offered. Security-deposit rows, unknown names, and same-amount payments that can't be told apart → left to him.
  - Sheet re-read if older than 1 min on the page, and fresh at download. Edits after download show a note on the line; nothing is changed.
  - Replay on 458 FTG receipts (Apr – 5 Dec): 368 right, 8 different from Tally, 82 left to him.
- **Dinesh's answers (22 Dec email):** FTG/340 = Sofia Ashraf, FTG/342 = Dot 6; the ₹1,400 = Brewbean; TDS is one journal a month (Dr TDS Receivable, Cr party), so member balances in Tally look higher until it is passed; Outsource Pro one line.
- FTG/305, 340, 342 still not in the register: the PDFs aren't in his mail or the shared Drive. Need them from Dinesh (Sofia paid ₹9,440 on 15 Dec; Dot 6 paid ₹1,770 × 3 on 18–19 Dec).
- **22 Dec 2026: never download what Tally already has.** `exportTally` drops lines with a voucher in Tally (matched at download against the last bank read), also for "Download again", which used to include them. Lines found in Tally are labelled "already in Tally" instead of "exported". The Bank page shows counts and when Tally was last checked, and asks for a fresh read when the last is over 15 min old (`freshBankRead`, after the response; arrives within ~4 min while Dinesh's PC is on).
- **22 Dec 2026: updates and builds.** Dinesh never needs a hard refresh: `live-update.tsx` checks the static `/api/version` every 10 min and on returning to the tab, and reloads when he isn't typing. New rule in CLAUDE.md: at most one build a day, in the evening. The split form now counts as unsaved (live 22 Dec), so that reload can't clear ledgers he has picked but not confirmed.
- **22 Dec 2026: FTG/305, 340, 342 added from Dinesh's PDFs.** The register now runs 304–343 without gaps. New members, both `paused` (no monthly draft): Dot 6 Design Studio (meeting room, per booking) and Sofia Ashraf (dedicated desk, 15 Dec – 15 Jan). All three are paid: 305 by a UPI receipt on 21 Nov (entered as a manual payment, because the sheet sync starts in December and would otherwise put December's money on it), 340 on 15 Dec, 342 by two × ₹1,770 on 18 Dec. FTG/340 and 342 aren't in Tally yet.
- **23 Dec 2026**
  - **Split screen fault fixed.** After Dinesh confirmed a split the row stayed in edit mode and fell into the one-ledger box; saving there wiped the split ("Ms. DORATHY +", FTG 19 Dec ₹4,205). The row now closes, Change reopens the split, and the server refuses "A + B" as a ledger. The line was reset, so the split is offered again.
  - **Scorecard** (`src/lib/score.ts`, card on the Bank page, migration 0014). `keepSuggestions()` stores the tool's own suggestion once, before a choice, download or Tally match; `learnFromTally` stores what Tally ended up with (`final_ledger`, `final_vtype`) and follows later corrections. Blank when the tool had no single answer. Entries typed straight into Tally are counted apart, as the fairer test. Counting started 23 Dec 13:00.
  - Replay of July–December with the strongest learned rules (5+ uses, all one ledger): 12 of 516 wrong, 11 of them a known person paid for a new reason.
  - **FTG/326 (SingX)** corrected in the register, 82,600 → 87,397: Dinesh had sent a second revision on 8 Dec with an 11th seat from 14 Dec. Payment now shows TDS 7,407. Rate from 1 Jan set to 11 seats.
  - **Fewer blanks, exceptions first** (Tanay approved items 1–3; live 23 Dec 13:00). Still download and import; nothing writes to Tally.
    - `src/lib/hints.ts`: a second opinion for waiting lines, stored in `acc_bank_txns.hint` (migration 0015) by `refreshHints()` when a statement arrives and after each Tally read, so page views cost nothing extra.
    - Kind `invoice` (amount fits an open invoice in full or less TDS, and the payer's name is in the narration) fills the line in. All other kinds are only offered: he presses "Use this" (`acceptOffers`), or accepts a "usual" group together. Offers are never downloaded unaccepted.
    - A rule no longer decides when the narration says bonus/advance/loan/refund/deposit and neither the rule nor the ledger does (`oddNote`), or when an open invoice points elsewhere.
    - Bank page: "To check" open, "Ready" and "Done" folded. Ready opens once nothing is left to check.
    - Replay Jul–Dec, 1,377 lines (`scripts/replay-hints.ts`): rules 758 right / 9 wrong (18 wrong before), invoices 58/0 on blank lines, offers about 93% right, 138 fully blank (593 before). The same months were used to tune it, so trust the scorecard over these figures. The replay ignores hand-saved rules and the bank sheet, which already fill many of these (TSB's Google Pay has a saved rule).
  - **Member documents** (`src/lib/kyc.ts` lists and emails, `src/lib/drive.ts`, `src/app/kyc-actions.ts`, `members/[id]/documents.tsx`, migration 0016, `scripts/test-kyc.ts`).
    - Checklist by firm type (from the name or the GSTIN's 6th character until he sets it). "Not applicable" and "All received" are ticks in `acc_members.docs_flags`. Rows in `acc_member_docs` only label files; Drive holds them.
    - Upload goes from the browser to Drive on a one-file address; `finishUpload` counts it only after finding it in the folder. Up to 25 MB.
    - Folder: the linked one, else the same name under `docs_root_url`, else a new one. A similar name is asked about. A linked folder outside the root is refused.
    - Google only offers the whole Drive (`drive` scope). The limits are in `drive.ts`: it must never gain code that deletes, moves, renames or shares.
    - Request and reminder emails are drafted; Dinesh reads, edits and presses Send. They go as new mails, not replies, because the tool can't read the mailbox.
    - `acc_mail_connections.scopes` is null for connections made before this build, so Drive shows as not allowed until he reconnects. Sending and the sheet keep working meanwhile.
  - **Live 13:00 IST** at Tanay's request (4300d5d, READY); the 18:12 build was cancelled. After it, a live Tally read worked for both companies and gave suggestions for 41 of 50 waiting lines. Pages not yet seen signed in on the live site, and Drive upload not yet tried on the real Drive.
  - **Dinesh's reply, 12:43 IST:** FTG/327 is ₹19,185, so the register was corrected. SingX's 11th seat is at ₹7,000; January is set to 11 seats, and he checks the draft on 25 Dec. FTG/342 was 18 Dec, 4 to 6 pm (2 hours), so the third ₹1,770 is still unexplained.
  - **Tally backups (Raja, via Tanay, 23 Dec):** automatic, to the server, morning and evening. Still to confirm before any write to Tally: that a restore works, that both companies are included, where the copies sit (Tally's live data is on the server too, per Dinesh 21 Dec) and how long they are kept.
  - **TSB's ledger list wiped, 16:03 IST.** Dinesh pasted one new ledger ("SBI General Insurance") into "Update list", which replaced the whole list. Tally was untouched; all 424 came back from Tally at 16:09. Fix (live 23 Dec about 16:15, second build of the day, approved by Tanay): a Tally-linked business has no paste box; "Get new ledgers from Tally" asks at once, and opening the Bank page asks if the last ask is over 15 min old (`readLedgersNow`); the server refuses a paste once Tally has sent a list.
  - FTG 15–22 Dec imported (20 of 20 in Tally), including the first split (₹4,205, both names). TSB 11–22 Dec in progress.
- **28 Dec 2026: payments explained in Tanay's mails (`src/lib/mailpay.ts`, migration 0017).** Tanay asked why the ₹25,000 Google Pay credit of 27 Dec was left to Dinesh ("possible: Nova Graphics") when his mail of 26 Dec explained it (Panacea Valley Consulting, conference room advance, 13–19 Feb).
  - **How:** the answer to a posted FTG statement carries `mail: { after, amounts, read }` while a receipt with a hidden payer (Google Pay, cash, cheque) from the last 10 days has no answer. n8n (`LjP2DsxkXJ5XJi5v`, group "Payments in Tanay's mails") then reads only mails sent from tanay@findthegap.in to ftgaccounts (query fixed in n8n; the app can't widen it), takes the payment facts out of text and receipt pictures/PDFs with Gemini (`gemini-flash-lite-latest`), and posts them to `/api/bank/statement?action=mail`. Only facts are stored (`acc_mail_payments`), one row per mail, so none is read twice.
  - **Matching:** same amount, bank line 0–4 days after the payment date; nearest line only; two of the same amount on one day or two payers → choices, not an offer. Deposits go only to deposit ledgers. Shown as "please check" (hint kind `mail`); never filled in. A payer named in the bank sheet still wins. The Google Pay reference differs from the bank's RRN, so it can't be used.
  - A mail sent after the statement is picked up with the next morning's statement.
  - **Bank sheet's "Possible:" guesses** (n8n "Match Row Formatting"): a name is kept only when the amount equals the usual amount, or that less 10/2/1% TDS. Live 28 Dec.
  - App part live 28 Dec 18:25 IST. Dinesh had already booked the ₹25,000 to Panacea himself. Tests: `scripts/test-mailpay.ts`.
- **28 Dec 2026: Post to Tally (stage 2; `src/lib/tallypost.ts`, migration 0018, helper 1.4.0).** Tanay's decision: straight to the live books for FTG and TSB, no test copy, Dinesh checking entry by entry. Tanay relayed Raja's word (23 Dec) that Tally is backed up twice a day; a restore has not been tested, and ports 9000/9001 are not known to be blocked.
  - **Evidence then:** 58 scored entries: 50 filled in right, 4 offered right, 3 blank, 1 wrong (₹4,205 split). All 58 ended up in Tally as he approved them.
  - **Flow:** "Post to Tally" on a Ready line shows the voucher → `checking` (reads Tally ±6 days; already there → marked, nothing sent) → `posting` (one voucher) → `verifying` (reads back and compares date, type, ledgers, amounts, sides). Only the read-back decides. States: posted / already / failed (nothing in Tally, can retry) / unsure ("Check again", reads only).
  - **A voucher is never sent twice:** a lost answer, a timeout or a PC switched off leads to a read, not a resend. One entry at a time per business (unique index). A voucher queued over 5 minutes is checked against Tally again before it goes.
  - **Limits:** create only, one voucher; DB constraint and the helper both refuse anything else (alter, delete, masters, two vouchers). 60 a day per business. Receipt, payment and Contra types only. Lines on their way can't be changed or downloaded. The Excel download stays as the fallback.
  - TSB's Tally numbers vouchers itself (843, 844…) and ignores ours, so matching is by narration, never by number.
  - The helper checks in every 10 s for 10 minutes after someone who can work opens the Bank page (`wake_until`), else every 3 minutes.
  - **Tests:** `scripts/test-tally.ts` (XML), and `scripts/test-post.ts` end to end with the real `helper.ps1` against a stand-in Tally that keeps vouchers (mock servers were in the session's workspace, not the repo). Not yet run against a real TallyPrime.
- **29 Dec 2026: first day of Post to Tally.** Dinesh posted 21 entries (20 TSB, 1 FTG), all read back as approved, none twice, no errors; about 25–45 s each.
  - **Fault found:** a TSB ₹1 UPI settlement (26 Dec) was marked "already in Tally" when it isn't. Tally answers the check with the whole year, whatever dates are asked, and settlement narrations repeat one account number (115063600001082), so July's matched. The monthly car loan EMI (same narration each month) would have done the same on 15 Jan.
  - **Fix:** `paymentRef()` in `statement.ts` counts only an RRN, UTR or UPI number as a payment's own reference, and the check looks only ±10 days. Everything else goes through `matchLines` (±5 days, one to one). Live 29 Dec 18:16 IST; the ₹1 line is back to pending for Dinesh to post.
