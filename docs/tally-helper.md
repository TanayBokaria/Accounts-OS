# Tally helper: how it works and how to install it

## What it is
A small PowerShell program on Dinesh's PC, where TallyPrime (Edit Log 7.0, Gold) runs with both companies open and the data on the server.

- Every 3 minutes while the PC is on (sooner when there is work), it asks Accounts OS for work: `POST /api/tally/export?action=poll` with header `x-agent-token`.
- It sends each request to Tally on the same PC (`http://localhost:9000`, Tally's own XML interface) and posts Tally's answer back to `?action=result`.
- It only makes outgoing calls. Nothing on the PC is opened to the internet.
- All logic is in Accounts OS (`src/lib/tallyagent.ts`, `src/lib/tallyxml.ts`); the helper only relays.

## One Tally window or two (helper 1.2.0)
The helper checks ports 9000 and 9001 every 10 minutes. It asks each one which companies are open there and sends each read to the window that has that company. Dinesh can work either way, and change between them on any day, without telling the tool:
- **One window:** both companies loaded in one TallyPrime (Settings → Startup → Load companies on startup). Everything goes to port 9000.
- **Two windows:** FTG in the main TallyPrime (port 9000) and TSB in a second copy of TallyPrime whose connection is set to **port 9001**. One-time setup by Raja:
  1. Install or copy TallyPrime into a second folder.
  2. In that copy: F1 → Settings → Connectivity → Client/Server configuration → TallyPrime acts as **Both**, Port **9001**.
  3. Point it at the same data on the server.

  Each window uses one user of the Gold licence.

If a window closes, or a company moves to the other window, the helper finds it again and retries once. If the company isn't open anywhere, the read fails with "not open in Tally" and is retried later. Between checks the helper doesn't touch Tally unless there's something to read, so it never queues behind Dinesh's work.

## Stage 1: read only
All reads are TallyPrime `Export` requests (current as of helper 1.3.0, 22 Dec 2026). Idle check-ins are every 3 minutes; answers over 200 KB are compressed.

| Read | When | What happens |
|---|---|---|
| Open companies | Every 15 min | Links each business to its Tally company by name. You can change the link in Settings → Tally. |
| Ledger names and groups | Every 6 h | The list used by Bank → Tally. Names are kept exactly, double spaces included. |
| Debtor balances | Every 2 h | "Accounts OS against Tally" on Dues. |
| Sales vouchers (businesses billed here) | Every 3 h | Compared with the invoice register; keeps numbering ahead of Tally. |
| Bank vouchers | Every 6 h, and when the Bank page opens if the last is over 15 min old | Marks lines already in Tally and learns ledger rules (`src/lib/banklearn.ts`). |

**Refresh from Tally now** in Settings asks for all of them.

Writes are blocked in three places:
1. Accounts OS only builds Export requests.
2. The database refuses any job that isn't an Export (check constraint on `acc_tally_jobs.request`).
3. The helper refuses anything but an Export.

## Stage 2: posting one approved entry (helper 1.4.0, 28 Dec 2026)
The blocks above were lifted for one thing only: creating a single bank voucher that Dinesh has approved on the Bank page. Migration 0018 and the helper (`Test-OneVoucher`) refuse anything else. Turn it off per business in Settings → Tally. How it works: HANDOFF.md, 28 Dec 2026, and `src/lib/tallypost.ts`.

Other safety checks:
- If Tally sends back fewer than half the ledgers on file, the list is kept and the read is marked failed.
- Jobs not answered in 10 minutes (for example, the PC went off) are retried up to 3 times.

## Install (Raja, on Dinesh's PC)
Same method as the Tuk Tuk purchase tool: one line, no files to pass around.
1. Tanay opens **Settings → Tally**, clicks **Create helper key** and sends the key to Raja privately (WhatsApp).
2. On Dinesh's PC, signed in to Windows as Dinesh, with Tally open: Start → type PowerShell → open Windows PowerShell (no admin needed), paste this line and press Enter:
   `iex (irm https://accounts-os-kappa.vercel.app/tally-helper/install.ps1)`
3. Paste the key when asked. The installer:
   - downloads `helper.ps1` into `%LOCALAPPDATA%\AccountsOS\TallyHelper`;
   - adds a hidden shortcut to Dinesh's Startup folder;
   - runs a check (is Tally answering on port 9000? does Accounts OS accept the key?);
   - starts the helper.
4. Settings → Tally should show **Connected** within a minute, with both companies listed.

The scripts under `/tally-helper/` are public and served as text, since `irm` needs that. They hold no secrets; the key does.

**Log:** `%LOCALAPPDATA%\AccountsOS\TallyHelper\helper.log`

**Check by hand:** `powershell -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\AccountsOS\TallyHelper\helper.ps1" -Test`

**Remove:** run `uninstall.ps1` in the same folder.

**New key:** Settings → Tally → New helper key. The old key stops working at once. Re-run the installer with the new key.

## Tested
- With a fake Tally on port 9000, a stand-in database and the real `helper.ps1` under PowerShell 7 on Linux:
  - companies were read and auto-linked;
  - ledgers and balances were stored, and the Dues comparison worked;
  - an Import job was refused by the helper;
  - a short ledger list was rejected;
  - a stopped Tally was reported;
  - a wrong or retired key was refused;
  - a second copy of the helper exits.
- Not yet tested on Windows PowerShell 5.1 or against a real TallyPrime. The first run on Dinesh's PC is the real test. A failed read shows its reason under **Recent reads from Tally** in Settings, and the job keeps the first 1,500 characters of Tally's answer (`acc_tally_jobs.result.sample`).
