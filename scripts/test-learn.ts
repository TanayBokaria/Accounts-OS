// Run: node --import <tsx loader> --conditions=react-server scripts/test-learn.ts
import { learnRules, streakLedger } from '../src/lib/banklearn';
import { compact } from '../src/lib/tally';
const mk=(ls:string[],note=(i:number)=>'Bakery exp')=>ls.map((l,i)=>{const d=`IMPS/NA/XXXX6529/RRN:63556357685${i}/96989913211200000${i}/HDFC BANK/G RAJARAMAN/${note(i)}`;return {t:{id:''+i,txn_date:`2026-0${1+Math.floor(i/9)}-1${i%9}`,description:d,deposit:0,withdrawal:1,exported_at:null},e:{} as any,dir:'out' as const,c:compact(d),ledger:l,vtype:'Payment'}});
const t=(n:string,g:any,w:any)=>console.log(g===w?'ok  ':'FAIL',n,g);
t('one old exception',streakLedger(mk(['R','B','R','R','R','R','R','R'])),'R');
t('clean switch',streakLedger(mk(['A','A','A','A','B','B','B','B','B'])),'B');
t('only 4 after switch',streakLedger(mk(['A','A','A','A','B','B','B','B'])),null);
t('alternating',streakLedger(mk(['A','B','A','B','A','B','B','B','B','B'])),null);
t('explained by note',streakLedger(mk(['R','B','R','R','R','R','R','R'],i=>i===1?'Salary Adv':'Salary')),null);
t('rule learned',learnRules(mk(['R','B','R','R','R','R','R','R']),[]).map(r=>r.ledger).join(),'R');
