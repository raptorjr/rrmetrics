// Which accounts RR may trade, and what an entry may not do in a Combine or
// XFA. Rules only, no I/O. Design: docs/LIVE-COMBINE-XFA.md.
const {marketSymbol}=require('./marketSymbols');
const {validSize}=require('./topstepSizePlan');
const id=v=>Number.isSafeInteger(v)&&v>0;
// Topstep documents the PRACTICE label, not an account-type field in
// Account/search. The user verified PRAC-V2 is the original provider name
// prefix of their Practice account. Match that bounded prefix (or exact
// PRACTICE), never an editable local display name. A naming convention only.
const practiceProviderName=name=>typeof name==='string'&&(name==='PRACTICE'||/^PRAC-V2(?:-[A-Z0-9]+)*$/i.test(name));
// Combine and XFA accounts the trader has turned trading on for, as the
// server last reported them. A name never puts an account here.
const allowed=new Map();
function setTradingAccounts(connectionId,accounts){
 for(const [key,a] of allowed)if(a.connectionId===connectionId)allowed.delete(key);
 for(const a of accounts??[])if(id(a?.id)&&typeof a.name==='string'&&a.tradingEnabled===true&&(tenthsOf(a.maxMinis)!==null||validSize(a.accountSize)))allowed.set(a.id,{connectionId,name:a.name});
}
// row: the account as TopstepX itself returned it just now.
const mayTrade=row=>practiceProviderName(row?.name)||allowed.get(row?.id)?.name===row?.name&&typeof row?.name==='string';

// Topstep counts contracts in minis: 10 micros are 1, 5 Micro Silver are 1.
// Everything else, Micro Bitcoin and Micro Ether too, counts as a whole one.
const MICROS=new Set(['MNQ','MGC','MES','M2K','MYM','M6A','M6B','M6E','MCL','MNG','MHG']);
const SAME_MARKET={MGC:'GC',MES:'ES',MNQ:'NQ',M2K:'RTY',MYM:'YM',M6A:'6A',M6B:'6B',M6E:'6E',E7:'6E',MCL:'CL',QM:'CL',MNG:'NG',QG:'NG',MHG:'HG',SIL:'SI',MBT:'BTC',MET:'ETH'};
const rootOf=contractId=>{const root=/^CON\.F\.US\.([A-Z0-9]+)\.[A-Z]\d{1,4}$/.exec(contractId??'')?.[1];return root?marketSymbol(root):String(contractId);};
const marketOf=contractId=>{const root=rootOf(contractId);return SAME_MARKET[root]??root;};
// Whole tenths of a mini, so sums stay exact.
const tenthsPer=contractId=>{const root=rootOf(contractId);return MICROS.has(root)?1:root==='SIL'?2:10;};
function tenthsOf(minis){const n=Math.round(minis*10);return typeof minis==='number'&&Number.isFinite(minis)&&n>=1&&n<=1500&&Math.abs(minis*10-n)<1e-6?n:null;}
const minis=tenths=>String(tenths/10);
/** Most contracts of one market that fit in the account's limit. */
const contractsWithin=(maxMinis,contractId)=>Math.floor((tenthsOf(maxMinis)??0)/tenthsPer(contractId));

// One account's book as open positions and orders that can open one. Takes
// TopstepX's own rows and the rows of RR's account snapshot. entryIds: orders
// RR knows as waiting entries. An order against a position that is no larger
// than it can only close, so it is an exit.
const ENTRY=/^rrp-en-/,INNER=/^rrp-in-/;
function accountBook(book,entryIds=new Set()){
 const positions=book.positions.map(p=>({contractId:p.contractId,long:p.type===1||p.side==='Long',size:p.size}));
 const entries=[];
 for(const o of book.orders){
  const buy=o.side===0||o.side==='Buy',size=o.size-(o.fillVolume>0?o.fillVolume:0);
  if(size<=0||o.parentOrderId!=null||INNER.test(o.customTag??''))continue;
  const p=positions.find(p=>p.contractId===o.contractId),exit=!!p&&p.long!==buy&&size<=p.size;
  if(!exit||entryIds.has(o.id)||ENTRY.test(o.customTag??''))entries.push({contractId:o.contractId,buy,size});
 }
 return {positions,entries};
}
// The most that can be open at once: in one contract buying and selling
// cancel out, different contracts add up.
function largestTenths({positions,entries}){
 const sides=new Map(),add=(contractId,long,size)=>{const s=sides.get(contractId)??[0,0];s[long?0:1]+=size;sides.set(contractId,s);};
 for(const p of positions)add(p.contractId,p.long,p.size);
 for(const e of entries)add(e.contractId,e.buy,e.size);
 return [...sides].reduce((n,[contractId,s])=>n+Math.max(...s)*tenthsPer(contractId),0);
}
/** Null when the entry fits, otherwise what to tell the trader. */
// limit: sizeLimit's answer for this account.
function sizeProblem({book,contractId,long,quantity,limit:allowed}){
 const limit=tenthsOf(allowed?.minis);
 if(limit===null)return 'Choose the account size first: Connections > Trading in Combine and XFA. Nothing was sent.';
 const total=largestTenths({positions:book.positions,entries:[...book.entries,{contractId,buy:long,size:quantity}]});
 return total<=limit?null:'That would be '+minis(total)+' minis in this account, waiting orders included. '+(allowed.source==='own'?'Your own limit is ':allowed.source==='combine'?'This Combine allows ':allowed.known?'The Scaling Plan allows ':'RR does not know the last closing balance yet, so it uses the lowest step: ')+minis(limit)+(allowed.source==='plan'&&allowed.known?' today':'')+'. Nothing was sent.';
}
/** others: [{label,book}], every other account that is not Practice. */
function oppositeProblem({others,contractId,long}){
 const market=marketOf(contractId);
 for(const {label,book} of others){
  const p=book.positions.find(p=>p.long!==long&&marketOf(p.contractId)===market),e=p?null:book.entries.find(e=>e.buy!==long&&marketOf(e.contractId)===market);
  if(p)return 'You are '+(p.long?'long':'short')+' '+rootOf(p.contractId)+' in '+label+'. Topstep does not allow opposite positions. Nothing was sent.';
  if(e)return 'A '+(e.buy?'buy':'sell')+' order for '+rootOf(e.contractId)+' is waiting in '+label+'. Topstep does not allow opposite positions. Nothing was sent.';
 }
 return null;
}
// The other accounts from RR's account snapshot, when it is recent and
// complete; null for an account whose book must be read from TopstepX.
function otherAccounts({snapshot,accountId,entryIds,now,maxAgeMs=45000}){
 const age=now-(snapshot?.accountReceivedAt??0);
 return (snapshot?.accounts??[]).filter(a=>a.id!==accountId&&!practiceProviderName(a.name)).map(a=>{
  const row=snapshot.snapshots?.find(s=>s.accountId===a.id),usable=age>=0&&age<=maxAgeMs&&!!row&&!row.error&&Array.isArray(row.positions)&&Array.isArray(row.orders);
  return {id:a.id,label:a.displayName??a.name,book:usable?accountBook(row,entryIds):null};
 });
}
// Asked just before an entry is sent, with TopstepX's own book of this
// account. Other accounts come from RR's live account data; TopstepX itself is
// asked when that is missing, and once more before an entry is refused.
function createEntryCheck({accountId,contractId,getLimit,getSnapshot,getEntryIds=()=>new Set(),readBook,now=Date.now}){
 return async({book,direction,quantity})=>{
  const long=direction==='long',entryIds=getEntryIds();
  const size=sizeProblem({book:accountBook(book,entryIds),contractId,long,quantity,limit:getLimit()});
  if(size)return size;
  const snapshot=getSnapshot();
  if(!snapshot?.accounts?.some(a=>a.id===accountId))return UNREAD;
  for(const other of otherAccounts({snapshot,accountId,entryIds,now:now()})){
   const problem=bookOf=>oppositeProblem({others:[{label:other.label,book:bookOf}],contractId,long});
   if(other.book&&!problem(other.book))continue;
   let fresh;try{fresh=accountBook(await readBook(other.id),entryIds);}catch{return UNREAD;}
   const found=problem(fresh);if(found)return found;
  }
  return null;
 };
}
const UNREAD='RR could not check your other accounts for opposite positions. Nothing was sent.';
module.exports={createEntryCheck,practiceProviderName,setTradingAccounts,mayTrade,marketOf,tenthsOf,contractsWithin,accountBook,largestTenths,sizeProblem,oppositeProblem,otherAccounts};
