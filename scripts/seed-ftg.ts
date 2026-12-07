// One-time import: Find The Gap's members and December 2026 invoices (FTG/306–339),
// taken from Dinesh's two AutoCrat sheets and the hand-made PDFs he emailed.
// Run: npx tsx scripts/seed-ftg.ts > seed.sql   (then run the SQL once)
import { amountInWords, computeTax } from '../src/lib/money';

type M = {
  inv: number; name: string; short?: string; addr: string[]; gstin?: string; state?: string;
  lines: [string, number, number][];            // description ('{period}' = month), rate, qty
  to: string[]; cc?: string[]; tds?: boolean; date?: string; note?: string;
};

const STD = 'Antispot Coworking Membership - private cabin seats for the month of {period}';
const d = (s: string) => `Antispot Coworking Membership - ${s} for the month of {period}`;

const members: M[] = [
  { inv: 306, name: 'K network - Ganesan', short: 'k network', addr: ['New No. 5, MottaiGarden', '4th Lane, Old Washermenpet,', 'Chennai - 600021'], lines: [[STD, 7000, 1]], to: ['gane.work@gmail.com'] },
  { inv: 307, name: '88ACADEMICS (INDIA) PRIVATE LIMITED', short: '88Academics', addr: ['28, Plot nos. 592 & 593, Second main road,', 'Ashtalakshmi nagar, Alapakkam,', 'Chennai - 600116'], lines: [[STD, 6500, 4]], to: ['aruldoss@vglearningdestination.com'] },
  { inv: 308, name: 'Southshade Associates', short: 'Southshade', addr: ['I-13, 1st Main Rd, R.V. Nagar, Block I,', 'Anna Nagar East,', 'Chennai – 600 102'], lines: [[STD, 7000, 1]], to: ['aliya.singh5050@gmail.com'], cc: ['southshadeassociatesprivatelim@gmail.com'] },
  { inv: 309, name: 'INTERIORISE', addr: ['No A6, SIDCO INDUSTRIAL ESTATE,', 'KKD NAGAR,', 'CHENNAI - 600 118'], gstin: '33AAHFI7637N1ZW', lines: [[STD, 8000, 1]], to: ['lakshitha@lakshids.in', 'bhavik@interiorise.in'] },
  { inv: 310, name: 'Illum Strategic Partners LLP - Ashish', short: 'Illum', addr: ['Ground Floor, No.110, Prakash Presidium', 'Nungambakkam High Road,', 'Nungambakkam, chennai'], gstin: '33AAHFI1084M1Z9', lines: [[STD, 7500, 1]], to: ['Ashish@illumpartners.com'] },
  { inv: 311, name: 'Atelier 101', addr: ['No:7,P.A Street,', 'Mackies Garden, Thousand Light,', 'Chennai - 600 006.'], gstin: '33ABNFA3579J1Z3', lines: [[STD, 7000, 4]], to: ['mail@atelier101.in'] },
  { inv: 312, name: 'Maharshi Tech Solutions India Pvt Ltd', short: 'Maharshi', addr: ['I-13, Block-1, R.V. Nagar, First Main Road,', 'Anna Nagar East,', 'Chennai- 600 102.'], gstin: '33AAOCM7680F1Z5', lines: [[STD, 9000, 1]], to: ['in-accounts@maricisolutions.com'], cc: ['Irin.Jeyasheela@maricisolutions.com', 'nisha.priyadharshini@maricisolutions.com'], tds: true },
  { inv: 313, name: 'V. PUGAZHENTHI', addr: ['No.11/2, 15th Street,', 'Jainagar, Arumbakkam,', 'Chennai'], gstin: '33AOFPP0715A1ZN', lines: [[STD, 10000, 1]], to: ['v.pugazhenthi@gmail.com'] },
  { inv: 314, name: 'Auger Engineers - Magesh', short: 'Auger', addr: ['1 & 1A, UR Nagar Extn,', 'Anna Nagar West Extension,', 'Chennai - 600050'], gstin: '33CQOPM8010L1ZK', lines: [[STD, 8000, 2], [d("manager's cabin"), 20000, 1]], to: ['augerengineers@gmail.com'] },
  { inv: 315, name: 'A R Machineries Impex', short: 'AR Machineries', addr: ['No:36/4, Sanganoor Village,', 'Sanganoor,', 'Coimbatore - 641027.'], gstin: '33CFWPP2535L1ZU', lines: [[STD, 8750, 2]], to: ['abbasmh1975@gmail.com'], cc: ['sharbinatewatt@gmail.com', 'kulrojjamal.r@gmail.com'] },
  { inv: 316, name: 'I SOL', addr: ['51, Konnur high road,', 'Ayanavaram,', 'Chennai – 600 023'], gstin: '33CSAPS1613M1ZR', lines: [[STD, 7000, 1]], to: ['smillath@gmail.com'] },
  { inv: 317, name: 'Tri-Bee Software Solutions LLP', short: 'Tri-Bee', addr: ['New No.37, Old No.48/2, Paddy Field Road,', 'Perambur,', 'Chennai - 600 011.'], gstin: '33AAQFT9753K1ZD', lines: [[STD, 6500, 3]], to: ['admin@tri-bee.in'] },
  { inv: 318, name: 'Eastmount Software Solutions Private Limited', short: 'Eastmount', addr: ['73B salathiamman kovil Street ,', 'vallioor,', 'Tirunelveli - 627117'], gstin: '33AAHCE2226Q1ZH', lines: [[STD, 8000, 1]], to: ['prabhakarannarayanan02@gmail.com'] },
  { inv: 319, name: 'ANNAI GOLDEN BUILDERS PRIVATE LIMITED', short: 'Annai Golden', addr: ['44B, T.RAMASAMY STREET,', 'THOOTHUKKUDI,', 'TAMIL NADU – 628002.'], gstin: '33AATCA4866C1ZK', lines: [[STD, 7000, 1]], to: ['admin@annaigoldenbuilders.in'] },
  { inv: 320, name: 'Crystalline Capserve Private Limited', short: 'Crystalline', addr: ['No 12 Kasilingam street, Ayappa Nagar,', 'Ayappakkam, Ambattur,', 'Chennai - 77'], gstin: '33AALCC1099F1ZP', lines: [[STD, 10000, 1], [d('Private cabin'), 26000, 1]], to: ['Shiyamsundar@crystallinecap.in', 'Info@crystallinecap.in'] },
  { inv: 321, name: 'Enerphi', addr: ['62-A, Guruvappa Street,', 'Chinthadripet,', 'Chennai - 600 002.'], gstin: '33AAKFE0588K1Z7', lines: [[STD, 8000, 5]], to: ['rohan@enerphiglobal.com'] },
  { inv: 322, name: 'Sampath P', addr: ['G2, 18th street,', 'Anna Nagar East,', 'Chennai - 600102.'], lines: [[STD, 8000, 1]], to: ['psampath100@gmail.com'] },
  { inv: 323, name: 'Baseraa83 Concepts & Designs Global', short: 'Baseraa83 (Vaibhav Agarwal)', addr: ['I-13, 1st Main Road,', 'Anna Nagar East,', 'Chennai - 600102.'], gstin: '33ACQPV4716Q1ZP', lines: [[STD, 7000, 1]], to: ['ar.vaibhavagarwal@gmail.com'] },
  { inv: 324, name: 'Iayez - Murali', short: 'Iayez', addr: ['H-1/3:1, PANCHDEEP CHS, SECTOR 29,', 'Vashi,', 'NAVI MUMBAI 400703'], gstin: '27AAKFI5787Q1Z9', lines: [[STD, 6500, 2]], to: ['Nisha.indianiayez@gmail.com'] },
  { inv: 325, name: 'SM Global Marine Pvt Ltd', short: 'SM Global (Kannan)', addr: ['12-10-587/35/2, Medi Bavi', 'Secunderabad,', 'Telangana - 500 361.'], state: '36', lines: [[STD, 7000, 2]], to: ['Kannanecensit@gmail.com'] },
  { inv: 326, name: 'SingX Cross Border Solutions Pvt Ltd', short: 'SingX', addr: ['No.A-2/602, Prestige Panorama,', 'Keshav Nagar, Mundhwa, Pune,', 'Maharashtra – 411 030.'], gstin: '27ABACS5480J1Z1', lines: [[STD, 7000, 10]], to: ['harshad.tongale@singx.co'], tds: true, note: 'Rate revised 6,350 → 7,000 + GST per seat from 1 Dec 2026 (Tanay email to Arun, 5 Oct 2026). Car park 3,000 + GST if taken.' },
  { inv: 327, name: 'OUTSOURCE PRO INDIA PVT LTD,', short: 'Outsource Pro', addr: ['3rd Floor, SRK Mall,', '14 Mall Road, Mall Road, Amritsar,', 'Punjab - 143001.'], gstin: '03AADCO8144K1ZD', lines: [[STD, 7000, 2]], to: ['divya.jaura@theoutsourcepro.com.au'], cc: ['areena.beri@theoutsourcepro.com.au', 'jyoti.parshad@theoutsourcepro.com.au', 'navni@theoutsourcepro.com.au'], note: 'Third seat from 22 Dec 2026 (Divya email 7 Dec).' },
  { inv: 328, name: 'ADONMO PRIVATE LIMITED', short: 'Adonmo', addr: ['No: 31/63, 1st floor,', 'Valluvar Salai, Arumbakkam,', 'Chennai- 600106.'], gstin: '33AAOCA5720E1ZY', lines: [[d('Private cabin (8 Seater)'), 80000, 1]], to: ['christina@adonmo.com'], tds: true },
  { inv: 329, name: 'ZEDCON INTERNATIONAL PVT LTD', short: 'Zedcon', addr: ['I-13, 1st Main Road,', 'Anna Nagar East,', 'Chennai, Tamil Nadu, 600102.'], gstin: '33AADCZ1389F1Z9', lines: [[d('Dedicated Desk seats'), 8000, 2]], to: ['abdur.raheem@zedconglobal.com'] },
  { inv: 330, name: 'Capestone Analytics & Risk Advisory', short: 'Capestone', addr: ['No-H2/40, Thendralkudil,', 'Ayapakkam, Thiruverkadu main road,', 'Chennai - 600 077.'], lines: [[d('Private cabin (6 Seater)'), 72000, 1]], to: ['capestoneanalytics@gmail.com'] },
  { inv: 331, name: 'Thagai Private Limited', short: 'Thagai', addr: ['AP-93 1st Street,', 'Anna Nagar West Extn,', 'Chennai - 600101.'], lines: [[d('private cabin seat'), 7000, 2]], to: ['deepeshharish2109@gmail.com'] },
  { inv: 332, name: 'Chetna Kothari', addr: ['No-112/2, Ramalinganar st mani road,', 'Thiruvannamalai,', 'Tamil Nadu - 606 601.'], lines: [[d('Single seater cabin'), 14000, 1]], to: ['labelchetnakothari@gmail.com'] },
  { inv: 333, name: 'AE TALENTBRIDGE PRIVATE LIMITED', short: 'AE Talentbridge', addr: ['12th Floor, Prince Infocity 1, 286/1,', 'Kanchipuram, Saidapet, RG Salai,', 'Perungudi,', 'Chennai- 600096.'], gstin: '33ABDCA0261E1ZD', lines: [[d("Private office suite with manager's cabin"), 100000, 1]], to: ['ejas@aetalentbridge.com'] },
  { inv: 334, name: 'AVA Ananta Capital', short: 'Ava Ananta (Anand)', addr: ['B-2/W-587,', 'SCHOOL ROAD, ANNA NAGAR WEST EXTN,', 'Chennai- 600101.'], gstin: '33CWMPA0720K1ZV', lines: [[d('Dedicated Private cabin'), 30000, 1]], to: ['anand@avaanantacapital.com'] },
  { inv: 335, name: 'ACTIFYD INNOVATIONS PVT LTD', short: 'Actifyd (Asif Riaz)', addr: ['2nd FLR SKCL, Tech Square, No 14 SP,', 'Guindy Park Guindy,', 'SIDCO T.V.K, Guindy Industrial Estate,', 'Chennai - 600032.'], gstin: '33ABDCA6096M1ZB', lines: [[d('2 seater private cabin'), 24000, 1]], to: ['asif@actifyd.com'] },
  { inv: 336, name: 'LEXWORTH LAW PARTNERS', short: 'Lexworth', addr: ['14/49, Old Dhamu Nagar,', 'Puliakulam, Coimbatore,', 'Tamil Nadu - 641045.'], lines: [[d('Dedicated desk'), 10000, 1]], to: ['adv.ganesh@lexworthlaw.in'] },
  { inv: 337, name: 'ZUBCON PVT LTD', short: 'Zubcon', addr: ['No 48, Ground Floor, Spartan Nagar,', 'Mogappair,', 'Chennai - 600 037.'], gstin: '33AACCZ3713G1ZK', lines: [[d('Dedicated Office Suite'), 48000, 1]], to: ['arvind@cimplify.ai'] },
  { inv: 338, name: 'CIMPLIFY DIGITAL SERVICES PVT LTD', short: 'Cimplify', addr: ['OLD NO 15, NEW NO 29,', 'VIJAYARAGHAVA ROAD VRC,', 'T-NAGAR,', 'CHENNAI - 600 017.'], gstin: '33AAICC7607C1Z0', lines: [[d('Dedicated Office Suite'), 32000, 1]], to: ['arvind@cimplify.ai'] },
  { inv: 339, name: 'Instaspaces Realtech Private Limited', short: 'Instaspaces (Pegasus)', addr: ['LG 006, Lower Ground, DLF Grand Mall,', 'Mehrauli Gurugram Road,', 'Gurugram,', 'Haryana - 122001'], gstin: '06AAECI1326G1ZZ', lines: [['Pegasus Global Pvt Ltd - Booking ID - ISXGRTN24440R2 (GST registration plan) for the month of {period}', 7000, 1]], to: ['renewals.support@instaspaces.in'], date: '2026-12-02', note: 'Virtual office / GST registration plan for Pegasus Global, booked through Instaspaces. Check whether this is billed monthly.' },
];

const rows = members.map(m => {
  const state = m.state || (m.gstin ? m.gstin.slice(0, 2) : '33');
  const lines = m.lines.map((l, i) => ({ sl: i + 1, d: l[0].replaceAll('{period}', 'Dec-2026'), r: l[1], q: l[2], a: l[1] * l[2] }));
  if (m.inv === 327) lines.push({ sl: 2, d: 'Antispot Coworking Membership - private cabin seats for the month of Dec-2026 (22/12/2026 to 31/12/2026)', r: 7000, q: 1, a: 2258 });
  const t = computeTax(lines.reduce((s, l) => s + l.a, 0), '33', state);
  const o: Record<string, unknown> = { inv: m.inv, name: m.name, addr: m.addr, state, to: m.to, items: m.lines.map(l => [l[0] === STD ? 0 : l[0], l[1], l[2]]), w: amountInWords(t.total).slice(7, -5) };
  if (m.short) o.short = m.short; if (m.gstin) o.gstin = m.gstin; if (m.cc) o.cc = m.cc; if (m.tds) o.tds = true; if (m.note) o.note = m.note; if (m.date) o.date = m.date;
  return o;
});
const json = JSON.stringify(rows).replace(/'/g, "''");
const STDq = STD.replace(/'/g, "''");

console.log(`-- generated by scripts/seed-ftg.ts — FTG members and December 2026 invoices
insert into acc_entities (code, name, address, gstin, state_code, fssai, phone, bank_name, bank_account, bank_ifsc, account_name, gpay, signatory, sac, invoice_prefix, sender_email, always_cc)
values ('FTG','FIND THE GAP','I-13, 1st Main Road, I - Block, Anna Nagar East, Chennai - 600 102.','33AAGFF2458K1ZD','33','22421536000157','044-42104481 / 42174481','YES Bank','000563700001108','YESB0000005','Find The Gap','9884277242','Tanay Bokaria','997212','FTG','ftgaccounts@intermode.in',array['tanay@findthegap.in']) on conflict (code) do nothing;
insert into acc_number_series (entity_id, doc_type, fy, next_seq) select id,'invoice','26-27',340 from acc_entities where code='FTG' on conflict do nothing;
insert into acc_number_series (entity_id, doc_type, fy, next_seq) select id,'credit_note','26-27',1 from acc_entities where code='FTG' on conflict do nothing;
insert into acc_app_users (email, name, role) values ('tanay@findthegap.in','Tanay','admin'),('tanay@intermode.in','Tanay','admin'),('ftgaccounts@intermode.in','Dinesh','accountant') on conflict do nothing;

create temp table seed_rows as select * from jsonb_array_elements('${json}'::jsonb) as r(j);

insert into acc_members (entity_id, name, short_name, address_lines, gstin, state_code, emails_to, emails_cc, deducts_tds, notes)
select e.id, j->>'name', j->>'short', array(select jsonb_array_elements_text(j->'addr')), j->>'gstin', j->>'state',
  array(select jsonb_array_elements_text(j->'to')), array(select jsonb_array_elements_text(coalesce(j->'cc','[]'))), coalesce((j->>'tds')::bool,false), j->>'note'
from seed_rows, acc_entities e where e.code='FTG';

insert into acc_billing_items (member_id, description, rate, qty, effective_from, sort, source, created_by)
select m.id, case when i.v->>0 = '0' then '${STDq}' else i.v->>0 end, (i.v->>1)::numeric, (i.v->>2)::numeric, '2026-12-01', i.n, 'December invoice FTG/'||(j->>'inv')||'/26-27', 'import'
from seed_rows join acc_members m on m.name = j->>'name', jsonb_array_elements(j->'items') with ordinality i(v, n);

create temp table seed_tot as
select j, m.id member_id, m.entity_id, sum(b.rate*b.qty) + case when j->>'inv'='327' then 2258 else 0 end taxable
from seed_rows join acc_members m on m.name = j->>'name' join acc_billing_items b on b.member_id = m.id group by j, m.id, m.entity_id;

insert into acc_invoices (entity_id, member_id, number, seq, fy, invoice_date, period_label, bill_to, tax_type, taxable, cgst, sgst, igst, total, amount_words, status, email_to, email_cc, sent_at, sent_by, notes, created_by)
select t.entity_id, t.member_id, 'FTG/'||(j->>'inv')||'/26-27', (j->>'inv')::int, '26-27', coalesce(j->>'date','2026-12-01')::date, 'Dec-2026',
  jsonb_build_object('name', j->'name', 'address_lines', j->'addr', 'gstin', j->'gstin', 'state_code', j->'state'),
  case when j->>'state'='33' then 'intra' else 'inter' end, taxable,
  case when j->>'state'='33' then round(taxable*0.09) else 0 end, case when j->>'state'='33' then round(taxable*0.09) else 0 end,
  case when j->>'state'='33' then 0 else round(taxable*0.18) end,
  taxable + case when j->>'state'='33' then 2*round(taxable*0.09) else round(taxable*0.18) end,
  'Rupees '||(j->>'w')||' only', 'sent', m.emails_to, array['tanay@findthegap.in'] || m.emails_cc,
  (coalesce(j->>'date','2026-12-01')||'T10:00:00+05:30')::timestamptz, 'Dinesh (before Accounts OS)', 'Imported from the December 2026 invoice', 'import'
from seed_tot t join acc_members m on m.id = t.member_id;

insert into acc_invoice_lines (invoice_id, sl, description, rate, qty, amount)
select i.id, b.sort, replace(b.description, '{period}', 'Dec-2026'), b.rate, b.qty, b.rate*b.qty
from acc_invoices i join acc_billing_items b on b.member_id = i.member_id where i.period_label='Dec-2026' and i.created_by='import';
insert into acc_invoice_lines (invoice_id, sl, description, rate, qty, amount)
select id, 2, 'Antispot Coworking Membership - private cabin seats for the month of Dec-2026 (22/12/2026 to 31/12/2026)', 7000, 1, 2258 from acc_invoices where number='FTG/327/26-27';

insert into acc_billing_items (member_id, description, rate, qty, effective_from, effective_to, sort, source, created_by)
select id, '${STDq}', 6350, 10, '2026-04-01', '2026-11-30', 1, 'November invoice FTG/290/26-27', 'import' from acc_members where short_name='SingX';
insert into acc_billing_items (member_id, description, rate, qty, effective_from, sort, source, created_by)
select id, '${STDq}', 7000, 1, '2026-12-22', 2, 'Divya (Outsource Pro) email 7 Dec 2026: additional seat from 22 Dec', 'import' from acc_members where short_name='Outsource Pro';
update acc_invoices set notes = 'Reissued 7 Dec 2026 at the agreed 7,000/seat (first version billed 8,000/seat, 94,400)' where number='FTG/326/26-27';
update acc_invoices set notes = 'Revised 7 Dec 2026 to add the third seat from 22 Dec. Dinesh''s PDF shows IGST 2,926.44 and total 19,185; correct total is 19,184.' where number='FTG/327/26-27';
insert into acc_audit_log (actor, action, detail) values ('import','seed.ftg', jsonb_build_object('members', ${members.length}, 'invoices', 'FTG/306-339/26-27'));
drop table seed_rows; drop table seed_tot;`);
