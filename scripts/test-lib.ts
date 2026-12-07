import fs from 'fs';
import { amountInWords, gstinValid, inr, computeTax, fyOf } from '../src/lib/money';
import { buildDraft, Entity, Member, BillingItem } from '../src/lib/billing';
import { renderPdf } from '../src/lib/pdf';

const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error('FAIL', m, a, '!=', b); process.exitCode = 1; } else console.log('ok ', m); };

// Wording copied from Dinesh's December invoices
eq(amountInWords(82600), 'Rupees eighty two thousand six hundred only', 'words 82600');
eq(amountInWords(33040), 'Rupees thirty three thousand and forty only', 'words 33040');
eq(amountInWords(10620), 'Rupees ten thousand six hundred and twenty only', 'words 10620');
eq(amountInWords(11800), 'Rupees eleven thousand eight hundred only', 'words 11800');
eq(amountInWords(47200), 'Rupees forty seven thousand two hundred only', 'words 47200');
eq(amountInWords(8260), 'Rupees eight thousand two hundred and sixty only', 'words 8260');
eq(amountInWords(112100), 'Rupees one lakh twelve thousand one hundred only', 'words 1.12 lakh');
eq(inr(1234567), '12,34,567', 'inr grouping');
eq(gstinValid('27ABACS5480J1Z1'), true, 'gstin SingX');
eq(gstinValid('33AAGFF2458K1ZD'), true, 'gstin FTG');
eq(gstinValid('33AAGFF2458K1ZE'), false, 'gstin bad check digit');
eq(computeTax(15050, '33', '33'), { tax_type: 'intra', taxable: 15050, cgst: 1355, sgst: 1355, igst: 0, total: 17760 }, 'half-rupee rounds up');
eq(fyOf('2027-01-01'), '26-27', 'fy jan'); eq(fyOf('2027-04-01'), '27-28', 'fy apr');

const entity: Entity = { id: 'e', code: 'FTG', name: 'FIND THE GAP', address: 'I-13, 1st Main Road, I - Block, Anna Nagar East, Chennai - 600 102.', gstin: '33AAGFF2458K1ZD', state_code: '33', fssai: '22421536000157', phone: '044-42104481 / 42174481', bank_name: 'YES Bank', bank_account: '000563700001108', bank_ifsc: 'YESB0000005', account_name: 'Find The Gap', gpay: '9884277242', signatory: 'Tanay Bokaria', sac: '997212', invoice_prefix: 'FTG', invoice_title: 'INVOICE', show_place_of_supply: true, payment_terms: 'Immediate payment against our Invoice', payment_note: 'Please share the UTR number once the payment has been made.', sender_email: 'ftgaccounts@intermode.in', always_cc: ['tanay@findthegap.in'], email_subject: '', email_body: '' };
const singx: Member = { id: 's', entity_id: 'e', name: 'SingX Cross Border Solutions Pvt Ltd', short_name: 'SingX', address_lines: ['No.A-2/602, Prestige Panorama,', 'Keshav Nagar, Mundhwa, Pune,', 'Maharashtra – 411 030.'], gstin: '27ABACS5480J1Z1', state_code: '27', emails_to: ['harshad.tongale@singx.co'], emails_cc: [], contact: null, deducts_tds: true, bank_names: [], billing_cycle: 'calendar', anchor_day: null, status: 'active', start_date: null, end_date: null, notes: null };
const items: BillingItem[] = [
  { id: '1', member_id: 's', description: 'Antispot Coworking Membership - private cabin  seats  for the month of {period}', rate: 6350, qty: 10, effective_from: '2026-04-01', effective_to: '2026-11-30', sort: 1, source: null },
  { id: '2', member_id: 's', description: 'Antispot Coworking Membership - private cabin  seats  for the month of {period}', rate: 7000, qty: 10, effective_from: '2026-12-01', effective_to: null, sort: 1, source: 'Tanay email 5 Oct 2026' },
];
const d = buildDraft(entity, singx, items, '2026-12-01', '2026-12-01', { taxable: 63500, total: 74930, lines: [{ description: '', rate: 6350, qty: 10 }] })!;
eq([d.taxable, d.igst, d.total, d.tax_type], [70000, 12600, 82600, 'inter'], 'SingX Dec draft = agreed rate');
console.log('   flags:', d.flags.map(f => f.text).join(' | '));

// Outsource Pro: 2 seats + 1 more from 22 Dec
const op: Member = { ...singx, id: 'o', name: 'OUTSOURCE PRO INDIA PVT LTD,', state_code: '03', gstin: '03AADCO8144K1ZD' };
const opItems: BillingItem[] = [
  { id: 'a', member_id: 'o', description: 'Antispot Coworking Membership - private cabin seats for the month of {period}', rate: 7000, qty: 2, effective_from: '2026-06-01', effective_to: null, sort: 1, source: null },
  { id: 'b', member_id: 'o', description: 'Antispot Coworking Membership - additional seat for the month of {period}', rate: 7000, qty: 1, effective_from: '2026-12-22', effective_to: null, sort: 2, source: 'Divya email 7 Dec' },
];
const od = buildDraft(entity, op, opItems, '2026-12-01', '2026-12-01', null)!;
eq(od.lines.map(l => l.amount), [14000, 2258], 'part month seat 10/31 days');

(async () => {
  fs.mkdirSync('/tmp/claude-0/-home-claude/1fdbb159-7917-543f-91ff-3a4899370af0/scratchpad/pdf', { recursive: true });
  const out = '/tmp/claude-0/-home-claude/1fdbb159-7917-543f-91ff-3a4899370af0/scratchpad/pdf/';
  fs.writeFileSync(out + 'singx.pdf', await renderPdf(entity, { kind: 'invoice', number: 'FTG/326/26-27', date: '2026-12-01', ...d }));
  const adonmo: Member = { ...singx, id: 'ad', name: 'ADONMO PRIVATE LIMITED', address_lines: ['No: 31/63, 1st floor,', 'Valluvar Salai, Arumbakkam,', 'Chennai-600106.'], gstin: '33AAOCA5720E1ZY', state_code: '33' };
  const ad = buildDraft(entity, adonmo, [{ id: 'x', member_id: 'ad', description: 'Antispot Coworking Membership - Private cabin (8 Seater) for the month of {period}', rate: 80000, qty: 1, effective_from: '2026-04-01', effective_to: null, sort: 1, source: null }], '2026-12-01', '2026-12-01', null)!;
  fs.writeFileSync(out + 'adonmo.pdf', await renderPdf(entity, { kind: 'invoice', number: 'FTG/328/26-27', date: '2026-12-01', ...ad }));
  fs.writeFileSync(out + 'outsource-draft.pdf', await renderPdf(entity, { kind: 'invoice', number: 'DRAFT', date: '2026-12-01', ...od, draft: true }));
  console.log('pdfs written');
})();
