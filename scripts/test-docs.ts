// Sales and purchase vouchers, bill drafts and the "routine" test. No database.
import { docDiff, docImport, findDoc, findPostedDoc, beforeDocs, parseDocs, saleVoucher, checkDoc, type DocVoucher } from '../src/lib/tallydoc';
import { cleanFacts, draftBill, partyDue, taxLedger, vendorLedger, type Past } from '../src/lib/bills';
import { routineIds } from '../src/lib/routine';
import type { Resolved, Rule } from '../src/lib/tally';
let fail = 0;
const eq = (w: string, g: unknown, x: unknown) => { const ok = JSON.stringify(g) === JSON.stringify(x); if (!ok) fail++; console.log(ok ? `ok   ${w}` : `FAIL ${w}\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(x)}`); };
const cfg = { vtype: 'Sales', income: 'Rent', incomeFor: [{ match: 'day pass', ledger: 'Day Pass - Rental' }], cgst: 'C9', sgst: 'S9', igst: 'I18', round: 'ROUNDING OFF', billwise: true };
const inv = (x = {}) => ({ number: 'FTG/327/26-27', date: '2026-12-22', period: 'Dec-2026', taxable: 16258, cgst: 0, sgst: 0, igst: 2926, total: 19185, description: 'Seats & desk', gstin: null, state: null, ...x });
const v = saleVoucher(cfg, inv(), 'A & B Pvt');
eq('invoice with a rupee of rounding', v.rows, [{ ledger: 'Rent', amount: 16258, dr: false }, { ledger: 'I18', amount: 2926, dr: false }, { ledger: 'ROUNDING OFF', amount: 1, dr: false }]);
eq('balances', checkDoc(v), null);
eq('rounded down', saleVoucher(cfg, inv({ total: 19183 }), 'P').rows[2], { ledger: 'ROUNDING OFF', amount: 1, dr: true });
eq('day pass goes to its own ledger', saleVoucher(cfg, inv({ description: 'Day Pass 21 Dec' }), 'P').rows[0].ledger, 'Day Pass - Rental');
const xml = docImport('FIND THE GAP', v, 'id1');
eq('one voucher, created, nothing else', [(xml.match(/<VOUCHER[ >]/g) || []).length, (xml.match(/ACTION="/g) || []).length, /ACTION="Create"/.test(xml), /<(LEDGER|GROUP|VOUCHERTYPE|COMPANY|STOCKITEM)[ >]/i.test(xml)], [1, 1, true, false]);
const net = [...xml.replace(/<BILLALLOCATIONS\.LIST>.*?<\/BILLALLOCATIONS\.LIST>/g, '').matchAll(/<AMOUNT>(.*?)</g)].reduce((t, m) => t + Math.round(Number(m[1]) * 100), 0);
eq('XML adds up to zero', net, 0);
eq('injection stays text', /ACTION="Delete"/.test(docImport('X', { ...v, narration: '"><VOUCHER ACTION="Delete">' }, 'i')), false);
const back = (n: string, vv: DocVoucher, guid = 'g1', num = vv.number || '55') => `<ENVELOPE><COLLECTION>${docImport('X', vv, guid).match(/<VOUCHER [\s\S]*<\/VOUCHER>/)![0].replace(/<VOUCHERNUMBER>.*?<\/VOUCHERNUMBER>/, '').replace('<NARRATION>', `<GUID>${guid}</GUID><VOUCHERNUMBER>${num}</VOUCHERNUMBER><NARRATION>`)}</COLLECTION></ENVELOPE>`;
const got = parseDocs(back('', v));
eq('read back the same', docDiff(v, got[0]), []);
eq('found by number', findDoc(v, got).same?.guid, 'g1');
eq('another number is another invoice', findDoc({ ...v, number: 'FTG/328/26-27' }, got).same, null);
eq('posted one told from the old', findPostedDoc(v, got, beforeDocs(v, got)).length, 0);
eq('different ledger is seen', docDiff({ ...v, rows: [{ ...v.rows[0], ledger: 'Other' }, ...v.rows.slice(1)] }, got[0]), ['Tally has Cr Rent 16258.00 instead of Cr Other 16258.00']);
let threw = ''; try { parseDocs('garbage'); } catch (e) { threw = (e as Error).message; } eq('an unreadable answer is not "nothing there"', threw, 'Tally sent an answer that could not be read');

// Bills
const L = ['Input CGST @ 9%', 'Input SGST @ 9%', 'Input IGST @ 18%', 'INPUT CGST@ 2.5%', 'INPUT SGST@ 2.5%', 'Input CGST @ 9% -Ineligible', 'Input SGST @ 9% -Ineligible', 'Output CGST @ 9%', 'Repairs', 'Tds on Contract - Company', 'ROUNDING OFF', 'Cool Air Services Pvt Ltd', 'Coolair Traders'];
eq('tax ledger', [taxLedger(L, 'CGST', 9, false), taxLedger(L, 'SGST', 2.5, false), taxLedger(L, 'CGST', 9, true), taxLedger(L, 'IGST', 12, false)], ['Input CGST @ 9%', 'INPUT SGST@ 2.5%', 'Input CGST @ 9% -Ineligible', null]);
const f = cleanFacts({ kind: 'Tax Invoice', vendor: 'COOL AIR SERVICES PVT. LTD.', vendor_gstin: '', bill_no: 'CA/101', bill_date: '2026-12-20', what: 'AC service December', taxable: '10,000.40', taxes: [{ rate: 18, cgst: 900.04, sgst: 900.04, igst: 0 }], other: 0, total: 11800 });
const vend = vendorLedger(f, ['Cool Air Services Pvt Ltd', 'Coolair Traders'], null);
eq('vendor by name', vend, { ledger: 'Cool Air Services Pvt Ltd', note: null });
const past: Past[] = [{ vdate: '2026-11-20', vtype: 'Journal', party: 'Cool Air Services Pvt Ltd', narration: '', reference: 'CA/90', rows: [{ ledger: 'Repairs', amount: 10000, dr: true }, { ledger: 'Input CGST @ 9%', amount: 900, dr: true }, { ledger: 'Input SGST @ 9%', amount: 900, dr: true }, { ledger: 'Cool Air Services Pvt Ltd', amount: 11800, dr: false }] },
  { vdate: '2026-11-21', vtype: 'Journal', party: 'Cool Air Services Pvt Ltd', narration: 'TDS', reference: null, number: 'CA/90 TDS', rows: [{ ledger: 'Cool Air Services Pvt Ltd', amount: 200, dr: true }, { ledger: 'Tds on Contract - Company', amount: 200, dr: false }] }];
const o = { party: vend.ledger, partyNote: vend.note, past, ledgers: L, vtype: 'Purchase', round: 'ROUNDING OFF', ownGstin: null, today: '2026-12-29' };
const d = draftBill(f, o);
eq('booked like last time, rounding included, TDS left out', d.rows, [{ ledger: 'Repairs', amount: 10000.4, dr: true }, { ledger: 'Input CGST @ 9%', amount: 900.04, dr: true }, { ledger: 'Input SGST @ 9%', amount: 900.04, dr: true }, { ledger: 'ROUNDING OFF', amount: 0.48, dr: false }]);
eq('vendor is owed the bill total', [partyDue(d.rows), d.vtype], [11800, 'Journal']);
eq('told about the TDS entry', d.notes.some(n => /^TDS was deducted.*21-11-2026/.test(n.text)), true);
eq('no warnings when it all fits', d.notes.filter(n => n.level === 'warn'), []);
const nw = draftBill(f, { ...o, past: [] });
eq('new vendor: expense left blank, and said so', [nw.rows[0].ledger, /First bill/.test(nw.notes[0].text)], ['', true]);
eq('figures that do not add up', draftBill({ ...f, total: 12800 }, o).notes.some(n => /don't add up: ₹999\.52/.test(n.text)), true);
eq('round-off read as a charge', cleanFacts({ other: 0.2 }).other, 0);
eq('proforma', draftBill({ ...f, kind: 'proforma invoice' }, o).notes[0].text, "This looks like a proforma invoice, not a tax invoice. Don't book it as a bill");
const pv: DocVoucher = { doc: 'purchase', date: '2026-12-20', vtype: 'Journal', number: 'CA/101', reference: 'CA/101', refDate: '2026-12-20', narration: 'AC, Bill CA/101', party: 'Cool Air Services Pvt Ltd', partyAmount: 11800, rows: d.rows, billRef: null };
const pb = parseDocs(back('', pv, 'p1'));
eq('bill found by its number', findDoc(pv, pb).same?.guid, 'p1');
eq('his own way: bill number as voucher number', [/<VOUCHERNUMBER>CA\/101</.test(docImport('X', pv, 'i')), /<REFERENCE>/.test(docImport('X', pv, 'i'))], [true, false]);
eq('same amount, other bill: asks', [findDoc({ ...pv, reference: 'CA/102' }, pb).same, findDoc({ ...pv, reference: 'CA/102' }, pb).like?.guid], [null, 'p1']);
eq('a payment to the vendor is not the bill', findDoc(pv, [{ ...pb[0], number: '9', reference: null, narration: 'Bill CA/101 paid', rows: [{ ledger: pv.party, amount: 11800, dr: true }] }]), { same: null, like: null });

// Routine
const rule: Rule[] = [{ id: 'r', match_text: 'RAZORPAY', direction: 'in', ledger: 'Razorpay', voucher_type: null }];
const line = (x = {}) => ({ id: 'a', txn_date: '2026-12-28', description: 'NEFT RAZORPAY PAYMENTS', deposit: 5000, withdrawal: 0, useLedger: 'Razorpay', source: 'rule', vtype: 'Receipt', warn: null, split: null, offer: null, choices: [], exported_at: null, ...x }) as unknown as Resolved;
const p = (led = 'Razorpay', amt = 5000, x = {}) => ({ narration: 'NEFT RAZORPAY PAYMENTS 1', vtype: 'Receipt', amount_in: amt, amount_out: 0, ledgers: [{ ledger: led, amount: amt }], cancelled: false, ...x });
const r = (l: Resolved, past: ReturnType<typeof p>[]) => routineIds([l], rule, past).size;
eq('routine', [r(line(), [p(), p(), p()]), r(line(), [p(), p()]), r(line(), [p(), p(), p('Other')]), r(line({ deposit: 9000 }), [p(), p(), p()]), r(line({ source: 'manual' }), [p(), p(), p()]), r(line({ source: 'sheet' }), [p(), p(), p()]), r(line({ warn: 'x' }), [p(), p(), p()]), r(line({ description: 'IMPS GOOGLEINDIADIGITAL RAZORPAY' }), [p(), p(), p()])], [1, 0, 0, 0, 0, 0, 0, 0]);
console.log(fail ? `\n${fail} failed` : '\nall passed'); process.exit(fail ? 1 : 0);
