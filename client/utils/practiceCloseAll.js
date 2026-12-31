// Close all (owner decision 2026-12-23): Practice only, started by an explicit
// press (or as the reviewed last step of the independent-order tests). It
// deliberately does not depend on RR's stored order state, the submission lock
// or the account mirror: every decision comes from a fresh provider read of the
// whole account. It only cancels orders and closes positions; it can never
// place an order. Runs on the user's own device, never on the server.
const {post}=require('./liveDiagnostics');
const {practiceEligibility,sendPracticeMutation}=require('./projectxPracticeExecution');
const {asWorkingOrder}=require('./joinOrders');
const MAX_ROUNDS=3,SETTLE_MS=1500,CONFIRM_MS=1500;
// A close is only repeated when the position is still there this long after the
// previous close, so a slow fill is not closed twice.
const CLOSE_WAITS=Object.freeze([400,800,1500,2000,3000]);
const id=n=>Number.isSafeInteger(n)&&n>0;
const contract=v=>typeof v==='string'&&/^CON\.[A-Z0-9]+\.[A-Z0-9]+\.[A-Z0-9]+\.[A-Z]\d{1,4}$/.test(v);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const limited=e=>/HTTP 429/.test(e?.message??'')||e?.report?.httpStatus===429;
// Direct provider access for one Practice account on this device.
function createPracticeDirectIo({accountId,getToken,authorize,fetcher=fetch}){
 if(!id(accountId)||typeof getToken!=='function'||typeof authorize!=='function')throw Error('Practice device access unavailable.');
 // Always the provider's own account list: refuses anything but Practice.
 async function verifyPractice(){
  const token=await getToken(),r=await post('Account/search',{onlyActiveAccounts:true},token,null,fetcher);
  if(!practiceEligibility(r?.accounts,accountId))throw Error('Not a verified trading account.');
 }
 // Whole account, minimal validation: unusual rows must not block closing.
 // Rows that cannot be identified make the read fail instead of looking flat.
 async function readBook(){
  const token=await getToken();
  const [open,net]=await Promise.all([
   post('Order/v2/query',{filter:{accountId,statuses:[1,6,7,8]},pageSize:500,pageOffset:0,includeTotalCount:true},token,null,fetcher),
   post('Position/searchOpen',{accountId},token,null,fetcher)
  ]);
  const orders=open?.orders,positions=net?.positions;
  if(!Array.isArray(orders)||open.totalCount!==orders.length||!Array.isArray(positions)||orders.some(o=>!id(o?.id)||o.accountId!==accountId||!contract(o.contractId))||positions.some(p=>p?.accountId!==accountId||!contract(p.contractId)||!id(p.size)||![1,2].includes(p.type)))throw Error('Complete account state unavailable.');
  return {orders:orders.map(o=>({...asWorkingOrder(o)})),positions:positions.map(p=>({...p}))};
 }
 // What became of one order that is no longer working.
 async function readOrder(orderId){
  const r=await post('Order/searchById',{accountId,orderId},await getToken(),null,fetcher),o=r?.order;
  if(o?.id!==orderId||o.accountId!==accountId||!Number.isInteger(o.status))throw Error('Order state unavailable.');
  return {...o};
 }
 async function send(route,body){
  if(body.accountId!==accountId)throw Error('Account mismatch.');
  return sendPracticeMutation(route,body,await getToken(),null,fetcher);
 }
 return Object.freeze({accountId,verifyPractice,readBook,readOrder,send,authorize});
}
function createPracticeCloseAll({io,delay=wait,clock=()=>Date.now()}){
 let current=null;
 const flat=b=>b.positions.length===0&&b.orders.length===0;
 async function run(){
  const started=clock();let closes=0,cancels=0,refused=0,rounds=0,book=null;
  const done=(status,message)=>({status,message,rounds,closes,cancels,refused,remainingPositions:book?.positions.length??null,remainingOrders:book?.orders.length??null,durationMs:Math.round(clock()-started)});
  // Reads may be repeated; a rate limit gets time to clear.
  const read=async()=>{for(let i=0;;i++){try{book=await io.readBook();return book;}catch(e){book=null;if(i>=4)throw e;await delay(limited(e)?5000*(i+1):1000);}}};
  const send=async(route,body)=>{try{const r=await io.send(route,body);if(r?.success===true&&r.errorCode===0)return true;refused++;return false;}catch(e){refused++;if(limited(e))await delay(5000);return false;}};
  try{
   for(let i=0;;i++){try{await io.verifyPractice();break;}catch(e){if(i>=2||/Not a verified/.test(e?.message??''))throw e;await delay(limited(e)?5000*(i+1):1000);}}
  }catch{return done('refused','Nothing was sent: RR could not verify that it may trade this account. Use TopstepX.');}
  try{
   await read();
   while(!flat(book)&&rounds<MAX_ROUNDS){
    if(await io.authorize()!==true)return done('refused','RR trading is locked on this device. Unlock RR or close in TopstepX.');
    rounds++;
    // Positions first: if anything interrupts this, the protective orders
    // are still working instead of leaving an unprotected position.
    for(const p of book.positions){closes++;await send('Position/closeContract',{accountId:io.accountId,contractId:p.contractId});}
    // Entry parents before attached children, which end with their parent.
    const orders=[...book.orders].sort((a,b)=>(a.parentOrderId!=null)-(b.parentOrderId!=null));
    for(const o of orders){cancels++;await send('Order/cancel',{accountId:io.accountId,orderId:o.id});}
    const closed=book.positions.length>0;
    await delay(SETTLE_MS);await read();
    if(closed)for(const ms of CLOSE_WAITS){if(!book.positions.length)break;await delay(ms);await read();}
   }
   // One flat read can precede a late fill, so require a second one.
   if(flat(book)){await delay(CONFIRM_MS);await read();}
   return flat(book)?done('flat',rounds?'Account verified flat with no working orders.':'Account was already flat with no working orders.'):done('not-flat','Not flat. Close the rest in TopstepX now.');
  }catch{return done('unknown','RR could not confirm the account state. Check TopstepX now.');}
 }
 // One run at a time: a second press joins the first, never a double close.
 return Object.freeze({run:()=>current??=run().finally(()=>{current=null;}),running:()=>!!current});
}
module.exports={createPracticeDirectIo,createPracticeCloseAll,MAX_ROUNDS};
