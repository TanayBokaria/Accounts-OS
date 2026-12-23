// Replays past months week by week: what the rules and hints would have said, against Tally. Argument: a saved execute_sql result with {entries,sales,ledgers}.
import { readFileSync } from 'fs';
import * as N from '../src/lib/banklearn';
import { hinter, oddNote } from '../src/lib/hints';
import { ruleMatches } from '../src/lib/tally';
const r=JSON.parse(readFileSync(process.argv[2],'utf8')).result; const a=r.indexOf('[{"j"'), z=r.lastIndexOf('}]\n</untrusted'); let j=JSON.parse(r.slice(a,z+2))[0].j; j=j.j||j;
const D=(x:number)=>new Date(x).toISOString().slice(0,10);
for(const [name,id] of [['FTG','51d4588e-61ed-4615-8595-9c0b1cd2fec6'],['TSB','98427753-2e29-4323-8626-32a913cb3f3c']]){
 const all:any[]=N.learningPairs(j.entries.filter((x:any)=>x.eid===id),[],'2026-04-01'); const L=j.ledgers.filter((x:any)=>x[0]===id).map((x:any)=>x[1]);
 const sales=j.sales.filter((x:any)=>x[0]===id).map((x:any)=>({number:x[1],date:x[2],party:x[3],total:+x[4]}));
 const S:any={},ex:any={}; const add=(k:string,ok:boolean,p:any,g:any)=>{const s=S[k]||(S[k]=[0,0]);s[ok?0:1]++;if(!ok)(ex[k]||(ex[k]=[])).push(`${p.t.txn_date} ${p.t.deposit||-p.t.withdrawal} [${p.t.description.slice(-75)}] said ${g} was ${p.e.ledgers.map((l:any)=>l.ledger).join(' + ')}`);}; let n=0;
 for(let d=Date.parse('2026-07-01');d<Date.parse('2026-12-23');d+=7*864e5){
  const w=(p:any)=>p.t.txn_date<D(d)&&p.t.txn_date>=D(d-180*864e5); const tr=all.filter(p=>p.ledger&&w(p)); const rs=N.learnRules(tr,[]).sort((a:any,b:any)=>b.key.length-a.key.length);
  const h=hinter(all.filter(w).map(p=>({date:p.t.txn_date,dir:p.dir,description:p.t.description,amount:p.t.deposit||p.t.withdrawal,ledgers:p.e.ledgers.map((l:any)=>l.ledger)})),L,sales);
  for(const p of all.filter(p=>p.t.txn_date>=D(d)&&p.t.txn_date<D(d+7*864e5))){ n++; const q=rs.find((q:any)=>q.dir===p.dir&&ruleMatches(q.key,p.c)); const g=h(p.t); const truth=p.ledger;
   if(q){ const ok=q.ledger===truth; const o=oddNote(p.t.description,q.key,q.ledger); add(o?'rule, odd note':'rule',ok,p,q.ledger+(o?' <'+o+'>':'')); if(g?.kind==='invoice'&&g.ledger!==q.ledger) add('rule vs invoice clash (rule right?)',ok,p,q.ledger+' / inv '+g.ledger); continue; }
   if(!g){S.blank=(S.blank||0)+1; continue;} if(g.ledger) add('hint '+g.kind,g.ledger===truth,p,g.ledger); else add('choices '+g.kind,g.choices!.includes(truth),p,g.choices!.join(' / ')); }}
 console.log('\n##',name,n,S); for(const k in ex) console.log('-',k,ex[k].length+'\n   '+ex[k].slice(-14).join('\n   '));
}
