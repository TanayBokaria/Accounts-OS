// Sales invoices and vendor bills as Tally vouchers. Pure: building the XML, reading vouchers back, comparing. The bank side is in tallyxml.ts.
import { amount, esc, importAnswer, tallyError, unesc } from './tallyxml';
export { importAnswer };

export type Row = { ledger: string; amount: number; dr: boolean };
/** One voucher with a party. `rows` are the lines other than the party's; the party gets the balance. */
export type DocVoucher = {
  doc: 'sale' | 'purchase'; date: string; vtype: string; number: string | null;       // for a bill: the vendor's bill number, as Dinesh does (journals are numbered by hand)
  reference: string | null; refDate: string | null; narration: string; party: string; partyAmount: number; rows: Row[];
  billRef: string | null;                                                              // bill-by-bill name on the party's line
  gst?: { gstin: string | null; state: string | null; registration: string | null } | null;
  force?: boolean;                                                                     // he has seen a similar entry and says this is another
};
/** How one business books its sales and bills: acc_entities.tally_docs. */
export type DocConfig = {
  sales?: { vtype: string; income: string; incomeFor?: { match: string; ledger: string }[]; cgst: string; sgst: string; igst: string; round: string; billwise?: boolean; gst?: boolean; narration?: string };
  bills?: { vtype: string; round: string; billwise?: boolean; gst?: boolean };
};

const ymd = (d: string) => d.replace(/-/g, '');
const p2 = (n: number) => Math.round(n * 100) / 100;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const squash = (s: string | null | undefined) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Party's side: a sale debits it, a bill credits it. */
export const partyDr = (v: DocVoucher) => v.doc === 'sale';
export function checkDoc(v: DocVoucher): string | null {
  if (!ISO.test(v.date)) return 'The date is missing';
  if (!v.party) return 'Pick the party ledger';
  if (!v.rows.length || v.rows.some(r => !r.ledger)) return 'Every line needs a ledger';
  if (v.rows.some(r => !(r.amount > 0))) return 'Every line needs an amount';
  if (v.rows.some(r => r.ledger === v.party)) return 'The party cannot be on both sides';
  if (!(v.partyAmount > 0)) return 'The amount is missing';
  const net = v.rows.reduce((t, r) => t + (r.dr ? r.amount : -r.amount), 0) + (partyDr(v) ? v.partyAmount : -v.partyAmount);
  return Math.abs(net) > 0.004 ? 'Debits and credits do not match' : null;
}

/** The voucher for a sent invoice, from the business's ledgers. */
export function saleVoucher(cfg: NonNullable<DocConfig['sales']>, i: { number: string; date: string; period: string; taxable: number; cgst: number; sgst: number; igst: number; total: number; description: string; gstin: string | null; state: string | null }, party: string): DocVoucher {
  const special = (cfg.incomeFor || []).find(r => { try { return new RegExp(r.match, 'i').test(i.description); } catch { return false; } });
  const rows: Row[] = [{ ledger: special?.ledger || cfg.income, amount: p2(i.taxable), dr: false }];
  for (const [l, a] of [[cfg.cgst, i.cgst], [cfg.sgst, i.sgst], [cfg.igst, i.igst]] as const) if (a > 0) rows.push({ ledger: l, amount: p2(a), dr: false });
  const off = p2(i.total - i.taxable - i.cgst - i.sgst - i.igst);
  if (off) rows.push({ ledger: cfg.round, amount: Math.abs(off), dr: off < 0 });
  return {
    doc: 'sale', date: i.date, vtype: cfg.vtype, number: i.number, reference: null, refDate: null, party, partyAmount: p2(i.total), rows,
    narration: (cfg.narration ?? '{description}').replace('{description}', i.description).replace('{period}', i.period).replace('{number}', i.number).trim(),
    billRef: cfg.billwise ? i.number : null,
    gst: cfg.gst ? { gstin: i.gstin, state: i.state, registration: i.gstin ? 'Regular' : 'Unregistered/Consumer' } : null,
  };
}

/** One new voucher. The id stays the same for a document, so Tally itself can tell a repeat. */
export function docImport(company: string, v: DocVoucher, id: string) {
  const bad = checkDoc(v); if (bad) throw new Error(bad);
  const tag = (t: string, x: string | null | undefined) => (x ? `<${t}>${esc(x)}</${t}>` : '');
  const amt = (a: number, dr: boolean) => `<ISDEEMEDPOSITIVE>${dr ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${dr ? '-' : ''}${a.toFixed(2)}</AMOUNT>`;
  const pd = partyDr(v);
  const bill = v.billRef ? `<BILLALLOCATIONS.LIST><NAME>${esc(v.billRef)}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>${pd ? '-' : ''}${v.partyAmount.toFixed(2)}</AMOUNT></BILLALLOCATIONS.LIST>` : '';
  const partyRow = `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(v.party)}</LEDGERNAME><ISPARTYLEDGER>Yes</ISPARTYLEDGER>${amt(v.partyAmount, pd)}${bill}</ALLLEDGERENTRIES.LIST>`;
  const rows = v.rows.map(r => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(r.ledger)}</LEDGERNAME>${amt(r.amount, r.dr)}</ALLLEDGERENTRIES.LIST>`).join('');
  const g = v.gst;
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>` +
    `<STATICVARIABLES><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">` +
    `<VOUCHER REMOTEID="${esc(id)}" VCHTYPE="${esc(v.vtype)}" ACTION="Create" OBJVIEW="Accounting Voucher View">` +
    `<DATE>${ymd(v.date)}</DATE><EFFECTIVEDATE>${ymd(v.date)}</EFFECTIVEDATE>` +
    (g ? tag('GSTREGISTRATIONTYPE', g.registration) + tag('STATENAME', g.state) + tag('PLACEOFSUPPLY', g.state) + (g.state ? '<COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>' : '') + tag('PARTYGSTIN', g.gstin) : '') +
    `<VOUCHERTYPENAME>${esc(v.vtype)}</VOUCHERTYPENAME>` + tag('VOUCHERNUMBER', v.number) +
    `<PARTYNAME>${esc(v.party)}</PARTYNAME><PARTYLEDGERNAME>${esc(v.party)}</PARTYLEDGERNAME>` + tag('NARRATION', v.narration) + `<VCHENTRYMODE>As Voucher</VCHENTRYMODE><ISINVOICE>No</ISINVOICE>` + `<PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>` +
    (pd ? partyRow + rows : rows + partyRow) +
    `</VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

/** Sales, or purchases and journals, between two dates, with every line, the narration and the vendor's bill number. */
export function docsRequest(company: string, doc: 'sale' | 'purchase', from: string, to: string) {
  const type = doc === 'sale' ? '$$IsSales:$VoucherTypeName' : '$$IsPurchase:$VoucherTypeName OR $$IsJournal:$VoucherTypeName';
  return `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>AOSDocs</ID></HEADER>` +
    `<BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY>` +
    `<SVFROMDATE>${ymd(from)}</SVFROMDATE><SVTODATE>${ymd(to)}</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE>` +
    `<COLLECTION NAME="AOSDocs" ISMODIFY="No"><TYPE>Voucher</TYPE>` +
    `<FETCH>GUID,Date,VoucherNumber,VoucherTypeName,Reference,ReferenceDate,PartyLedgerName,Narration,IsCancelled,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount</FETCH>` +
    `<FILTER>AOSDocType,AOSDocDates</FILTER></COLLECTION>` +
    `<SYSTEM TYPE="Formulae" NAME="AOSDocType">${type}</SYSTEM>` +
    `<SYSTEM TYPE="Formulae" NAME="AOSDocDates">$Date &gt;= ##SVFromDate AND $Date &lt;= ##SVToDate</SYSTEM>` +
    `</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
}

export type DocEntry = { guid: string; date: string | null; vtype: string | null; number: string | null; reference: string | null; party: string | null; narration: string | null; cancelled: boolean; rows: Row[] };

function withoutLists(s: string) {
  let prev = '';
  while (prev !== s) { prev = s; s = s.replace(/<([A-Z0-9.]+\.LIST)\b[^>]*>(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, ''); }
  return s;
}
const field = (b: string, t: string) => { const m = b.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`, 'i')); return m ? unesc(m[1]).trim() : ''; };
const iso = (s: string) => { const m = s.match(/^(\d{4})(\d{2})(\d{2})$/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };

export function parseDocs(xml: string): DocEntry[] {
  const err = tallyError(xml);
  if (err) throw new Error(`Tally: ${err}`);
  if (!/<ENVELOPE|<COLLECTION/i.test(xml)) throw new Error('Tally sent an answer that could not be read');
  const out: DocEntry[] = [];
  for (const m of xml.matchAll(/<VOUCHER\b([^>]*)>([\s\S]*?)<\/VOUCHER>/gi)) {
    const own = withoutLists(m[2]), guid = field(own, 'GUID') || (m[1].match(/\bREMOTEID="([^"]*)"/i)?.[1] ?? '');
    if (!guid) continue;
    const rows = [...m[2].matchAll(/<ALLLEDGERENTRIES\.LIST\b[^>]*>([\s\S]*?)<\/ALLLEDGERENTRIES\.LIST>/gi)].map(e => { const o = withoutLists(e[1]), a = amount(field(o, 'AMOUNT')) ?? 0; return { ledger: field(o, 'LEDGERNAME'), amount: p2(Math.abs(a)), dr: a < 0 }; }).filter(r => r.ledger && r.amount);
    out.push({
      guid, date: iso(field(own, 'DATE')), vtype: field(own, 'VOUCHERTYPENAME') || (m[1].match(/\bVCHTYPE="([^"]*)"/i)?.[1] ?? null), number: field(own, 'VOUCHERNUMBER') || null,
      reference: field(own, 'REFERENCE') || null, party: field(own, 'PARTYLEDGERNAME') || null, narration: field(own, 'NARRATION') || null, cancelled: /^yes$/i.test(field(own, 'ISCANCELLED')), rows,
    });
  }
  return out;
}

const near = (a: string | null, b: string, days: number) => !!a && Math.abs(Date.parse(a) - Date.parse(b)) <= days * 864e5;
/** The party's own line in a voucher: how much, and on which side. */
export const partyLine = (e: DocEntry, party: string) => e.rows.find(r => r.ledger === party) || null;
const samePay = (v: DocVoucher, e: DocEntry) => { const l = partyLine(e, v.party); return !!l && l.dr === partyDr(v) && Math.abs(l.amount - v.partyAmount) < 0.005; };
/** A bill number long enough to mean something, as it stands in a voucher's reference or narration. */
const hasBill = (v: DocVoucher, e: DocEntry) => { const b = squash(v.reference); return !!b && (squash(e.number) === b || squash(e.reference) === b || (b.length >= 4 && squash(e.narration).includes(b))); };

/** Is it in Tally already? `same`: this very document. `like`: same party and amount close by, but nothing says it is the same bill. */
export function findDoc(v: DocVoucher, all: DocEntry[]): { same: DocEntry | null; like: DocEntry | null } {
  const es = all.filter(e => !e.cancelled);
  if (v.doc === 'sale') return { same: es.find(e => squash(e.number) === squash(v.number)) || null, like: null };
  const mine = es.filter(e => partyLine(e, v.party)?.dr === false);
  const same = mine.find(e => hasBill(v, e)) || null;
  return { same, like: same ? null : mine.find(e => samePay(v, e) && near(e.date, v.date, 31)) || null };
}
/** Vouchers for the same party and amount that were there before posting, so the new one can be told apart. */
export const beforeDocs = (v: DocVoucher, all: DocEntry[]) => all.filter(e => samePay(v, e)).map(e => e.guid);
export function findPostedDoc(v: DocVoucher, all: DocEntry[], before: string[]) {
  const old = new Set(before), es = all.filter(e => !e.cancelled && !old.has(e.guid));
  if (v.doc === 'sale') { const byNo = es.filter(e => squash(e.number) === squash(v.number)); if (byNo.length) return byNo; }
  const pay = es.filter(e => samePay(v, e)), billed = pay.filter(e => hasBill(v, e));
  return v.doc === 'purchase' && billed.length ? billed : pay;
}
/** What differs between what was approved and what Tally holds; empty when nothing does. */
export function docDiff(v: DocVoucher, e: DocEntry): string[] {
  const out: string[] = [], text = (rs: Row[]) => rs.map(r => `${r.dr ? 'Dr' : 'Cr'} ${r.ledger} ${r.amount.toFixed(2)}`).sort();
  if (v.number && squash(e.number) !== squash(v.number)) out.push(`number ${e.number || 'missing'}`);
  if (e.date !== v.date) out.push(`date ${e.date}`);
  if (e.vtype !== v.vtype) out.push(`voucher type ${e.vtype}`);
  const want = text([...v.rows, { ledger: v.party, amount: v.partyAmount, dr: partyDr(v) }]), got = text(e.rows);
  const extra = got.filter(x => !want.includes(x)), gone = want.filter(x => !got.includes(x));
  if (extra.length || gone.length || want.length !== got.length) out.push(`Tally has ${extra.join(', ') || 'fewer lines'}${gone.length ? ` instead of ${gone.join(', ')}` : ''}`);
  return out;
}
