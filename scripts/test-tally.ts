// Tally XML: requests stay read-only, and answers in the shapes TallyPrime sends parse correctly.
import { paymentRef } from '../src/lib/statement';
import { findPosted, importAnswer, voucherDiff, voucherImport, type Voucher, amount, balancesRequest, bankVouchersRequest, parseBankEntries, companiesRequest, esc, invoiceNo, ledgersRequest, parseVouchers, requestRange, salesRequest, matchCompany, parseCompanies, parseLedgers, tallyError, unesc } from '../src/lib/tallyxml';
import { hinter } from '../src/lib/hints';
import { scoreboard, suggestionOf, verdict } from '../src/lib/score';
import { resolve, ruleMatches, compact, voucherRows } from '../src/lib/tally';

let fail = 0;
const eq = (what: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fail++; console.log(`FAIL ${what}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } else console.log(`ok   ${what}`);
};

// Requests
const lr = ledgersRequest('Find The Gap & Co');
eq('ledger request is an Export', /<TALLYREQUEST>Export<\/TALLYREQUEST>/.test(lr) && !/Import/i.test(lr), true);
eq('company name escaped', lr.includes('<SVCURRENTCOMPANY>Find The Gap &amp; Co</SVCURRENTCOMPANY>'), true);
eq('ledger names: no balances asked', !/ClosingBalance/i.test(lr), true);
const br = balancesRequest('Find The Gap & Co', '2026-12-21');
eq('balances: FY from 1 April', br.includes('<SVFROMDATE>20260401</SVFROMDATE><SVTODATE>20261221</SVTODATE>'), true);
eq('balances: debtors only, with sub-groups', br.includes('<CHILDOF>$$GroupSundryDebtors</CHILDOF><BELONGSTO>Yes</BELONGSTO>'), true);
eq('balances: Export only', /<TALLYREQUEST>Export<\/TALLYREQUEST>/.test(br) && !/Import/i.test(br), true);
eq('Jan date → FY started previous April', balancesRequest('X', '2027-01-05').includes('<SVFROMDATE>20260401</SVFROMDATE>'), true);
eq('export format kept literal', lr.includes('<SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>'), true);
eq('companies request is an Export', /<TALLYREQUEST>Export<\/TALLYREQUEST>/.test(companiesRequest()), true);

// Answers
const companies = `<ENVELOPE>
 <HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER>
 <BODY><DESC></DESC><DATA><COLLECTION>
  <COMPANY NAME="Find The Gap - (from 1-Apr-23)" RESERVEDNAME=""><NAME.LIST TYPE="String"><NAME>Find The Gap - (from 1-Apr-23)</NAME></NAME.LIST></COMPANY>
  <COMPANY NAME="The Stubborn Baker" RESERVEDNAME=""></COMPANY>
 </COLLECTION></DATA></BODY></ENVELOPE>`;
const cs = parseCompanies(companies);
eq('companies', cs, ['Find The Gap - (from 1-Apr-23)', 'The Stubborn Baker']);
eq('match FTG', matchCompany('Find The Gap', cs), 'Find The Gap - (from 1-Apr-23)');
eq('match TSB', matchCompany('The Stubborn Baker', cs), 'The Stubborn Baker');
eq('no guess when two match', matchCompany('Find The Gap', ['Find The Gap 2025', 'Find The Gap 2026']), null);

const ledgers = `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DESC></DESC><DATA><COLLECTION>
 <LEDGER NAME="VEER MARITIME PRIVATE LIMITED" RESERVEDNAME="">
  <PARENT TYPE="String">Sundry Debtors</PARENT>
  <CLOSINGBALANCE TYPE="Amount">-42480.00</CLOSINGBALANCE>
 </LEDGER>
 <LEDGER NAME="THAGAI (Deepesh)" RESERVEDNAME=""><PARENT TYPE="String">Sundry Debtors</PARENT><CLOSINGBALANCE TYPE="Amount"></CLOSINGBALANCE></LEDGER>
 <LEDGER NAME="Bread &amp; Butter&apos;s &#4;Cafe" RESERVEDNAME=""><PARENT TYPE="String">Sundry Debtors</PARENT><CLOSINGBALANCE TYPE="Amount">1,200.50</CLOSINGBALANCE></LEDGER>
 <LEDGER NAME="YES Bank" RESERVEDNAME=""><PARENT TYPE="String">Bank Accounts</PARENT><CLOSINGBALANCE TYPE="Amount">725540.43 Dr</CLOSINGBALANCE></LEDGER>
 <LEDGER NAME="Profit &amp; Loss A/c" RESERVEDNAME="Profit &amp; Loss A/c"><PARENT TYPE="String"></PARENT></LEDGER>
</COLLECTION></DATA></BODY></ENVELOPE>`;
const ls = parseLedgers(ledgers);
eq('ledger count', ls.length, 5);
eq('debtor with Dr balance', ls[0], { name: 'VEER MARITIME PRIVATE LIMITED', group: 'Sundry Debtors', closing: -42480 });
eq('empty balance → null', ls[1].closing, null);
eq('entities and junk chars', ls[2].name, "Bread & Butter's Cafe");
eq('commas in amounts', ls[2].closing, 1200.5);
eq('"Dr" suffix → negative', ls[3].closing, -725540.43);
eq('reserved ledger, no group', ls[4], { name: 'Profit & Loss A/c', group: null, closing: null });

eq('LINEERROR caught', tallyError('<ENVELOPE><BODY><DATA><LINEERROR>Could not find Company \'X\'</LINEERROR></DATA></BODY></ENVELOPE>'), "Could not find Company 'X'");
let threw = '';
try { parseLedgers('<RESPONSE>Unknown Request, cannot be processed</RESPONSE>'); } catch (e) { threw = (e as Error).message; }
eq('unknown request throws', threw.startsWith('Tally: Unknown Request'), true);
eq('no error in a normal answer', tallyError(ledgers), null);
eq('amount Cr', amount('500.00 Cr'), 500);
eq('amount garbage', amount('abc'), null);
eq('esc/unesc round trip', unesc(esc(`A & B "C" <D> 'E'`)), `A & B "C" <D> 'E'`);

// Sales vouchers, in the shape Tally exports them (CMPINFO header, nested bill and GST lines).
const sales = `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DESC><CMPINFO><COMPANY>0</COMPANY><VOUCHER>0</VOUCHER></CMPINFO></DESC><DATA>
<COLLECTION ISCMPDEPTYPE="Yes"><VOUCHER REMOTEID="b2889745-0001" VCHKEY="x" VCHTYPE="Sales" ACTION="Create" OBJVIEW="Invoice Voucher View">
 <GUID TYPE="String">b2889745-0001</GUID><DATE TYPE="Date">20261221</DATE><VOUCHERTYPENAME TYPE="String">Sales</VOUCHERTYPENAME>
 <VOUCHERNUMBER TYPE="String">FTG/343/26-27</VOUCHERNUMBER><PARTYLEDGERNAME TYPE="String">VEER MARITIME PRIVATE LIMITED,</PARTYLEDGERNAME><ISCANCELLED TYPE="Logical">No</ISCANCELLED>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">VEER MARITIME PRIVATE LIMITED,</LEDGERNAME><AMOUNT TYPE="Amount">-42480.00</AMOUNT>
   <BILLALLOCATIONS.LIST><NAME TYPE="String">FTG/343/26-27</NAME><AMOUNT TYPE="Amount">-42480.00</AMOUNT></BILLALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">Coworking Income</LEDGERNAME><AMOUNT TYPE="Amount">36000.00</AMOUNT></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">Output IGST 18%</LEDGERNAME><AMOUNT TYPE="Amount">6480.00</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER>
<VOUCHER REMOTEID="b2889745-0002" VCHTYPE="Sales Coworking"><GUID>b2889745-0002</GUID><DATE>20261218</DATE><VOUCHERNUMBER>FTG/341/26-27</VOUCHERNUMBER>
 <PARTYLEDGERNAME>SingX Cross Border Solutions Pvt Ltd</PARTYLEDGERNAME><ISCANCELLED>Yes</ISCANCELLED>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>SingX Cross Border Solutions Pvt Ltd</LEDGERNAME><AMOUNT>-3540.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER>
</COLLECTION></DATA></BODY></ENVELOPE>`;
const vs = parseVouchers(sales);
eq('vouchers read (CMPINFO header is normal)', vs.length, 2);
eq('voucher fields', vs[0], { guid: 'b2889745-0001', vtype: 'Sales', number: 'FTG/343/26-27', date: '2026-12-21', party: 'VEER MARITIME PRIVATE LIMITED,', total: 42480, cancelled: false });
eq('custom sales type + cancelled', [vs[1].vtype, vs[1].cancelled, vs[1].total], ['Sales Coworking', true, 3540]);
eq('invoice no FTG/343/26-27', invoiceNo('FTG/343/26-27', 'FTG'), { seq: 343, fy: '26-27' });
eq('invoice no with spaces/zeros', invoiceNo(' FTG / 007 / 26-27 ', 'FTG'), { seq: 7, fy: '26-27' });
eq('Tally auto number is not an invoice no', invoiceNo('343', 'FTG'), null);
eq('other prefix is not ours', invoiceNo('TSB/12/26-27', 'FTG'), null);
const sr = salesRequest('FIND THE GAP', '2026-04-01', '2026-12-21');
eq('sales request is an Export, sales only', /<TALLYREQUEST>Export<\/TALLYREQUEST>/.test(sr) && sr.includes('$$IsSales:$VoucherTypeName') && !/Import/i.test(sr), true);
eq('range read back', requestRange(sr), { from: '2026-04-01', to: '2026-12-21' });

// Bank vouchers: only those touching the bank ledger; money in = bank debited (negative in Tally's XML).
const bankXml = `<ENVELOPE><BODY><DESC><CMPINFO><COMPANY>0</COMPANY></CMPINFO></DESC><DATA><COLLECTION>
<VOUCHER REMOTEID="r1" VCHTYPE="Receipt"><GUID>r1</GUID><DATE>20261219</DATE><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><VOUCHERNUMBER>812</VOUCHERNUMBER>
 <NARRATION>NEFT Cr RAZORPAY &amp; co</NARRATION><ISCANCELLED>No</ISCANCELLED>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Razorpay Settlements</LEDGERNAME><AMOUNT>9885.67</AMOUNT><BILLALLOCATIONS.LIST><NAME>x</NAME><AMOUNT>9885.67</AMOUNT></BILLALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>YES Bank</LEDGERNAME><AMOUNT>-9885.67</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER>
<VOUCHER REMOTEID="p1" VCHTYPE="Payment"><GUID>p1</GUID><DATE>20261218</DATE><VOUCHERTYPENAME>Payment</VOUCHERTYPENAME>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>GST Payable</LEDGERNAME><AMOUNT>-74265.00</AMOUNT></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>YES Bank</LEDGERNAME><AMOUNT>74265.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER>
<VOUCHER REMOTEID="j1" VCHTYPE="Journal"><GUID>j1</GUID><DATE>20261218</DATE><VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Rent</LEDGERNAME><AMOUNT>-500</AMOUNT></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME>Landlord</LEDGERNAME><AMOUNT>500</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER>
</COLLECTION></DATA></BODY></ENVELOPE>`;
const be = parseBankEntries(bankXml, 'YES Bank');
eq('bank: only vouchers touching the bank', be.map(b => b.guid), ['r1', 'p1']);
eq('bank: receipt is money in, with the other side', [be[0].amountIn, be[0].amountOut, be[0].ledgers, be[0].narration, be[0].number], [9885.67, 0, [{ ledger: 'Razorpay Settlements', amount: 9885.67 }], 'NEFT Cr RAZORPAY & co', '812']);
eq('bank: payment is money out', [be[1].amountIn, be[1].amountOut, be[1].ledgers[0].ledger], [0, 74265, 'GST Payable']);
const bq = bankVouchersRequest('The Stubborn Baker', 'YES Bank', '2026-10-01', '2026-12-21');
eq('bank request: Export only, bank-type vouchers', /<TALLYREQUEST>Export<\/TALLYREQUEST>/.test(bq) && bq.includes('$$IsReceipt:$VoucherTypeName') && !/Import/i.test(bq), true);

// Rules: "A + B" needs both parts; the longer (more specific) rule wins; a rule's voucher type is used.
{

  const n = compact('IMPS/NA/XXXX7539/RRN:1/2/STATE BANK OF INDIA/SIVA KUMAR PK/Oct26 Salary Adv');
  eq('AND rule matches', ruleMatches('SIVA KUMAR PK + SALARY + ADV', n), true);
  eq('AND rule needs every part', ruleMatches('SIVA KUMAR PK + BONUS', n), false);
  const rules = [
    { id: '1', match_text: 'SIVA KUMAR PK + SALARY', direction: 'out' as const, ledger: 'Salary Payable - Shiva Kumar', voucher_type: null },
    { id: '2', match_text: 'SIVA KUMAR PK + SALARY + ADV', direction: 'out' as const, ledger: 'Salary Advance - Shiva Kumar', voucher_type: null },
    { id: '3', match_text: 'CHQ PAID + SELF', direction: 'out' as const, ledger: 'Cash', voucher_type: 'Contra' },
  ];
  const line = (d: string) => ({ id: d, txn_date: '2026-12-01', line_no: 1, description: d, utr: null, counterparty: null, deposit: 0, withdrawal: 100, balance: 0, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null });
  const [a, b, c] = resolve([line('IMPS/NA/X/SIVA KUMAR PK/Oct26 Salary Adv'), line('IMPS/NA/X/SIVA KUMAR PK/Nov26 Salary'), line('CHQ PAID- SELF-ANNANAGAR')], rules, [], () => null, new Set(), { in: 'Receipt', out: 'Payment' });
  eq('advance wins over salary', a.useLedger, 'Salary Advance - Shiva Kumar');
  eq('salary', b.useLedger, 'Salary Payable - Shiva Kumar');
  eq('rule voucher type used', [c.useLedger, c.vtype], ['Cash', 'Contra']);
}

{ // Ledger names keep Tally's own double spaces, and other spellings are turned into them.
  eq('double space kept', parseLedgers('<ENVELOPE><LEDGER NAME="Dinesh -  Salary" RESERVEDNAME=""><PARENT>Salary</PARENT></LEDGER></ENVELOPE>')[0]?.name, 'Dinesh -  Salary');
  const l = { id: 'x', txn_date: '2026-12-04', line_no: 1, description: 'IMPS/Dinesh N/Salary For Nov26', utr: null, counterparty: null, deposit: 0, withdrawal: 1, balance: 0, ledger: 'Dinesh - Salary', voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null };
  const [r] = resolve([l], [], [], () => null, new Set(['Dinesh -  Salary']));
  eq('snapped to Tally spelling', [r.useLedger, r.warn], ['Dinesh -  Salary', null]);
}

{ // Dinesh's splits and names from the bank sheet
  const L = (id: string, d: string, amt: number, desc: string, more = {}) => ({ id, txn_date: d, line_no: 1, description: desc, utr: null, counterparty: null, deposit: amt, withdrawal: 0, balance: 0, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null, ...more });
  const G = 'IMPS/GOOGLEINDIADIGITALSERVICESPRIVATELIMITEDNODA/XXX2063/RRN:1/AXIS BANK', UPI = 'UPI/1/From:harishpandi824@okicici/To:X/UPI';
  const sheet = [{ date: '2026-12-19', amount: 3025, particulars: 'Ms. DORATHY' }, { date: '2026-12-19', amount: 1180, particulars: 'Co-workings (URP)' }, { date: '2026-12-19', amount: 1770, particulars: 'DOT 6 DESIGN STUDIO' }];
  const known = new Set(['Ms. DORATHY', 'Dot 6 design studio', 'PFC URP Customer', 'A Ltd', 'B Ltd', 'Security Deposit - A Ltd']);
  const run = (ls: any[], sh: any[], rules: any[] = []) => resolve(ls, rules, sh, () => null, known);
  const [g, u] = run([L('g', '2026-12-19', 4205, G), L('u', '2026-12-19', 1770, UPI)], sheet);
  eq('split found, not used until confirmed', [g.useLedger, g.suggested], [null, [{ name: 'Ms. DORATHY', amount: 3025, ledger: 'Ms. DORATHY', deposit: undefined }, { name: 'Co-workings (URP)', amount: 1180, ledger: null, deposit: undefined }]]);
  eq('other line that day keeps its own row', u.useLedger, 'Dot 6 design studio');
  eq('parts that do not add up are ignored', run([L('g', '2026-12-19', 4200, G)], sheet)[0].suggested, null);
  const two = [{ date: '2026-12-01', amount: 100, particulars: 'B LTDX' }, { date: '2026-12-01', amount: 100, particulars: 'A Ltd' }];
  eq('two splits possible: left alone', run([L('g', '2026-12-01', 200, G)], [...two, { date: '2026-12-01', amount: 100, particulars: 'C' }])[0].suggested, null);
  const tw = [{ date: '2026-12-01', amount: 16520, particulars: 'A KANNAN' }, { date: '2026-12-01', amount: 16520, particulars: 'Thagai pvt ltd' }];
  const kn = new Set(['A KANNAN', 'Thagai pvt ltd']);
  eq('same amount, same day: told apart by name', resolve([L('t', '2026-12-01', 16520, 'NEFT Cr-X-THAGAI PRIVATE LIMITED-Y'), L('k', '2026-12-01', 16520, 'IMPS/A KANNAN/X')], [], tw, () => null, kn).map(r => r.useLedger), ['Thagai pvt ltd', 'A KANNAN']);
  const un = resolve([L('t', '2026-12-01', 16520, G), L('k', '2026-12-01', 16520, G)], [], tw, () => null, kn);
  eq('and left to him when it cannot tell', un.map(r => [r.useLedger, r.choices.length]), [[null, 2], [null, 2]]);
  const rule = [{ id: 'r', match_text: 'A LTD', direction: 'in' as const, ledger: 'A Ltd', voucher_type: null }];
  const cf = run([L('c', '2026-12-02', 5, 'NEFT A LTD')], [{ date: '2026-12-02', amount: 5, particulars: 'B Ltd' }], rule)[0];
  eq('rule and sheet disagree: he picks', [cf.useLedger, cf.choices], [null, ['A Ltd', 'B Ltd']]);
  eq('sheet wins for Google Pay', run([L('c', '2026-12-02', 5, G)], [{ date: '2026-12-02', amount: 5, particulars: 'B Ltd' }], [{ ...rule[0], match_text: 'GOOGLEINDIA' }])[0].useLedger, 'B Ltd');
  eq('security deposit is not put on the member', run([L('c', '2026-12-02', 5, 'NEFT A LTD')], [{ date: '2026-12-02', amount: 5, particulars: 'A Ltd', deposit: true }], rule)[0].useLedger, null);
  const sent = run([L('c', '2026-12-02', 5, G, { exported_at: 'x', exported_ledger: 'A Ltd' })], [{ date: '2026-12-02', amount: 5, particulars: 'B Ltd' }])[0];
  eq('edit after download is flagged', sent.changed, 'The bank sheet now says B Ltd');
  const done = run([L('g', '2026-12-19', 4205, G, { split: [{ ledger: 'Ms. DORATHY', amount: 3025 }, { ledger: 'PFC URP Customer', amount: 1180 }] })], sheet);
  eq('split voucher: a row per payer, then the bank', voucherRows(done, 'Bank').slice(1).map(r => [r[0] ? 'date' : null, r[5], r[6], r[7]]), [['date', 'Ms. DORATHY', 3025, 'Cr'], [null, 'PFC URP Customer', 1180, 'Cr'], [null, 'Bank', 4205, 'Dr']]);
}

{ // Scorecard
  const S = (ledger: string | null, final_ledger: string | null, more = {}) => ({ txn_date: '2026-12-23', description: 'x', amount: 1, exported_by: 'a@b', suggestion: { ledger, source: ledger ? 'rule' as const : null, rule: null, vtype: 'Receipt' }, final_ledger, final_vtype: 'Receipt', ...more });
  eq('verdicts', [S('A', 'A'), S('A', 'B'), S(null, 'B'), S('A', null), S('A + B', 'B + A'), S('A', 'A', { final_vtype: 'Contra' })].map(verdict), ['right', 'wrong', 'blank', 'waiting', 'right', 'wrong']);
  const b = scoreboard([S('A', 'A'), S('A', 'B', { exported_by: 'already in Tally' }), S(null, 'B')]);
  eq('scoreboard', [b.right, b.wrong, b.blank, b.own, b.misses.length], [1, 1, 1, { right: 0, wrong: 1 }, 1]);
  const base = { id: 'g', txn_date: '2026-12-19', line_no: 1, description: 'NEFT A LTD', utr: null, counterparty: null, deposit: 300, withdrawal: 0, balance: 0, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null };
  const kn = new Set(['A Ltd', 'B Ltd']), rule = [{ id: 'r', match_text: 'A LTD', direction: 'in' as const, ledger: 'A Ltd', voucher_type: null }];
  eq('suggestion from a rule', suggestionOf(resolve([base], rule, [], () => null, kn)[0]), { ledger: 'A Ltd', source: 'rule', rule: 'A LTD', vtype: 'Bank Receipt' });
  const sp = (n: string) => suggestionOf(resolve([base], [], [{ date: '2026-12-19', amount: 100, particulars: 'A Ltd' }, { date: '2026-12-19', amount: 200, particulars: n }], () => null, kn)[0]);
  eq('split suggestion: all parts known, or blank', [sp('B Ltd').ledger, sp('Nobody').ledger], ['A Ltd + B Ltd', null]);
}

{ // Second opinions (hints.ts) and how the page uses them
  const P = (date: string, dir: 'in' | 'out', description: string, amount: number, ...ledgers: string[]) => ({ date, dir, description, amount, ledgers });
  const L = (description: string, amt: number, more = {}) => ({ id: 'x', txn_date: '2026-12-10', line_no: 1, description, utr: null, counterparty: null, deposit: amt > 0 ? amt : 0, withdrawal: amt < 0 ? -amt : 0, balance: 0, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null, ...more });
  const G = 'IMPS/GOOGLEINDIADIGITALSERVICESPRIVATELIMITEDNODA/XXX2063/RRN:1/AXIS BANK', kn = ['SINGX PVT LTD', 'Kesar Mewa', 'Magesh Salary', 'Bonus Paid', 'Walk-in', 'Zed Traders', 'Security Deposit - Zed Traders'];
  const sales = [{ number: '1', date: '2026-12-01', party: 'SINGX PVT LTD', total: 87397 }];
  const h = hinter([P('2026-11-01', 'out', 'IMPS/NA/XX1/RRN:1/2/CANARA BANK/MAGESH R/Salary', 100, 'Magesh Salary'), ...Array.from({ length: 25 }, (_, i) => P('2026-11-02', 'in', G, 10 + i, 'Walk-in'))], kn, sales);
  eq('invoice less TDS + name', [h(L('NEFT Cr-X-SINGX CROSS BORDER-Y-1', 79990))?.kind, h(L('NEFT Cr-X-SINGX CROSS BORDER-Y-1', 79990))?.ledger], ['invoice', 'SINGX PVT LTD']);
  eq('invoice amount, other name: nothing', h(L('NEFT Cr-X-ACME WIDGETS-Y-1', 87397)), null);
  const paid = hinter([P('2026-12-05', 'in', 'NEFT Cr-X-SINGX CROSS BORDER-Y-1', 87397, 'SINGX PVT LTD')], kn, sales);
  eq('invoice already paid is not open', paid(L('NEFT Cr-X-SINGX CROSS BORDER-Y-1', 87397))?.kind, 'payee');
  eq('no payer name: the usual ledger', [h(L(G, 5))?.kind, h(L(G, 5))?.ledger], ['usual', 'Walk-in']);
  eq('paid before', h(L('IMPS/NA/XX1/RRN:9/2/CANARA BANK/MAGESH R/Salary', -5))?.ledger, 'Magesh Salary');
  eq('bonus to a salaried person is not assumed', [h(L('IMPS/NA/XX1/RRN:9/2/CANARA BANK/MAGESH R/Bonus', -5))?.ledger, h(L('IMPS/NA/XX1/RRN:9/2/CANARA BANK/MAGESH R/Bonus', -5))?.choices], [null, ['Magesh Salary']]);
  eq('two ledgers of that name: both offered', h(L('IMPS/NA/XX1/RRN:9/2/CANARA BANK/ZED TRADERS/x', -5))?.choices, ['Zed Traders', 'Security Deposit - Zed Traders']);
  const rule = [{ id: 'r', match_text: 'MAGESH R', direction: 'any' as const, ledger: 'Magesh Salary', voucher_type: null }], known = new Set(kn);
  const go = (l: any, rules: any[] = [], sheet: any[] = []) => { const r = resolve([l], rules, sheet, () => null, known)[0]; return [r.useLedger, r.source, r.offer?.ledger || null, r.choices.length]; };
  eq('rule + unexplained bonus: he picks', go(L('IMPS/NA/MAGESH R/Bonus', -5), rule), [null, null, null, 1]);
  eq('rule, plain salary: filled', go(L('IMPS/NA/MAGESH R/Salary', -5), rule), ['Magesh Salary', 'rule', null, 0]);
  const inv = { kind: 'invoice', ledger: 'SINGX PVT LTD', why: 'amount fits invoice 1' }, us = { kind: 'usual', ledger: 'Walk-in', why: 'x' };
  eq('invoice fills the line', go(L('NEFT', 5, { hint: inv })), ['SINGX PVT LTD', 'invoice', null, 0]);
  eq('invoice against a rule: he picks', go(L('MAGESH R', 5, { hint: inv }), rule), [null, null, null, 2]);
  eq('the rest is only offered, never used', go(L(G, 5, { hint: us })), [null, null, 'Walk-in', 0]);
  eq('the bank sheet goes first', go(L(G, 5, { hint: us }), [], [{ date: '2026-12-10', amount: 5, particulars: 'Kesar Mewa' }]), ['Kesar Mewa', 'sheet', null, 0]);
  eq('a ledger Tally dropped is not offered', go(L(G, 5, { hint: { ...us, ledger: 'Gone' } })), [null, null, null, 0]);
}

// Posting one voucher
{
  const v: Voucher = { date: '2026-12-27', vtype: 'Bank Receipt', number: '1', narration: 'A & B <x> "q"', dir: 'in', amount: 100.1, parts: [{ ledger: 'P & Q', amount: 60.05 }, { ledger: 'R', amount: 40.05 }] };
  const x = voucherImport('CO & SON', 'Bank', v, 'id1'), sums = [...x.matchAll(/<AMOUNT>(.*?)</g)].map(m => Number(m[1]));
  eq('post: one voucher, created', [(x.match(/<VOUCHER /g) || []).length, x.includes('ACTION="Create"'), /Alter|Delete|Cancel/.test(x)], [1, true, false]);
  eq('post: receipt credits the party, debits the bank', sums, [60.05, 40.05, -100.1]);
  eq('post: names escaped', x.includes('<LEDGERNAME>P &amp; Q</LEDGERNAME>') && x.includes('<SVCURRENTCOMPANY>CO &amp; SON<'), true);
  eq('post: payment the other way', [...voucherImport('C', 'Bank', { ...v, dir: 'out' }, 'i').matchAll(/<AMOUNT>(.*?)</g)].map(m => Number(m[1])), [-60.05, -40.05, 100.1]);
  for (const [w, bad] of [['parts do not add up', { ...v, amount: 100 }], ['bank on both sides', { ...v, parts: [{ ledger: 'Bank', amount: 100.1 }] }], ['no parts', { ...v, parts: [] }], ['bad date', { ...v, date: '27-12-2026' }]] as [string, Voucher][]) { let m = ''; try { voucherImport('C', 'Bank', bad, 'i'); } catch { m = 'refused'; } eq('post refused: ' + w, m, 'refused'); }
  eq('answers', ['<CREATED>1</CREATED><ERRORS>0</ERRORS>', '<CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>No &amp; no</LINEERROR>', '<CREATED>0</CREATED><EXCEPTIONS>1</EXCEPTIONS>'].map(a => importAnswer(`<RESPONSE>${a}</RESPONSE>`).error), [null, 'No & no', 'Tally listed it under import exceptions']);
  const e = { guid: 'g', date: v.date, vtype: v.vtype, number: '7', narration: v.narration, cancelled: false, amountIn: 100.1, amountOut: 0, ledgers: [{ ledger: 'R', amount: 40.05 }, { ledger: 'P & Q', amount: 60.05 }] };
  eq('read back: same', [findPosted(v, [e], []).length, voucherDiff(v, e)], [1, []]);
  eq('read back: was there before / cancelled / other amount', [findPosted(v, [e], ['g']).length, findPosted(v, [{ ...e, cancelled: true }], []).length, findPosted(v, [{ ...e, amountIn: 100 }], []).length], [0, 0, 0]);
  eq('own reference or not', ['IMPS/NA/X/RRN:635865170353/76', 'NEFT Cr-HDFC0000240-A B-FTG-HDFCH01477302251', 'UPI/672637854858/From:x@y', 'EMI_ALN000502000124_FIND THEGAP', '115063600001082/891421055 UPI Collection Settlement/THE STUBBORNBA/CBS PAYABLE ACC', 'CASH DEP-SELF'].map(paymentRef), ['635865170353', 'HDFCH01477302251', '672637854858', null, null, null]);
  eq('read back: differences named', voucherDiff(v, { ...e, date: '2026-12-28', vtype: 'Journal' }), ['date 2026-12-28', 'voucher type Journal']);
}

if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
console.log('\nall Tally XML tests passed');
