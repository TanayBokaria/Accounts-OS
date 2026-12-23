// KYC checklists: firm type, file names, folder matching, emails.
import { CHECKLIST, checklist, contactOk, guessDoc, guessFirmType, matchFolder, requestEmail } from '../src/lib/kyc';
let fail = 0; const eq = (w: string, g: unknown, x: unknown) => { const ok = JSON.stringify(g) === JSON.stringify(x); if (!ok) { fail++; console.log(`FAIL ${w}\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(x)}`); } else console.log(`ok   ${w}`); };
eq('type from name or GSTIN', [guessFirmType('Tri-Bee Software Solutions LLP', null), guessFirmType('ZUBCON PVT LTD', null), guessFirmType('INTERIORISE', '33AAHFI7637N1ZW'), guessFirmType('I SOL', '33CSAPS1613M1ZR'), guessFirmType('K network - Ganesan', null)], ['partnership', 'private', 'partnership', 'proprietorship', null]);
const names: [string, string | null][] = [['GST REGISTRAION.pdf', 'gst'], ['CHQ COPY.pdf', 'bank'], ['TAN_88305922065561_signed.pdf', 'tan'], ['PAN CARD OF VEER MARITIME.pdf', 'pan'], ['Veer Maritime Pvt. Ltd. - Company Overview.pdf', 'writeup'], ['AOA.pdf', 'aoa'], ['MOA.pdf', 'moa'],
  ['CERTIFICATE INCORPORATION.pdf', 'incorporation'], ['Adonmo_Agreement.pdf', 'agreement'], ['INC-33_12_12_2026_signed.pdf.pdf', 'moa'], ['INC-34_AOA.pdf.pdf', 'aoa'], ['EAadhaar_gk_unlocked.pdf', 'people'], ['SPICE + Part B_Approval Letter_AC8357812_11 Dec 2026 (1).pdf', 'incorporation'],
  ['SPICE + Part B_DIN Approval Letter_AC8357812.pdf', null], ['Nexotok_Short_Business_Introduction_Letterhead.pdf', 'writeup'], ['Screenshot_20261223_111609.jpg', null], ['ESIC.pdf', null]];
eq('real file names', names.map(([n]) => guessDoc(n, 'private')), names.map(([, k]) => k));
eq('Aadhaar of a proprietor', guessDoc('Aadhaar-Abbas.pdf', 'proprietorship'), 'aadhaar');
const c = checklist('private', [{ doc_key: 'pan' }, { doc_key: 'people' }], { tan: 'na' }, false), st = (k: string) => c.find(d => d.key === k)!.state;
eq('states', [st('pan'), st('people'), st('tan'), st('gst'), st('contact')], ['have', 'part', 'na', 'missing', 'missing']);
eq('people complete once ticked', checklist('private', [{ doc_key: 'people' }], { people: 'done' }, true).find(d => d.key === 'people')!.state, 'have');
eq('contact', [contactOk({ contact: 'John — +91 98192 84442', emails_to: ['a@b.c'] }), contactOk({ contact: 'John', emails_to: ['a@b.c'] })], [true, false]);
const F = ['Zedcon International pvt ltd', 'Veer maritime', 'IAYEZ', 'Ava'].map(name => ({ name })), m = (n: string) => { const r = matchFolder([n], F); return [r.same.map(x => x.name), r.near.map(x => x.name)]; };
eq('same name but for Pvt Ltd', m('ZEDCON INTERNATIONAL PRIVATE LIMITED'), [['Zedcon International pvt ltd'], []]);
eq('close name: ask', m('Veer Maritime Shipping Pvt Ltd'), [[], ['Veer maritime']]);
eq('no match: new folder', m('NEXOTOK PRIVATE LIMITED'), [[], []]);
const mail = requestEmail('private', true, CHECKLIST.private);
eq('email never asks for the agreement', [/agreement/i.test(mail.body), /11\) Brief/.test(mail.body)], [false, true]);
eq('every type has a contact, bank and agreement line', Object.values(CHECKLIST).every(l => ['contact', 'bank', 'agreement'].every(k => l.some(d => d.key === k))), true);
if (fail) { console.log(`${fail} failed`); process.exit(1); } console.log('all KYC tests passed');
