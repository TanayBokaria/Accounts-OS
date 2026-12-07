// Money, GST and date helpers. Pure functions, no database — covered by scripts/test-lib.ts.

export const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

/** Round to whole rupees, half up (how the existing FTG invoices round tax). */
export const rupees = (n: number) => Math.round(n + 1e-9);

/** 70000 -> "70,000" (Indian grouping, no decimals unless there are paise). */
export function inr(n: number, keepPaise = false): string {
  const neg = n < 0; n = Math.abs(n);
  const whole = Math.floor(n + 1e-9);
  const paise = Math.round((n - whole) * 100);
  const s = String(whole);
  const last3 = s.slice(-3); const rest = s.slice(0, -3);
  const grouped = (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
  const p = keepPaise || paise ? '.' + String(paise).padStart(2, '0') : '';
  return (neg ? '-' : '') + grouped + p;
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function upTo99(n: number) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''); }
function upTo999(n: number, andJoin: boolean) {
  const h = Math.floor(n / 100), r = n % 100;
  if (!h) return upTo99(r);
  return ONES[h] + ' hundred' + (r ? (andJoin ? ' and ' : ' ') + upTo99(r) : '');
}

/**
 * Same wording as Dinesh's invoices: "Rupees thirty three thousand and forty only",
 * "Rupees eighty two thousand six hundred only", "Rupees one lakh twelve thousand ... only".
 */
export function amountInWords(amount: number): string {
  let n = rupees(amount);
  if (n === 0) return 'Rupees zero only';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(upTo999(crore, true) + ' crore');
  if (lakh) parts.push(upTo99(lakh) + ' lakh');
  if (thousand) parts.push(upTo99(thousand) + ' thousand');
  if (n) {
    // "thirty three thousand and forty" — 'and' before a bare tens/ones remainder
    parts.push((parts.length && n < 100 ? 'and ' : '') + upTo999(n, true));
  }
  return 'Rupees ' + parts.join(' ') + ' only';
}

/** GSTIN format + checksum (the 15th character). */
export function gstinValid(g: string | null | undefined): boolean {
  if (!g) return false;
  g = g.trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = chars.indexOf(g[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return chars[(36 - (sum % 36)) % 36] === g[14];
}

export function stateFromGstin(g: string | null | undefined): string | null {
  return g && /^\d{2}/.test(g) ? g.slice(0, 2) : null;
}

export type Tax = { tax_type: 'intra' | 'inter'; taxable: number; cgst: number; sgst: number; igst: number; total: number };

/** 18% GST: CGST 9 + SGST 9 inside Tamil Nadu, IGST 18 outside. */
export function computeTax(taxable: number, supplierState: string, placeOfSupply: string, rate = 18): Tax {
  taxable = Math.round(taxable * 100) / 100;
  if (supplierState === placeOfSupply) {
    const half = rupees((taxable * rate) / 200);
    return { tax_type: 'intra', taxable, cgst: half, sgst: half, igst: 0, total: taxable + 2 * half };
  }
  const igst = rupees((taxable * rate) / 100);
  return { tax_type: 'inter', taxable, cgst: 0, sgst: 0, igst, total: taxable + igst };
}

/** Indian financial year label for a date: 2026-12-01 -> '26-27'. */
export function fyOf(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d + 'T00:00:00Z') : d;
  const y = x.getUTCFullYear(), m = x.getUTCMonth() + 1;
  const start = m >= 4 ? y : y - 1;
  return String(start % 100).padStart(2, '0') + '-' + String((start + 1) % 100).padStart(2, '0');
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-01' -> 'Dec-2026' */
export function monthLabel(iso: string): string { const [y, m] = iso.split('-'); return MON[+m - 1] + '-' + y; }
/** '2026-12-01' -> '01-12-2026' (how dates are printed) */
export function dmy(iso: string, sep = '-'): string { const [y, m, d] = iso.slice(0, 10).split('-'); return [d, m, y].join(sep); }

export function daysInMonth(iso: string): number { const [y, m] = iso.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
export function addDays(iso: string, n: number): string { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function monthEnd(iso: string): string { return iso.slice(0, 8) + String(daysInMonth(iso)).padStart(2, '0'); }
export function firstOfMonth(iso: string): string { return iso.slice(0, 8) + '01'; }
export function todayIST(): string { return new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); }

export function invoiceNumber(prefix: string, seq: number, fy: string) { return `${prefix}/${String(seq).padStart(3, '0')}/${fy}`; }
export function creditNoteNumber(prefix: string, seq: number, fy: string) { return `${prefix}/CN/${String(seq).padStart(3, '0')}/${fy}`; }
