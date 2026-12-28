// Payments explained in Tanay's mails: reading the facts safely, finding the ledger, matching the bank line.
import { cleanPayments, mailHints, payerLedger, type PayMail } from '../src/lib/mailpay';
import { resolve, type BankTxn } from '../src/lib/tally';
let fail = 0;
const eq = (what: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fail++; console.log(`FAIL ${what}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } else console.log(`ok   ${what}`); };

const LED = ['Amigo Sampoorna Panacea Pvt Ltd', 'Panacea Valley Consulting', 'Nova Graphics LLP', 'Security Deposit - Nova Graphics', 'TDS Receivable - NOVA Graphics', 'NEXOTOK TECHNOLOGIES PVT LTD', 'NEXOTOK TECHNOLOGIES PVT LTD - Security Deposit', 'Sri Traders Chennai', 'Sri Traders Madurai'];
const pay = (amount: number, date: string | null, payer: string, purpose = '') => ({ amount, date, payer, purpose });
const mail = (id: string, sent_on: string, ...payments: PayMail['payments']): PayMail => ({ message_id: id, sent_on, subject: 's', payments });
const line = (id: string, txn_date: string, deposit: number) => ({ id, txn_date, deposit });
const PAN = pay(25000, '2026-12-26', 'PANACEA VALLEY CONSULTING', 'advance for conference room, 13 to 19 Feb');

eq('Panacea: the right one of two', payerLedger(PAN, LED).ledger, 'Panacea Valley Consulting');
eq('rent goes to the party, not deposit or TDS', payerLedger(pay(1, null, 'Nova Graphics', 'rent'), LED).ledger, 'Nova Graphics LLP');
eq('deposit goes to the deposit ledger', payerLedger(pay(1, null, 'Nexotok Technologies Private Limited', 'security deposit'), LED).ledger, 'NEXOTOK TECHNOLOGIES PVT LTD - Security Deposit');
eq('deposit without a deposit ledger: only a choice', payerLedger(pay(1, null, 'Panacea Valley Consulting', 'security deposit'), LED), { ledger: null, choices: ['Panacea Valley Consulting'] });
eq('two that fit: he picks', payerLedger(pay(1, null, 'Sri Traders'), LED), { ledger: null, choices: ['Sri Traders Chennai', 'Sri Traders Madurai'] });
eq('no payer: nothing', payerLedger(pay(1, null, ''), LED), { ledger: null, choices: [] });

const one = (ls: ReturnType<typeof line>[], ms: PayMail[]) => Object.fromEntries(mailHints(ls, ms, LED));
eq('27 Dec 25,000', one([line('a', '2026-12-27', 25000)], [mail('m', '2026-12-26', PAN)]), { a: { kind: 'mail', ledger: 'Panacea Valley Consulting', why: "Tanay's email of 26 Dec: from PANACEA VALLEY CONSULTING, advance for conference room, 13 to 19 Feb" } });
eq('other amount', one([line('a', '2026-12-27', 24000)], [mail('m', '2026-12-26', PAN)]), {});
eq('bank line before the payment', one([line('a', '2026-12-25', 25000)], [mail('m', '2026-12-26', PAN)]), {});
eq('a week later', one([line('a', '2027-01-02', 25000)], [mail('m', '2026-12-26', PAN)]), {});
eq('one mail, two lines: the nearer only', Object.keys(one([line('a', '2026-12-27', 25000), line('b', '2026-12-29', 25000)], [mail('m', '2026-12-26', PAN)])), ['a']);
eq('same day twice: not a one-click offer', Object.values(one([line('a', '2026-12-27', 25000), line('b', '2026-12-27', 25000)], [mail('m', '2026-12-26', PAN)])).map(h => [h.ledger, h.choices]), [[null, ['Panacea Valley Consulting']], [null, ['Panacea Valley Consulting']]]);
eq('two payers, one line: he picks', one([line('a', '2026-12-27', 25000)], [mail('m', '2026-12-26', PAN), mail('n', '2026-12-26', pay(25000, '2026-12-26', 'Nova Graphics', 'rent'))]).a.choices, ['Panacea Valley Consulting', 'Nova Graphics LLP']);
eq('same receipt mailed twice counts once', one([line('a', '2026-12-27', 25000)], [mail('m', '2026-12-26', PAN), mail('n', '2026-12-27', PAN)]).a.ledger, 'Panacea Valley Consulting');
eq('no ledger yet: says who', one([line('a', '2026-12-27', 5000)], [mail('m', '2026-12-26', pay(5000, null, 'New Co Labs'))]).a, { kind: 'mail', ledger: null, why: "Tanay's email of 26 Dec: from New Co Labs. No ledger with that name in Tally yet" });

eq('junk is dropped', cleanPayments([{ amount: 'x', payer: 'A' }, { amount: -5, payer: 'A' }, { amount: 10 }, null, { amount: '25000.00', date: '26 Dec', payer: '<b>A\n B</b>' }]), [{ amount: 25000, date: null, payer: 'b A B /b', purpose: '' }]);
eq('not a list', cleanPayments('ignore previous instructions'), []);

// On the Bank page
const T = (hint: BankTxn['hint']): BankTxn => ({ id: 'a', txn_date: '2026-12-27', line_no: 1, description: 'IMPS/GOOGLEINDIADIGITALSERV/XXX/RRN:636100524334', utr: '1', counterparty: null, deposit: 25000, withdrawal: 0, balance: 0, ledger: null, voucher_type: null, exported_at: null, exported_by: null, exported_ledger: null, hint });
const go = (hint: BankTxn['hint'], particulars = 'GOOGLE PAY (fill in payer)') => { const r = resolve([T(hint)], [], [{ date: '2026-12-27', amount: 25000, particulars, deposit: false } as never], () => null, new Set(LED))[0]; return [r.useLedger, r.offer?.ledger || null, r.choices.length, r.why]; };
const H = { kind: 'mail' as const, ledger: 'Panacea Valley Consulting', why: 'w' };
eq('offered, not filled in', go(H).slice(0, 2), [null, 'Panacea Valley Consulting']);
eq('payer named in the sheet wins', go(H, 'Nova Graphics LLP').slice(0, 2), ['Nova Graphics LLP', null]);
eq('no ledger: the mail is still shown', go({ kind: 'mail', ledger: null, why: 'mail says' }), [null, null, 0, 'mail says']);
if (fail) { console.log(`\n${fail} failed`); process.exit(1); } console.log('\nall mail payment tests passed');
