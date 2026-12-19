// Statement parser tests against real YES Bank daily e-statement text (5 and 10 Dec 2026, from n8n).
import { parseStatement, checkStatement, payerKey } from '../src/lib/statement';
import { learnable } from '../src/lib/payers';
const head = 'YOUR ACCOUNT STATEMENT FROM 05-Dec-2026 TO 05-Dec-2026\nTransaction\nDate \nValue Date Description \nCheque\nNo/Reference No \nDeposits Withdrawals Running Balance\n';
const dec5 = head + `05-Dec-2026 05-Dec-2026 B/F 5,84,460.43
05-Dec-2026 05-Dec-2026
NEFT Cr-HDFC0000001-AE TALENT
BRIDGE PRIVATE L-Find the Gap-H
DFCH01450986390
1,18,000.00 0.00 7,02,460.43
05-Dec-2026 05-Dec-2026
IMPS/NA/XXXX9855/RRN:6339547
08262/805159610512000001/STATE
BANK OF INDIA/Ajhodi Yadav/Sal
ary Adv Dec26
0.00 5,000.00 6,97,460.43
05-Dec-2026 05-Dec-2026
NEFT Cr-HDFC0000001-88 ACADE
MICS INDIA PRIVAT-FIND THE G
AP-HDFCH01451177841
28,080.00 0.00 7,25,540.43
05-Dec-2026 05-Dec-2026
NEFT Cr-ICIC0SF0002-INSTASPACE
S REALTECH PRIV-Find the Gap-IN
42633959486414
7,560.00 0.00 7,33,100.43
05-Dec-2026 05-Dec-2026
NEFT Cr-HDFC0000001-ILLUM STR
ATEGIC PARTNERS -Find The Gap-
HDFCH01451826057
8,850.00 0.00 7,41,950.43
05-Dec-2026 05-Dec-2026
IMPS/Capestone Analytics And Risk
Advisory/XXX8954/RRN:633915151
367/CITY UNION BANK LIMITED
84,960.00 0.00 8,26,910.43
Page 1 of 2

Say "Hi" on +91 82912 01200 for
WhatsApp Banking
Transaction
Date 
Value Date Description 
Cheque
No/Reference No 
Deposits Withdrawals Running Balance
05-Dec-2026 05-Dec-2026
NEFT Cr-ICIC0SF0002-VICTUALS V
ENTURES LLP-FIND THE GAP-IN4
2633959802002
4,500.00 0.00 8,31,410.43
05-Dec-2026 05-Dec-2026
NEFT Cr-IDFB0080123-ACTIFYD IN
NOVATIONS PRIVA-FIND THE GA
P-IDFB6339M3159746
28,320.00 0.00 8,59,730.43
Opening Balance: 5,84,460.43 Total Deposits: 2,80,270.00 Total Withdrawals: 5,000.00 Closing Balance: 8,59,730.43
Mandatory disclaimer`;
const dec10 = head.replace(/05-Dec/g, '10-Dec') + `10-Dec-2026 10-Dec-2026 B/F 8,61,356.43
10-Dec-2026 10-Dec-2026
IMPS/NA/XXXX2091/RRN:6344578
71167/999290871012000001/KOTAK
MAHINDRA BANK LIMITED/PRA
SHANT BOKARIA/Prashant Kotak
CC2091
0.00 1,00,277.85 7,61,078.58
10-Dec-2026 10-Dec-2026
NEFT Cr-ICIC0SF0002-MAHARSHI
TECH SOLUTIONS I-FINDTHEGAP
-IN42634455859026
9,720.00 0.00 7,70,798.58
Opening Balance: 8,61,356.43 Total Deposits: 9,720.00 Total Withdrawals: 1,00,277.85 Closing Balance: 7,70,798.58`;
let fail = 0;
const eq = (a: unknown, b: unknown, m: string) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) { fail++; console.error('FAIL', m, JSON.stringify(a), '!=', JSON.stringify(b)); } else console.log('ok ', m); };
const s5 = parseStatement(dec5);
eq(s5.txns.length, 8, '5 Dec: 8 transactions (page break skipped)');
eq(checkStatement(s5), [], '5 Dec adds up');
eq([s5.period_from, s5.opening, s5.closing], ['2026-12-05', 584460.43, 859730.43], '5 Dec period and balances');
eq(s5.txns.map(t => t.utr), ['HDFCH01450986390', '633954708262', 'HDFCH01451177841', 'IN42633959486414', 'HDFCH01451826057', '633915151367', 'IN42633959802002', 'IDFB6339M3159746'], '5 Dec UTRs');
eq(s5.txns[0].description, 'NEFT Cr-HDFC0000001-AE TALENTBRIDGE PRIVATE L-Find the Gap-HDFCH01450986390', 'narration joined like the netbanking one');
eq(s5.txns.map(t => t.counterparty), ['AE TALENTBRIDGE PRIVATE L', 'Ajhodi Yadav', '88 ACADEMICS INDIA PRIVAT', 'INSTASPACES REALTECH PRIV', 'ILLUM STRATEGIC PARTNERS', 'Capestone Analytics And Risk Advisory', 'VICTUALS VENTURES LLP', 'ACTIFYD INNOVATIONS PRIVA'], '5 Dec counterparties');
eq([s5.txns[1].deposit, s5.txns[1].withdrawal], [0, 5000], 'payment out');
const s10 = parseStatement(dec10);
eq(checkStatement(s10), [], '10 Dec adds up');
eq(s10.txns.map(t => [t.utr, t.counterparty]), [['634457871167', 'PRASHANT BOKARIA'], ['IN42634455859026', 'MAHARSHITECH SOLUTIONS I']], '10 Dec UTR and payee (a wrap between two capitalised words cannot be told from a mid-word wrap; matching ignores spaces)');
process.exitCode = fail ? 1 : 0;

// Tally file: AE Talentbridge receipt + salary advance payment, as in Dinesh's sample
import { resolve, voucherRows } from '../src/lib/tally';
import { buildXlsx } from '../src/lib/xlsx';
import fs from 'fs';
const txns = s5.txns.slice(0, 2).map((t, i) => ({ id: String(i), txn_date: t.date, line_no: t.line_no, description: t.description, utr: t.utr, counterparty: t.counterparty, deposit: t.deposit, withdrawal: t.withdrawal, balance: t.balance, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null }));
const res = resolve(txns, [{ id: 'r', match_text: 'Ajhodi Yadav', direction: 'out', ledger: 'Jadhav Salary Advance', voucher_type: null }],
  [{ date: '2026-12-05', amount: 118000, particulars: 'AE TALENTBRIDGE PVT LTD' }], () => null, new Set());
eq(res.map(r => [r.useLedger, r.source, r.vtype, r.voucherNo]), [['AE TALENTBRIDGE PVT LTD', 'sheet', 'Bank Receipt', 'HDFCH01450986390'], ['Jadhav Salary Advance', 'rule', 'Bank Payment', '633954708262']], 'ledgers from bank sheet and a remembered rule');
const rows = voucherRows(res, 'Yes Bank Acc No: 000563700001108');
eq(rows.slice(1).map(r => [r[1], r[5], r[6], r[7]]), [['Bank Receipt', 'AE TALENTBRIDGE PVT LTD', 118000, 'Cr'], [null, 'Yes Bank Acc No: 000563700001108', 118000, 'Dr'], ['Bank Payment', 'Jadhav Salary Advance', 5000, 'Dr'], [null, 'Yes Bank Acc No: 000563700001108', 5000, 'Cr']], 'two rows per voucher, Dr/Cr like the sample');
fs.writeFileSync(process.env.OUT || '/dev/null', buildXlsx('Accounting Voucher', rows));

// 7 Dec: ACH / tax debits carry their reference in the Cheque/Reference column, on the amounts line.
{
  const s7 = parseStatement(`YOUR ACCOUNT STATEMENT FROM 07-Dec-2026 TO 07-Dec-2026
Deposits Withdrawals Running Balance
07-Dec-2026 07-Dec-2026 B/F 9,02,210.43
07-Dec-2026 07-Dec-2026 
ACH DR HDFC BANK LIMITED 000
0169769266 FIND THE GAP 10 
003937162142 0.00 2,27,885.00 6,74,325.43
07-Dec-2026 07-Dec-2026 
NET TXN: CBDTYPMC 26120700358
221 CBDTMSME 
551151269258 0.00 5,000.00 6,69,325.43
07-Dec-2026 07-Dec-2026
NEFT Cr-SBIN0061071-ANNAI GOL
DEN BUILDERS-FIND THE CAP-SBI
N226341540815
8,260.00 0.00 6,77,585.43
Opening Balance: 9,02,210.43 Total Deposits: 8,260.00 Total Withdrawals: 2,32,885.00 Closing Balance: 6,77,585.43`);
  const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
  assert(s7.txns.length === 3, '7 Dec lines');
  assert(s7.txns[0].utr === '003937162142', 'ACH ref ' + s7.txns[0].utr);
  assert(!s7.txns[0].description.includes('003937162142'), 'ref not in narration');
  assert(s7.txns[1].utr === '551151269258', 'tax ref');
  assert(s7.txns[2].utr === 'SBIN226341540815', 'NEFT utr ' + s7.txns[2].utr);
  assert(checkStatement(s7).length === 0, '7 Dec adds up');
  console.log('7 Dec reference column ok');
}

// The Stubborn Baker: its Tally company uses "Receipt"/"Payment" and the bank ledger "YES Bank".
// Lines below are the two transactions in Dinesh's Tally_TSB_Voucher_format.xlsx; rules are the ones seeded from it.
{
  const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
  const s = parseStatement(`YOUR ACCOUNT STATEMENT FROM 06-Dec-2026 TO 07-Dec-2026
Statement Of Transactions In Savings/Current Account No:000000000000000 For The Period Of 06-Dec-2026 to 07-Dec-2026
Deposits Withdrawals Running Balance
06-Dec-2026 06-Dec-2026 B/F 1,00,000.00
06-Dec-2026 06-Dec-2026
IMPS/GOOGLEINDIADIGITALSER
VICESPRIVATELIMITEDNODA/XX
X2063/RRN:634000589065/AXIS BA
NK
17,302.00 0.00 1,17,302.00
07-Dec-2026 07-Dec-2026
IMPS/NA/XXXX6031/RRN:6341560
09659/157496840712000002/KOTAK
MAHINDRA BANK LIMITED/TANVI
BOKARIA/Tanvi Kotak CC6031
0.00 84,393.96 32,908.04
Opening Balance: 1,00,000.00 Total Deposits: 17,302.00 Total Withdrawals: 84,393.96 Closing Balance: 32,908.04`);
  assert(checkStatement(s).length === 0, 'TSB sample adds up');
  const txns = s.txns.map((t, i) => ({ ...t, txn_date: t.date, id: String(i), ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null }));
  const rules = [
    { id: 'a', match_text: 'GOOGLEINDIADIGITALSERVICES', direction: 'in' as const, ledger: 'URP Customers - Direct Sales', voucher_type: null },
    { id: 'b', match_text: 'Tanvi Kotak CC6031', direction: 'out' as const, ledger: 'KOTAK CREDIT CARD -Xxxx5418/6031', voucher_type: null },
  ];
  const r = resolve(txns, rules, [], () => null, new Set(), { in: 'Receipt', out: 'Payment' });
  const rows = voucherRows(r, 'YES Bank');
  const pick = (row: unknown[]) => [row[1], row[2], row[5], row[6], row[7]];
  assert(JSON.stringify(pick(rows[1])) === JSON.stringify(['Receipt', '634000589065', 'URP Customers - Direct Sales', 17302, 'Cr']), 'TSB receipt ' + JSON.stringify(pick(rows[1])));
  assert(JSON.stringify(pick(rows[2])) === JSON.stringify([null, null, 'YES Bank', 17302, 'Dr']), 'TSB receipt bank row');
  assert(JSON.stringify(pick(rows[3])) === JSON.stringify(['Payment', '634156009659', 'KOTAK CREDIT CARD -Xxxx5418/6031', 84393.96, 'Dr']), 'TSB payment ' + JSON.stringify(pick(rows[3])));
  assert(JSON.stringify(pick(rows[4])) === JSON.stringify([null, null, 'YES Bank', 84393.96, 'Cr']), 'TSB payment bank row');
  console.log('ok  TSB: Receipt/Payment, YES Bank ledger, rules from Dinesh\'s sample');
}

// Names from the bank sheet snap to Tally's exact spelling when they differ only in case/punctuation.
{
  const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
  const t = { id: '1', txn_date: '2026-12-02', line_no: 1, description: 'NEFT Cr-HDFC0000001-AVA ANANTA CAPITAL-FIND THE GAP-HDFCH01443186786', utr: 'HDFCH01443186786', counterparty: 'AVA ANANTA CAPITAL', deposit: 35400, withdrawal: 0, balance: 0, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null };
  const [r] = resolve([t], [], [{ date: '2026-12-02', amount: 35400, particulars: 'AVA Ananta Capital' }], () => null, new Set(['Ava Ananta Capital,', 'Yes Bank Acc No: 000563700001108']));
  assert(r.useLedger === 'Ava Ananta Capital,' && !r.warn, 'snap ' + r.useLedger);
  console.log('ok  sheet names snap to the exact Tally ledger');
}

// Payer keys: what identifies the payer from one payment to the next (real narrations).
{
  const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
  const cases: [string, string | null][] = [
    ['UPI/671854993804/From:harishpandi824@okicici/To:XXXXXXXXXXX1108@yesb0000005.ifsc.npci/UPI', 'HARISHPANDI824@OKICICI'],
    ['UPI/635256917931/From:harishpand i824@okicici/To:XXXXXXXXXXX110 8@yesb0000005.ifsc.npci/UPI', 'HARISHPANDI824@OKICICI'],
    ['IMPS/BASERAA83 CONCEPTS . DESIGNS GLOBAL/XXX2901/RRN:635011157545/INDUSIND BANK', 'BASERAA83 CONCEPTS . DESIGNS GLOBAL'],
    ['NEFT Cr-IDIB000B027-Samshul Millath A P-FIND THE GAP PRASHANTBO-IDIBH34901295911', 'SAMSHUL MILLATH A P'],
    ['NEFT Cr-HDFC0000001-AE TALENTBRIDGE PRIVATE L-Find the Gap-HDFCH01450986390', 'AE TALENTBRIDGE PRIVATE L'],
    ['IMPS/GOOGLEINDIADIGITALSERVICESPRIVATELIMITEDNODA/XXX2063/RRN:633600304317/AXIS BANK', null],
    ['CASH DEP-SELF-FIND THE GAP-ANNANAGAR 000000000000', null],
    ['CHQ DEP UBI 16-DEC-26 ANNANAGAR ZEDCON INTERNATIOAL PVT LTD 000000013053', null],
    ['IMPS/NA/XXXX5168/RRN:633451553313/681562633011000001/STATE BANK OF INDIA/SAGAR SUMAN/Salary Adv Nov26', 'SAGAR SUMAN'],
  ];
  for (const [d, want] of cases) assert(payerKey(d) === want, `payerKey(${d.slice(0, 40)}) = ${payerKey(d)}, want ${want}`);
  console.log('ok  payer keys (UPI ID, IMPS and NEFT sender; none for cash, cheque, Google Pay)');
}

// Learning pairs sheet rows with bank credits only when nothing is guessed.
{
  // learnable is imported at the top
  const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
  const upi = (rrn: string, id: string) => `UPI/${rrn}/From:${id}/To:XXXXXXXXXXX1108@yesb0000005.ifsc.npci/UPI`;
  const credits = [
    { txn_date: '2026-12-18', deposit: 1770, description: upi('671854993804', 'harishpandi824@okicici') },
    { txn_date: '2026-12-18', deposit: 1770, description: upi('635256917931', 'harishpandi824@okicici') },
    { txn_date: '2026-12-16', deposit: 16520, description: 'CASH DEP-SELF-FIND THE GAP-ANNANAGAR 000000000000' },
    { txn_date: '2026-12-15', deposit: 8260, description: 'NEFT Cr-IDIB000B027-Samshul Millath A P-FIND THE GAP PRASHANTBO-IDIBH34901295911' },
    { txn_date: '2026-12-20', deposit: 5000, description: upi('1', 'aaa@okhdfc') }, { txn_date: '2026-12-20', deposit: 5000, description: upi('2', 'bbb@okhdfc') },
  ];
  const sheet = [
    { date: '2026-12-18', amount: 1770, particulars: 'DOT 6 DESIGN STUDIO', kind: 'Coworking' }, { date: '2026-12-18', amount: 1770, particulars: 'DOT 6 DESIGN STUDIO', kind: 'Coworking' },
    { date: '2026-12-16', amount: 16520, particulars: 'Chetna', kind: 'Coworking' },
    { date: '2026-12-15', amount: 8260, particulars: 'I SOL', kind: 'Coworking' },
    { date: '2026-12-20', amount: 5000, particulars: 'Payer A', kind: 'PFC' }, { date: '2026-12-20', amount: 5000, particulars: 'Payer B', kind: 'PFC' },
  ];
  const got = learnable(sheet, credits).map(x => `${x.key}=${x.name}`);
  assert(JSON.stringify(got) === JSON.stringify(['SAMSHUL MILLATH A P=I SOL', 'HARISHPANDI824@OKICICI=DOT 6 DESIGN STUDIO']), 'learnable ' + JSON.stringify(got));
  console.log('ok  learning: DOT 6 (two same payments) and I SOL learned; cash and two different payers of the same amount skipped');
}
