// What each kind of member must give, and the emails asking for it. Pure. The lists and wording are Dinesh's own:
// private limited (Nexotok, 21 Dec 2026), partnership/LLP (Tri-Bee, 23 Jan 2026), proprietor (Lexworth, 8 Oct 2026).
// He has no list for individuals; that one is Tanay's to confirm.
export type FirmType = 'private' | 'partnership' | 'proprietorship' | 'individual';
export const FIRM_TYPES: Record<FirmType, string> = { private: 'Private limited', partnership: 'Partnership or LLP', proprietorship: 'Proprietorship', individual: 'Individual' };

/** `many`: one file is not proof it's complete (all directors), so he ticks it. `info`: a detail in the member record, not a file.
 *  `ask`: the words in the email; false = we make it (the agreement), so it isn't asked for. */
export type Doc = { key: string; label: string; ask: string | false; many?: boolean; info?: boolean };
const PAN: Doc = { key: 'pan', label: 'PAN card', ask: 'PAN card copy' }, TAN: Doc = { key: 'tan', label: 'TAN', ask: 'TAN certificate copy (if you have one)' };
const GST: Doc = { key: 'gst', label: 'GST certificate', ask: 'GST Registration Certificate' }, GST_IF: Doc = { ...GST, ask: 'GST Registration Certificate (if registered)' };
const BANK: Doc = { key: 'bank', label: 'Bank details / cancelled cheque', ask: 'Bank details / cancelled cheque' };
const WRITEUP: Doc = { key: 'writeup', label: 'Business write-up on letterhead', ask: 'Brief write-up on main activities or nature of business, on the official letterhead' };
const AGREEMENT: Doc = { key: 'agreement', label: 'Signed agreement', ask: false };
const AADHAAR: Doc = { key: 'aadhaar', label: 'Aadhaar', ask: 'Aadhaar copy' }, ADDRESS: Doc = { key: 'address', label: 'Address proof', ask: 'Address proof' };
const contact = (who: string): Doc => ({ key: 'contact', label: `Mobile and email of ${who}`, ask: `Mobile number and email ID of ${who}`, info: true });

export const CHECKLIST: Record<FirmType, Doc[]> = {
  private: [
    { key: 'incorporation', label: 'Incorporation certificate', ask: 'Incorporation Certificate' },
    { key: 'moa', label: 'MOA', ask: 'MOA' }, { key: 'aoa', label: 'AOA', ask: 'AOA' },
    { key: 'mca', label: 'MCA master data', ask: 'MCA Master Data' }, contact('the MD/CEO'), PAN, TAN, GST,
    { key: 'people', label: "All directors' Aadhaar and PAN", ask: "All Directors' Aadhaar and PAN copies", many: true }, BANK, WRITEUP, AGREEMENT],
  partnership: [
    { key: 'deed', label: 'Partnership deed', ask: 'Deed of Partnership' },
    { key: 'mca', label: 'List of partners / MCA data', ask: 'List of current partners / MCA data' },
    { key: 'registration', label: 'Registration of firm', ask: 'Registration of Firm' },
    { key: 'forma', label: 'Form A - register of firm', ask: 'Form A - Register of Firm' }, contact('a partner'), PAN, TAN, GST,
    { key: 'people', label: "All partners' Aadhaar and PAN", ask: "All Partners' PAN and Aadhaar copies", many: true }, BANK, WRITEUP, AGREEMENT],
  proprietorship: [PAN, TAN, AADHAAR, GST, ADDRESS, contact('the proprietor'), BANK,
    { ...WRITEUP, ask: `${WRITEUP.ask}, duly attested by the proprietor` }, AGREEMENT],
  individual: [PAN, AADHAAR, ADDRESS, contact('the member'), GST_IF, TAN, BANK, WRITEUP, AGREEMENT],
};

/** From the name, else the PAN inside the GSTIN (its 4th letter: C company, F firm/LLP, P person). Null when neither says. */
export function guessFirmType(name: string, gstin: string | null): FirmType | null {
  if (/\bLLP\b/i.test(name)) return 'partnership';
  if (/\b(PVT|PRIVATE)\b\.?\s*(LTD|LIMITED)\b/i.test(name)) return 'private';
  return ({ C: 'private', F: 'partnership', P: 'proprietorship' } as Record<string, FirmType>)[(gstin || '')[5]] || null;
}

const PATTERNS: [string, RegExp][] = [
  ['agreement', /agreement|contract|lease|licen[cs]e deed/], ['deed', /deed/], ['forma', /form ?a\b/],
  ['moa', /\bmoa\b|inc ?33|memorandum/], ['aoa', /\baoa\b|inc ?34|articles/], ['mca', /\bmca\b|master ?data|list of (partners|directors)/],
  ['incorporation', /incorporation|\bcoi\b|spice(?!.*\bdin\b).*approval/], ['registration', /registration of firm|firm registration/],
  ['gst', /\bgst(in|r)?\b/], ['tan', /\btan\b/], ['bank', /cheque|\bchq\b|bank|passbook/],
  ['writeup', /write ?up|nature of business|business (intro|profile|activit)|short business|company (overview|profile)|letter ?head|brief/],
  ['aadhaar', /aa?dh?aa?r/], ['address', /address|electricity|\beb\b/], ['pan', /\bpan\b/],
];
/** Which document a file name suggests; null when unclear. In a company or partnership, Aadhaar is a director's or partner's. */
export function guessDoc(file: string, type: FirmType | null): string | null {
  const n = file.toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').replace(/[_\-.+()]+/g, ' ').replace(/\s+/g, ' ');
  const hit = PATTERNS.find(([, re]) => re.test(n))?.[0] || null;
  if (!hit) return null;
  const has = (k: string) => !type || CHECKLIST[type].some(d => d.key === k);
  if (hit === 'aadhaar' && !has('aadhaar')) return 'people';
  if (hit === 'pan' && type && has('people') && /director|partner/.test(n)) return 'people';
  return has(hit) ? hit : null;
}

export type Flags = Record<string, 'done' | 'na'>;
export type State = 'have' | 'part' | 'na' | 'missing';
/** Where each document stands. `contact` counts once the member record has a phone number and an email. */
export function checklist(type: FirmType, files: { doc_key: string | null }[], flags: Flags, contactOk: boolean) {
  return CHECKLIST[type].map(d => {
    const n = files.filter(f => f.doc_key === d.key).length;
    const state: State = flags[d.key] === 'na' ? 'na' : flags[d.key] === 'done' ? 'have' : d.info ? (contactOk ? 'have' : 'missing') : n ? (d.many ? 'part' : 'have') : 'missing';
    return { ...d, n, state };
  });
}
export const contactOk = (m: { contact: string | null; emails_to: string[] }) => /\d{10}/.test((m.contact || '').replace(/[\s-]/g, '')) && m.emails_to.length > 0;

export function requestEmail(type: FirmType, first: boolean, pending: Doc[]) {
  const list = pending.filter(d => d.ask).map((d, i) => `${i + 1}) ${d.ask}`).join('\n');
  const end = '\n\nPlease feel free to contact us if you need any clarification.\n\nThanks & Regards,\n\nDinesh N\n\nOn behalf of Team Antispot';
  return first
    ? { subject: 'Welcome to Antispot – Request for Documents', body: `Dear Team,\n\nWelcome to Antispot!\n\nWe are pleased to have you onboard. Please send us the following documents for our records and to take next steps to draw up a contract.\n\n${list}${end}` }
    : { subject: 'Antispot – Pending Documents', body: `Dear Team,\n\nThank you for the documents shared so far. Kindly share the following pending documents for our records and to proceed with the agreement formalities:\n\n${list}${end}` };
}

const NOISE = /\b(PRIVATE|PVT|LIMITED|LTD|LLP|INDIA|THE|M\/S|CO|COMPANY)\b/g;
const bare = (s: string) => s.toUpperCase().replace(/[^A-Z0-9/ ]/g, ' ').replace(NOISE, ' ').replace(/\s+/g, ' ').trim();
/** The member's folder among all of them. `same`: the name matches apart from Pvt Ltd and the like. `near`: he has to say. */
export function matchFolder<T extends { name: string }>(names: string[], folders: T[]): { same: T[]; near: T[] } {
  const want = names.map(bare).filter(w => w.length >= 3);
  const same = folders.filter(f => want.includes(bare(f.name)));
  if (same.length) return { same, near: [] };
  const words = (s: string) => bare(s).split(' ').filter(w => w.length >= 4);
  const mine = new Set(want.flatMap(words));
  return { same: [], near: folders.filter(f => { const b = bare(f.name).replace(/ /g, ''); return words(f.name).some(w => mine.has(w)) || want.some(w => { const x = w.replace(/ /g, ''); return x.length >= 5 && b.length >= 5 && (b.includes(x) || x.includes(b)); }); }) };
}

export const MAX_MB = 25;
export const ALLOWED = /\.(pdf|jpe?g|png|webp|heic|docx?|xlsx?)$/i;
