// TallyPrime's XML interface (the helper on Dinesh's PC posts these to http://localhost:9000).
// Pure functions only — no database — so scripts/test-tally.ts can test them.
// Stage 1 is read-only: every request here is an Export. The database refuses any job that isn't.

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
  const [y, m] = asOn.split('-').map(Number);
  const fyStart = `${m >= 4 ? y : y - 1}-04-01`;
  return collection('AOSDebtors', 'Ledger', 'Name,Parent,ClosingBalance', { SVCURRENTCOMPANY: company, SVFROMDATE: ymd(fyStart), SVTODATE: ymd(asOn) },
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
    const name = unesc((attr ? attr[1] : inner ? inner[1] : '')).replace(/\s+/g, ' ').trim();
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
