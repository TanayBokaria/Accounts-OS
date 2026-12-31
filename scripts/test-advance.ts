// Members paying before their invoice. No database.
import { findAdvances, withAdvance, type AdvInv } from '../src/lib/advance';
let fail = 0; const eq = (w: string, g: unknown, x: unknown) => { const ok = JSON.stringify(g) === JSON.stringify(x); if (!ok) fail++; console.log(ok ? `ok   ${w}` : `FAIL ${w}\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(x)}`); };
const inv = (x = {}): AdvInv => ({ id: 'jan', member_id: 'm', invoice_date: '2027-01-01', taxable: 26000, total: 30680, status: 'draft', paid_amount: 0, ...x });
const pay = (amount = 28080, x = {}) => ({ id: 'p', member_id: 'm', paid_on: '2026-12-30', amount, ...x });
const T = new Set(['m']), N = new Set<string>(), f = (p: ReturnType<typeof pay>[], i: AdvInv[], d = T) => findAdvances(p, i, d).map(a => [a.payment, a.invoice, a.tds]);
eq('88 Academics: January less TDS', f([pay()], [inv()]), [['p', 'jan', 2600]]);
eq('in full', f([pay(30680)], [inv()], N), [['p', 'jan', 0]]);
eq('three weeks early', f([pay(28080, { paid_on: '2026-12-10' })], [inv()]), [['p', 'jan', 2600]]);
eq('another amount is not guessed', f([pay(25000), pay(500, { id: 'q' })], [inv()]), []);
eq('less TDS from someone who does not deduct it', f([pay()], [inv()], N), []);
eq('still owes an older invoice', f([pay()], [inv(), inv({ id: 'dec', invoice_date: '2026-12-01', status: 'sent' })]), []);
eq('older one paid', f([pay()], [inv(), inv({ id: 'dec', status: 'sent', paid_amount: 30680 })]), [['p', 'jan', 2600]]);
eq('two equal payments: one advance only', f([pay(), pay(28080, { id: 'q' })], [inv()]), [['p', 'jan', 2600]]);
eq('a ₹0 draft', f([pay(0)], [inv({ taxable: 0, total: 0 })]), []);
eq('months before', f([pay(28080, { paid_on: '2026-09-30' })], [inv()]), []);
eq('other member', f([pay(28080, { member_id: 'x' })], [inv()]), []);
eq('mail', withAdvance('Dear Sir/Madam,\n\nPlease find the attached invoice for the month of Jan-2027\n\nRegards,\nFTG Accounts', { amount: 28080, paid_on: '2026-12-30' }),
  'Dear Sir/Madam,\n\nPlease find the attached invoice for the month of Jan-2027\n\nWe have received your payment of ₹28,080 on 30 December 2026. This invoice is for your records.\n\nRegards,\nFTG Accounts');
console.log(fail ? `${fail} failed` : 'all advance tests passed'); process.exit(fail ? 1 : 0);
