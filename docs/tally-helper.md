# Tally helper: how it works and how to install it

## What it is
A small PowerShell program on Dinesh's PC, where TallyPrime (Edit Log 7.0, Gold) runs with both companies open and the data on the server.

- Every minute while the PC is on, it asks Accounts OS for work: `POST /api/tally/export?action=poll` with header `x-agent-token`.
- It sends each request to Tally on the same PC (`http://localhost:9000`, Tally's own XML interface) and posts Tally's answer back to `?action=result`.
- It only makes outgoing calls. Nothing on the PC is opened to the internet.
- All logic is in Accounts OS (`src/lib/tallyagent.ts`, `src/lib/tallyxml.ts`); the helper only relays.

## Stage 1: read only
Two kinds of read, both TallyPrime `Export` requests:

| Read | When | What happens |
|---|---|---|
| Open companies | Every 6 h | The first time, each business is linked to its Tally company by name. You can change the link in Settings → Tally. |
| Ledgers with group and closing balance | Every 3 h, or **Refresh from Tally now** | Replaces the business's ledger list, used by Bank → Tally and the Dues comparison. Drives the "Accounts OS against Tally" section on Dues. |

Writes are blocked in three places:
1. Accounts OS only builds Export requests.
2. The database refuses any job that isn't an Export (check constraint on `acc_tally_jobs.request`).
3. The helper refuses anything but an Export.

Stage 2 (posting vouchers) will lift these deliberately, in a new migration and a new helper version.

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
