// Tally XML: requests stay read-only, and answers in the shapes TallyPrime sends parse correctly.
import { amount, balancesRequest, companiesRequest, esc, ledgersRequest, matchCompany, parseCompanies, parseLedgers, tallyError, unesc } from '../src/lib/tallyxml';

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

if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
console.log('\nall Tally XML tests passed');
