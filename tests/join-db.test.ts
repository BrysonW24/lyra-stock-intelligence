import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFileSync,readFileSync} from 'node:fs';
import {it,expect,vi} from 'vitest';
import {parseBrokerCsv} from '@/lib/portfolio-import/parse';
import {soldLots} from '@/lib/true-return/sold-lots';
import {POST} from '@/app/api/portfolio/import/route';
const folder=process.env.E!, out=process.env.OUT!;
const inputs=JSON.parse(readFileSync(folder+'/inputs.json','utf8'));
const events:any[]=[], calls:any[]=[];
let missing=false, malformed=false;
let owner=1, lose='', stage='', barrier:any=null, missed=0;
const uid=(n:number)=>n>15?'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0'):'88888888-8888-8888-8888-888888888888'.replace(/8/g,n.toString(16));
function pairRendezvous(table:string) {
 let resolve:()=>void;
 const complete=new Promise<void>(r=>{resolve=r});
 let arrivals=0;
 return async(name:string)=>{if(name!==table)return;if(++arrivals===2)resolve!();await complete};
}
function client(){
 const who=owner;
 return {auth:{getUser:async()=>({data:{user:{id:uid(who)}}})},rpc:async(name:string,args:any)=>{
    if(barrier)await barrier('rpc');
    if(missing)return {data:null,error:{code:'PGRST202',message:'function missing'}};
    const q={who,table:'portfolio_positions',op:'rpc',function:name,args};
    const {stdout}=await promisify(execFile)('/opt/homebrew/bin/python3',['-B',folder+'/variant_bridge.py',JSON.stringify(q)],{env:{NODE_ENV:'test',HOME:process.env.HOME,PATH:process.env.PATH,PYTHONPATH:process.env.PYTHONPATH,LC_ALL:'C'},timeout:8000});
    const v=JSON.parse(stdout);
    events.push({stage,who,op:'rpc',name,success:v.data,error:v.error});
    if(lose==='portfolio_positions'&&v.data?.inserted){lose='';missed++;return {data:null,error:{message:'simulated missing response'}}}
    if(malformed)return {data:{inserted:0},error:null};
    if(name==='save_imported_sales' && lose==='sold_lots'&&!v.error){lose='';missed++;return {data:null,error:{message:'simulated missing reply'}}}
    return v;
 },from:(table:string)=>{
   const q:any={who,table,where:{},op:'select',limit:1000,offset:0,single:false};
   const chain:any={select:(fields:string)=>{q.fields=fields||'';return chain},eq:(k:string,v:any)=>{q.where[k]=v;return chain},is:(k:string,v:any)=>{q.where[k]=v;return chain},
     order:(k:string)=>{expect(k).toBe('id');return chain},range:(l:number,r:number)=>{q.offset=l;q.limit=r-l+1;return chain},
     in:(k:string,ids:string[])=>{expect(k).toBe('id');q.ids=ids;return chain},
     update:(patch:any)=>{q.op='update';q.patch=patch;return chain},
     insert:(rows:any)=>{q.op='insert';q.rows=Array.isArray(rows)?rows:[rows];return chain},single:()=>{q.single=true;return chain},
     then:(ok:any,bad:any)=>(async()=>{
       const {stdout}=await promisify(execFile)('/opt/homebrew/bin/python3',['-B',folder+'/variant_bridge.py',JSON.stringify(q)],{env:{NODE_ENV:'test',HOME:process.env.HOME,PATH:process.env.PATH,PYTHONPATH:process.env.PYTHONPATH,LC_ALL:'C'},timeout:8000});
       const v=JSON.parse(stdout);events.push({stage,who,op:q.op,table,error:v.error,rows:Array.isArray(v.data)?v.data.length:(v.data?1:0)});
       if(barrier && q.op==='select')await barrier(table);
       if(q.op==='insert'&&!v.error&&lose===table){lose='';missed++;return {data:null,error:{message:'simulated missing response'}}}
       return v;
     })().then(ok,bad)};
   return chain;
 }}
}
vi.mock('@/lib/supabase/ticker',()=>({ensureTickerExists:async(symbol:string)=>({ok:true,symbol})}));
vi.mock('@/lib/supabase/server',()=>({createSupabaseServerClient:async()=>client()}));
import { removeSales } from '@/lib/portfolio-import/saved-sales';
import {PUT, GET} from '@/app/api/portfolio/route';
import {GET as getSales} from '@/app/api/portfolio/sales/route';
function payload(id:string){
 const p=parseBrokerCsv(inputs.find((r:any)=>r.id===id).csv);
 if(!p.ok) throw Error(id)
 return {holdings:p.rows,sales:soldLots(p.sales,p.salesWithNoPurchase)}
}
async function send(body:any,expected=200){
 const status=await POST(new Request('http://offline.invalid/api/portfolio/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}) as never);
 const result=await status.json();calls.push({stage,owner,path:'import',status:status.status,result});
 writeFileSync(out+'/route.json',JSON.stringify({events,calls,missed},null,2));expect(status.status).toBe(expected);return result;
}
async function race(n:number,name:string,body:any,table='portfolio_positions'){
 owner=n;stage=name;barrier=pairRendezvous(table);
 try{return await Promise.all([send(body),send(body)])}finally{barrier=null}
}
it('pinned importer with local PostgreSQL socket, two readers and separate collision controls',async()=>{
 vi.stubGlobal('fetch',()=>{throw new Error('offline')})
 const one=payload('S01'),four=payload('S04');
 for(const n of [1,2]){
  owner=n;stage='first-'+n;lose=n===1?'portfolio_positions':'';
  const reply=await send(one);expect(reply.added).toBe(n===1?0:1);
  if(n===1)expect(reply.checkHoldings).toEqual(['CBA.AX']);
  expect((await race(n,'retry-'+n,one)).map(r=>r.added)).toEqual([0,0]);
  stage='partial-'+n;lose=n===1?'sold_lots':'';
  const partial=await send(four);expect(partial.added).toBe(1);expect(partial.sales.lost).toEqual(n===1?['BHP.AX']:[]);
  if(n===1){expect(partial.sales.uncertain).toEqual(['BHP.AX']);expect((await read()).sales).toHaveLength(1)}
  const again=await race(n,'repeat-partial-'+n,four,'sold_lots');expect(again.map(r=>r.sales.already)).toEqual([1,1]);
 }
 expect(missed).toBe(2);
 await race(3,'cold-dated',one);
 await race(4,'cold-sale',{holdings:[],sales:four.sales},'sold_lots');
 owner=5;stage='unsupported';await send(payload('S20'));stage='unsupported-retry';await send(payload('S20'));
 const oneRace=await race(6,'cold-undated',{holdings:one.holdings.map(r=>({...r,purchaseDate:null})),sales:[]});
 expect(oneRace.map(r=>r.added).sort()).toEqual([0,1]);
 expect(oneRace.filter(r=>r.held.includes('CBA.AX'))).toHaveLength(1);
 const raw=parseBrokerCsv('Code,Avail Units,Purchase($),Last($)\nCBA,5,100.000,120.000');
 if(!raw.ok)throw Error('holdings did not parse');
 expect(raw.rows).toEqual([{symbol:'CBA.AX',quantity:5,averageBuyPrice:100,brokerageFee:0}]);
 const csvRace=await race(7,'csv-no-date',{holdings:raw.rows,ifHeld:'skip',replace:[]});
 expect(csvRace.map(r=>r.added).sort()).toEqual([0,1]);
 expect(csvRace.filter(r=>r.held.includes('CBA.AX'))).toHaveLength(1);
 await race(8,'numbered-sale',{holdings:[],sales:four.sales.map(x=>({...x,tradeNumber:'OFFLINE-001'}))},'sold_lots');
},60000)

async function put(body:any){
 const r=await PUT(new Request('http://offline.invalid/api/portfolio',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body)}) as never)
 const result=await r.json();
 calls.push({stage,owner,path:'PUT',status:r.status,result});flush();
 return result;
}
function flush(){writeFileSync(out+'/route.json',JSON.stringify({events,calls,missed},null,2))}
async function read(){
 const r=await GET(),s=await getSales();
 const result=await r.json(),sale=await s.json();
 calls.push({stage,owner,path:'read',status:r.status,result,sale});flush();
 expect(result.ok).toBe(true);expect(sale.ok).toBe(true)
 return {held:result.held,sales:sale.sales}
}
it('one stored ledger under competing save paths, retries and corrections',async()=>{
 vi.stubGlobal('fetch',()=>{throw Error('offline')})
 const one=payload('S01'),four=payload('S04');
 const undated={holdings:one.holdings.map(x=>({...x,purchaseDate:null})),sales:[]}
 for(const n of [1,2,9,10,11,12]){
  owner=n;stage='owner-start-'+n;const initial=await read();
  if(n<3){expect(initial.held.sort()).toEqual(['BHP.AX','CBA.AX']);expect(initial.sales).toHaveLength(1);continue}
  expect(initial.held).toEqual([]);expect(initial.sales).toEqual([]);
  stage='cross-'+n;barrier=pairRendezvous('rpc')
  try{
    const use=n===11?undated:one;
    const [a,b]=await Promise.all([put(use),n===9?put(one):send(n===12?undated:use)])
    expect(a.inserted+(n===9?b.inserted:b.added)).toBe(1)
  }finally{barrier=null}
  stage='after-'+n;expect((await read()).held).toEqual(['CBA.AX'])
  expect((await put(one)).inserted).toBe(0)
 }
 owner=13;stage='original';await send(one);
 const correction={...one,holdings:one.holdings.map(x=>({...x,averageBuyPrice:101})),replace:['CBA.AX']};
 stage='correct';await send(correction);stage='correct-retry';await send(correction)
 stage='replay-earlier';await send(one);await put(one)
 stage='sale-original';await send(four);await read()
 const p=parseBrokerCsv(inputs.find((x:any)=>x.id==='S04').csv.replace('45.00,0.00,90.00','46.00,0.00,92.00'))
 if(!p.ok)throw Error('correction parse')
 const corrected={holdings:p.rows,sales:soldLots(p.sales,p.salesWithNoPurchase)}
 stage='sale-change';expect((await send(corrected)).sales.review).toEqual(['BHP.AX'])
 const after=await read();expect(after.sales.map((x:any)=>x.price)).toEqual([45])
 stage='mark-original-undone'
 const mark=await removeSales(client() as never, uid(owner), [after.sales[0].id])
 calls.push({stage,owner,path:'mark',result:mark});flush()
 expect(mark.ok).toBe(true);expect((await read()).sales).toEqual([])
 stage='sale-confirm';const confirmed=await send(corrected);expect(confirmed.sales.added).toBe(1)
 expect((await read()).sales.map((x:any)=>x.price)).toEqual([46])
 stage='sale-retry';await send(corrected);await read()
 stage='sale-earlier';expect((await send(four)).sales.review).toEqual(['BHP.AX']);expect((await read()).sales.map((x:any)=>x.price)).toEqual([46])
 owner=14;stage='legacy';await put(one);expect((await send(one)).failed[0].reason).toContain('currency');await read();
 owner=15;stage='missing-function';missing=true;await put(one);await send(one);missing=false;
 expect((await read()).held).toEqual([]);
 stage='mixed-batch';await put({holdings:[...one.holdings,...undated.holdings]});
 await send({holdings:[...one.holdings,...undated.holdings]});expect((await read()).held).toEqual([])
 stage='put-ack-lost';lose='portfolio_positions';expect((await put(one)).ok).toBe(false);
 expect((await read()).held).toEqual(['CBA.AX'])
 stage='put-bad-reply';malformed=true;expect((await put(one)).ok).toBe(false);malformed=false;
 stage='put-retry';expect((await put(one)).inserted).toBe(0);expect(missed).toBe(3)
 owner=9;stage='two-confirmed';
 const both=parseBrokerCsv(inputs.find((x:any)=>x.id==='S04').csv+'\n09/12/2026,C404,Sell,BHP,BHP Group,2,46.00,0.00,92.00')
 if(!both.ok)throw Error('two distinct sales')
 const batch={holdings:both.rows,sales:soldLots(both.sales,both.salesWithNoPurchase)}
 expect((await send(batch)).sales.added).toBe(2);expect((await send(batch)).sales.already).toBe(2)
 expect((await read()).sales.map((x:any)=>x.price).sort()).toEqual([45,46]);
 const withName=(symbol:string,averageBuyPrice=100)=>({...one.holdings[0],symbol,averageBuyPrice})
 owner=16;stage='two-edit-start';await send({holdings:[withName('CBA.AX')]})
 const change=(price:number)=>({holdings:[withName('CBA.AX',price)],replace:['CBA.AX']})
 stage='two-edits';barrier=pairRendezvous('portfolio_positions')
 let edits;
 try{edits=await Promise.all([send(change(101)),send(change(102))])}finally{barrier=null}
 expect(edits.filter(e=>e.ok)).toHaveLength(1)
 expect(edits.find(e=>!e.ok).failed[0].reason).toContain('changed')
 stage='retry-winner';expect((await send(change(edits[0].ok?101:102))).ok).toBe(true)
 owner=17;stage='rollback-start';await send({holdings:[withName('CBA.AX')]})
 stage='force-rollback';
 const failed=await client().rpc('replace_imported_holding',{p_symbol:'CBA.AX',p_seen:await readRows('CBA.AX'),p_rows:[101,-2].map(n=>({quantity:5,average_buy_price:n,brokerage_fee:2,purchase_date:'2026-12-01'}))})
 flush();expect(failed.error.code).toBe('22023')
 owner=12;stage='us-lot';expect((await put({holdings:[withName('NVDA')]})).inserted).toBe(1)
 stage='two-known-lots';expect((await put({holdings:[withName('BHP.AX',40),withName('BHP.AX',41)]})).inserted).toBe(2)
 for(const n of [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18]){
   owner=n;stage='last-read-'+n;const r=await read()
   calls.push({owner,stage,path:'details',held:r.held,sales:r.sales,rows:await readRows()});flush()
 }
},115000)
async function readRows(symbol?:string){
 const q=client().from('portfolio_positions').select('id,symbol,quantity,average_buy_price,purchase_date,brokerage_fee,currency,is_active,target_allocation_pct,stop_loss_price,take_profit_price,notes').eq('user_id',uid(owner))
 if(symbol)q.eq('symbol',symbol)
 const result=await q;expect(result.error).toBeNull()
 return result.data;
}

it('records stored rows from the 20 original fictional statements twice',async()=>{
 vi.stubGlobal('fetch',()=>{throw Error('offline')})
 const cases:any[]=[]
 async function snapshot(){
  const positions=await readRows()
  const sold=await client().from('sold_lots').select('id,user_id,symbol,currency,quantity,bought_on,cost,sold_on,proceeds,source,trade_number,fingerprint,piece,undone_at').eq('user_id',uid(owner))
  expect(sold.error).toBeNull()
  return {positions,sales:sold.data}
 }
 for(const [i,input] of inputs.entries()){
  owner=i+19
  stage=input.id+'-first'
  const body=payload(input.id)
  const a=await send(body,input.id==="S19"?400:200)
  const first=await snapshot()
  stage=input.id+'-repeat'
  const b=await send(body,input.id==="S19"?400:200)
  const retry=await snapshot()
  cases.push({id:input.id,owner,first,retry,a,b})
  writeFileSync(out+'/ledger20.json',JSON.stringify(cases,null,2))
  expect(retry).toEqual(first)
  if(input.id==="S19"){expect(b.ok).toBe(false);expect(retry).toEqual({positions:[],sales:[]});continue}
  expect(b.added).toBe(0);expect(b.sales?.added??0).toBe(0)
 }
 expect(cases).toHaveLength(20)
},110000)
