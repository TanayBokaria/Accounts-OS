// Two identical cash deposits, one of them posted: the other must stay open. No database.
import { matchKnownFirst } from '../src/lib/banklearn';
const t = (id: string, exported_at: string | null) => ({ id, txn_date: '2026-12-25', description: 'CASH DEP-SELF-FIND THE GAP-ANNANAGAR', deposit: 1000, withdrawal: 0, exported_at });
const e = (guid: string) => ({ guid, vdate: '2026-12-25', vtype: 'Bank Receipt', narration: 'CASH DEP-SELF-FIND THE GAP-ANNANAGAR', amount_in: 1000, amount_out: 0, ledgers: [], cancelled: false });
const run = (txns: ReturnType<typeof t>[], es: ReturnType<typeof e>[]) => matchKnownFirst(txns as never, es as never).map(p => (p.t as unknown as { id: string }).id).sort().join();
const got = [run([t('a', null), t('b', 'x')], [e('1')]), run([t('a', 'x'), t('b', null)], [e('1')]), run([t('a', null), t('b', 'x')], [e('1'), e('2')]), run([t('a', null), t('b', null)], [e('1')])];
const ok = JSON.stringify(got) === JSON.stringify(['b', 'a', 'a,b', 'a']);
console.log(ok ? 'all twin tests passed' : 'FAIL ' + JSON.stringify(got)); process.exit(ok ? 0 : 1);
