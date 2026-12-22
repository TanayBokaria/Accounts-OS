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
import { matchLines } from '../src/lib/banklearn';
{ // Same amount, same day: the bank reference decides, never the order (TSB 31 Oct salary advances).
  const line=(id:string,ref:string,who:string)=>({id,txn_date:'2026-10-31',description:`IMPS/NA/XXXX1/RRN:${ref}/1/BANK/${who}/Oct26 Salary Adv`,deposit:0,withdrawal:20000,exported_at:null});
  const entry=(guid:string,n:string)=>({guid,vdate:'2026-10-31',vtype:'Payment',narration:n+'\tYESMI1',amount_in:0,amount_out:20000,ledgers:[{ledger:guid,amount:-20000}],cancelled:false});
  const P=line('p','630491393862','Parimala'),K=line('k','630491393855','komathi');
  const m=(xs:any[],es:any[])=>matchLines(xs,es).map(x=>x.t.id+x.e.guid).sort().join();
  t('reference decides',m([P,K],[entry('K',K.description),entry('P',P.description)]),'kK,pP');
  t('different reference is not a match',m([P],[entry('K',K.description)]),'');
  t('typed narration still pairs by amount',m([P],[entry('X','salary advance')]),'pX');
}
