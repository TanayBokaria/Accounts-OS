// TallyPrime's XML interface (the helper on Dinesh's PC posts these to http://localhost:9000).
// Pure functions only — no database — so scripts/test-tally.ts can test them.
// Every request is an Export, except voucherImport (stage 2), which creates one voucher. The database and the helper both refuse anything else.

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function unesc(s: string) {
  return s.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n: string) => {
    const c = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : parseInt(n, 10);
    return c >= 32 || c === 9 || c === 10 || c === 13 ? String.fromCodePoint(c) : '';   // Tally writes junk like &#4; in some names
  }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

const ymd = (d: string) => d.replace(/-/g, '');

function collection(id: string, type: string, fetch: string, vars: Record<string, string>, extra = '') {
  const sv = Object.entries({ SVEXPORTFORMAT: '$$SysName:XML', ...vars }).map(([k, v]) => `<${k}>${k === 'SVEXPORTFORMAT' ? v : esc(v)}</${k}>`).join('');
  return `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>${id}</ID></HEADER>` +
    `<BODY><DESC><STATICVARIABLES>${sv}</STATICVARIABLES><TDL><TDLMESSAGE>` +
    `<COLLECTION NAME="${id}" ISMODIFY="No"><TYPE>${type}</TYPE>${extra}<FETCH>${fetch}</FETCH></COLLECTION>` +
    `</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
}

/** Companies currently open in Tally. */
export const companiesRequest = () => collection('AOSCompanies', 'Company', 'Name', {});

/** Every ledger of one company with its group: names only, no balances (balances make Tally work through every voucher). */
export function ledgersRequest(company: string) {
  return collection('AOSLedgers', 'Ledger', 'Name,Parent', { SVCURRENTCOMPANY: company });
}

/** Closing balances, as on `asOn`, of the ledgers under Sundry Debtors (and its sub-groups): what Dues compares. */
export function balancesRequest(company: string, asOn: string) {
  return collection('AOSDebtors', 'Ledger', 'Name,Parent,ClosingBalance', { SVCURRENTCOMPANY: company, SVFROMDATE: ymd(fyStart(asOn)), SVTODATE: ymd(asOn) },
    '<CHILDOF>$$GroupSundryDebtors</CHILDOF><BELONGSTO>Yes</BELONGSTO>');
}

/** Tally answers errors inside the XML rather than with an HTTP status. */
export function tallyError(xml: string): string | null {
  const line = xml.match(/<LINEERROR>([\s\S]*?)<\/LINEERROR>/i);
  if (line) return unesc(line[1]).trim();
  if (/<RESPONSE>[\s\S]*?(unknown request|could not|error)[\s\S]*?<\/RESPONSE>/i.test(xml)) return unesc(xml.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 300);
  return null;
}

function objects(xml: string, tag: string) {
  const out: { name: string; body: string }[] = [];
  const re = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'gi');
  for (const m of xml.matchAll(re)) {
    const body = m[2] || '';
    const attr = m[1].match(/\bNAME="([^"]*)"/i);
    const inner = body.match(/<NAME\.LIST\b[^>]*>\s*<NAME>([\s\S]*?)<\/NAME>/i) || body.match(/<NAME\b[^>]*>([\s\S]*?)<\/NAME>/i);
    const name = unesc((attr ? attr[1] : inner ? inner[1] : '')).replace(/[\r\n\t]+/g, ' ').trim();   // keep double spaces: "Dinesh -  Salary" is Tally's exact name
    if (name) out.push({ name, body });
  }
  return out;
}

const field = (body: string, tag: string) => { const m = body.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i')); return m ? unesc(m[1]).trim() : ''; };

/** Tally writes Dr balances as negative numbers in XML; some setups write "1,234.00 Dr" instead. Returns Tally's sign (Dr negative). */
export function amount(s: string): number | null {
  const t = s.replace(/,/g, '').trim();
  if (!t) return null;
  const m = t.match(/^(-?\d+(?:\.\d+)?)\s*(Dr|Cr)?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] ? (m[2].toLowerCase() === 'dr' ? -Math.abs(n) : Math.abs(n)) : n;
}

export function parseCompanies(xml: string): string[] {
  const err = tallyError(xml);
  if (err) throw new Error(`Tally: ${err}`);
  return [...new Set(objects(xml, 'COMPANY').map(c => c.name))];
}

export type TallyLedger = { name: string; group: string | null; closing: number | null };

export function parseLedgers(xml: string): TallyLedger[] {
  const err = tallyError(xml);
  if (err) throw new Error(`Tally: ${err}`);
  const seen = new Map<string, TallyLedger>();
  for (const l of objects(xml, 'LEDGER')) seen.set(l.name, { name: l.name, group: field(l.body, 'PARENT') || null, closing: amount(field(l.body, 'CLOSINGBALANCE')) });
  return [...seen.values()];
}

const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Pick the open Tally company for a business: exactly one company whose name contains the business's name. */
export function matchCompany(entityName: string, companies: string[]): string | null {
  const want = compact(entityName.replace(/^the\s+/i, ''));
  const hits = companies.filter(c => compact(c).includes(want));
  return hits.length === 1 ? hits[0] : null;
}

/** Sales vouchers (any voucher type under Sales) between two dates, with each ledger line. */
export function salesRequest(company: string, from: string, to: string) {
  return `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>AOSSales</ID></HEADER>` +
    `<BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY>` +
    `<SVFROMDATE>${ymd(from)}</SVFROMDATE><SVTODATE>${ymd(to)}</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE>` +
    `<COLLECTION NAME="AOSSales" ISMODIFY="No"><TYPE>Voucher</TYPE>` +
    `<FETCH>GUID,Date,VoucherNumber,VoucherTypeName,PartyLedgerName,IsCancelled,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount</FETCH>` +
    `<FILTER>AOSIsSales</FILTER></COLLECTION><SYSTEM TYPE="Formulae" NAME="AOSIsSales">$$IsSales:$VoucherTypeName</SYSTEM>` +
    `</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
}

/** The dates a request covers (YYYY-MM-DD), read back from its static variables. */
export function requestRange(xml: string) {
  const d = (t: string) => { const m = xml.match(new RegExp(`<${t}>(\\d{4})(\\d{2})(\\d{2})</${t}>`)); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
  return { from: d('SVFROMDATE'), to: d('SVTODATE') };
}

export const fyStart = (d: string) => { const [y, m] = d.split('-').map(Number); return `${m >= 4 ? y : y - 1}-04-01`; };

// Drop nested <X.LIST> blocks so a voucher's own fields aren't confused with those of its bill or tax lines.
function withoutLists(s: string) {
  let prev = '';
  while (prev !== s) { prev = s; s = s.replace(/<([A-Z0-9.]+\.LIST)\b[^>]*>(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, ''); }
  return s;
}

export type TallyVoucher = { guid: string; vtype: string | null; number: string | null; date: string | null; party: string | null; total: number | null; cancelled: boolean };

export function parseVouchers(xml: string): TallyVoucher[] {
  const err = tallyError(xml);
  if (err) throw new Error(`Tally: ${err}`);
  const out: TallyVoucher[] = [];
  for (const m of xml.matchAll(/<VOUCHER\b([^>]*)>([\s\S]*?)<\/VOUCHER>/gi)) {
    const attrs = m[1], body = m[2], own = withoutLists(body);
    const guid = field(own, 'GUID') || (attrs.match(/\bREMOTEID="([^"]*)"/i)?.[1] ?? '');
    if (!guid) continue;
    const date = field(own, 'DATE').match(/^(\d{4})(\d{2})(\d{2})$/);
    const party = field(own, 'PARTYLEDGERNAME') || null;
    const entries = [...body.matchAll(/<ALLLEDGERENTRIES\.LIST\b[^>]*>([\s\S]*?)<\/ALLLEDGERENTRIES\.LIST>/gi)].map(e => {
      const o = withoutLists(e[1]);
      return { ledger: field(o, 'LEDGERNAME'), amount: amount(field(o, 'AMOUNT')) };
    });
    const partyLine = entries.find(e => party && e.ledger === party && e.amount !== null);
    const total = partyLine ? Math.abs(partyLine.amount!) : entries.length ? entries.filter(e => (e.amount || 0) < 0).reduce((t, e) => t - (e.amount || 0), 0) : null;
    out.push({
      guid, vtype: field(own, 'VOUCHERTYPENAME') || (attrs.match(/\bVCHTYPE="([^"]*)"/i)?.[1] ?? null), number: field(own, 'VOUCHERNUMBER') || null,
      date: date ? `${date[1]}-${date[2]}-${date[3]}` : null, party, total: total === null ? null : Math.round(total * 100) / 100,
      cancelled: /^yes$/i.test(field(own, 'ISCANCELLED')),
    });
  }
  return out;
}

/** "FTG/343/26-27" → { seq: 343, fy: '26-27' } for the business's prefix; anything else → null. */
export function invoiceNo(number: string | null, prefix: string) {
  const m = (number || '').trim().match(new RegExp(`^${prefix.replace(/[^A-Za-z0-9]/g, '')}\\s*[/-]\\s*0*(\\d+)\\s*[/-]\\s*(\\d{2})\\s*-\\s*(\\d{2})$`, 'i'));
  return m ? { seq: Number(m[1]), fy: `${m[2]}-${m[3]}` } : null;
}

/** Receipt, Payment, Contra and Journal vouchers between two dates, with every ledger line and the narration. */
export function bankVouchersRequest(company: string, bankLedger: string, from: string, to: string) {
  // Only vouchers with a line on the bank ledger, inside the dates: a business's other receipts and journals
  // (sales, cash, adjustments) can run to megabytes and are not needed here.
  const led = esc(bankLedger);
  return `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>AOSBank</ID></HEADER>` +
    `<BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY>` +
    `<SVFROMDATE>${ymd(from)}</SVFROMDATE><SVTODATE>${ymd(to)}</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE>` +
    `<COLLECTION NAME="AOSBank" ISMODIFY="No"><TYPE>Voucher</TYPE>` +
    `<FETCH>GUID,Date,VoucherNumber,VoucherTypeName,Narration,IsCancelled,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount</FETCH>` +
    `<FILTER>AOSIsBankType,AOSInDates,AOSHasBank</FILTER></COLLECTION>` +
    `<SYSTEM TYPE="Formulae" NAME="AOSIsBankType">$$IsReceipt:$VoucherTypeName OR $$IsPayment:$VoucherTypeName OR $$IsContra:$VoucherTypeName OR $$IsJournal:$VoucherTypeName</SYSTEM>` +
    `<SYSTEM TYPE="Formulae" NAME="AOSInDates">$Date &gt;= ##SVFromDate AND $Date &lt;= ##SVToDate</SYSTEM>` +
    `<SYSTEM TYPE="Formulae" NAME="AOSHasBank">$$FilterCount:AllLedgerEntries:AOSBankLine &gt; 0</SYSTEM>` +
    `<SYSTEM TYPE="Formulae" NAME="AOSBankLine">$LedgerName = "${led}"</SYSTEM>` +
    `</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
}

export type BankEntry = { guid: string; date: string | null; vtype: string | null; number: string | null; narration: string | null; cancelled: boolean;
  amountIn: number; amountOut: number; ledgers: { ledger: string; amount: number }[] };

/** The vouchers that touch `bankLedger`, as money into / out of the bank plus the other ledgers. Others are dropped. */
export function parseBankEntries(xml: string, bankLedger: string): BankEntry[] {
  const err = tallyError(xml);
  if (err) throw new Error(`Tally: ${err}`);
  const out: BankEntry[] = [];
  for (const m of xml.matchAll(/<VOUCHER\b([^>]*)>([\s\S]*?)<\/VOUCHER>/gi)) {
    const attrs = m[1], body = m[2], own = withoutLists(body);
    const guid = field(own, 'GUID') || (attrs.match(/\bREMOTEID="([^"]*)"/i)?.[1] ?? '');
    if (!guid) continue;
    const entries = [...body.matchAll(/<ALLLEDGERENTRIES\.LIST\b[^>]*>([\s\S]*?)<\/ALLLEDGERENTRIES\.LIST>/gi)].map(e => {
      const o = withoutLists(e[1]);
      return { ledger: field(o, 'LEDGERNAME'), amount: amount(field(o, 'AMOUNT')) ?? 0 };
    }).filter(e => e.ledger);
    const bank = entries.filter(e => e.ledger === bankLedger);
    if (!bank.length) continue;
    const net = bank.reduce((t, e) => t + e.amount, 0);   // Tally: debit (money in) is negative
    const date = field(own, 'DATE').match(/^(\d{4})(\d{2})(\d{2})$/);
    out.push({
      guid, date: date ? `${date[1]}-${date[2]}-${date[3]}` : null,
      vtype: field(own, 'VOUCHERTYPENAME') || (attrs.match(/\bVCHTYPE="([^"]*)"/i)?.[1] ?? null),
      number: field(own, 'VOUCHERNUMBER') || null, narration: field(own, 'NARRATION') || null,
      cancelled: /^yes$/i.test(field(own, 'ISCANCELLED')),
      amountIn: net < 0 ? Math.round(-net * 100) / 100 : 0, amountOut: net > 0 ? Math.round(net * 100) / 100 : 0,
      ledgers: entries.filter(e => e.ledger !== bankLedger).map(e => ({ ledger: e.ledger, amount: Math.round(e.amount * 100) / 100 })),
    });
  }
  return out;
}

// ---------- Stage 2: creating one voucher ----------
export type Voucher = { date: string; vtype: string; number: string; narration: string; dir: 'in' | 'out'; amount: number; parts: { ledger: string; amount: number }[] };

/** One receipt or payment, the same as a row of the Excel import: party first, then the bank. Dr is negative in Tally's XML.
 *  The id stays the same for a bank line, so Tally itself can tell a repeat of the same voucher. */
export function voucherImport(company: string, bankLedger: string, v: Voucher, id: string) {
  const isIn = v.dir === 'in', sum = Math.round(v.parts.reduce((s, p) => s + p.amount, 0) * 100);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || !(v.amount > 0) || !v.parts.length || v.parts.some(p => !(p.amount > 0) || !p.ledger) || sum !== Math.round(v.amount * 100)) throw new Error('The entry does not add up');
  if (v.parts.some(p => p.ledger === bankLedger)) throw new Error('The bank ledger cannot be on both sides');
  const row = (ledger: string, amt: number, dr: boolean) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${dr ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${dr ? '-' : ''}${amt.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>` +
    `<STATICVARIABLES><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">` +
    `<VOUCHER REMOTEID="${esc(id)}" VCHTYPE="${esc(v.vtype)}" ACTION="Create" OBJVIEW="Accounting Voucher View">` +
    `<DATE>${ymd(v.date)}</DATE><EFFECTIVEDATE>${ymd(v.date)}</EFFECTIVEDATE><VOUCHERTYPENAME>${esc(v.vtype)}</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(v.number)}</VOUCHERNUMBER>` +
    `<PARTYLEDGERNAME>${esc(v.parts[0].ledger)}</PARTYLEDGERNAME><NARRATION>${esc(v.narration)}</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>` +
    v.parts.map(p => row(p.ledger, p.amount, !isIn)).join('') + row(bankLedger, v.amount, isIn) +
    `</VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

/** Tally's answer to an import. Only a hint: what counts is reading the voucher back. */
export function importAnswer(xml: string): { created: number; error: string | null } {
  const n = (t: string) => Number(xml.match(new RegExp(`<${t}>\\s*(\\d+)\\s*</${t}>`, 'i'))?.[1] || 0), created = n('CREATED');
  const said = xml.match(/<LINEERROR>([\s\S]*?)<\/LINEERROR>/i), line = said ? unesc(said[1]).trim() : null;
  return { created, error: line || (created === 1 && !n('ERRORS') ? null : n('EXCEPTIONS') ? 'Tally listed it under import exceptions' : 'Tally did not say it created the entry') };
}

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The voucher just posted, among what Tally has now: same money and narration, and not there before. */
export function findPosted(v: Voucher, entries: BankEntry[], before: string[], ref: string | null = null) {
  const old = new Set(before), text = squash(v.narration);
  const same = (n: string) => n === text || (!!ref && n.includes(squash(ref)));
  return entries.filter(e => !e.cancelled && !old.has(e.guid) && Math.abs((v.dir === 'in' ? e.amountIn : e.amountOut) - v.amount) < 0.005 && same(squash(e.narration || '')));
}
/** What differs between the entry approved and the one Tally holds; empty when they are the same. */
export function voucherDiff(v: Voucher, e: BankEntry): string[] {
  const out: string[] = [], side = (l: { ledger: string; amount: number }[]) => l.map(x => `${x.ledger} ${Math.abs(x.amount).toFixed(2)}`).sort().join(' + ');
  if (e.date !== v.date) out.push(`date ${e.date}`);
  if (e.vtype !== v.vtype) out.push(`voucher type ${e.vtype}`);
  if (side(e.ledgers) !== side(v.parts)) out.push(`ledger ${side(e.ledgers)}`);
  if (e.ledgers.some(l => (l.amount > 0) !== (v.dir === 'in'))) out.push('debit and credit are the wrong way round');
  return out;
}
