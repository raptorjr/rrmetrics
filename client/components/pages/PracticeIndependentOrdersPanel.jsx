const React=require('react');
const {useState}=React;
const {TESTS}=require('../../utils/practiceIndependentOrders');
const row=o=>o.label+' '+o.size+(o.ticks===null?'':' @ '+(o.ticks>0?'+':'')+o.ticks);
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
// The newest tests are shown first; the rest sit under Earlier tests.
const CURRENT=['join','trail','waiting'],NEWEST=TESTS.filter(t=>t.group==='join').map(t=>t.id);
const mark=t=>t.status==='failed'?'✗ ':t.status==='answered'?'✓ ':t.status==='stopped'?'– ':'';
// Tap-only so it can be run from the phone: no JSON to paste.
function PracticeIndependentOrdersPanel({enabled,blockedReason,active,result,onRun,onStop}){
 const [expanded,setExpanded]=useState(false),[side,setSide]=useState('buy'),[ready,setReady]=useState(false),[selected,setSelected]=useState(()=>NEWEST),[message,setMessage]=useState('');
 async function copy(){try{await navigator.clipboard.writeText(JSON.stringify(result,null,2));setMessage('Result copied.');}catch{setMessage('Clipboard unavailable.');}}
 const choice=t=><label key={t.id} className="flex items-start gap-2"><input type="checkbox" checked={selected.includes(t.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,t.id]:old.filter(x=>x!==t.id))}/><span>{t.name}<span className="block text-text-secondary">{t.question}</span></span></label>;
 // What did not finish well can be run again on its own.
 const again=active?[]:(result?.tests??[]).filter(t=>t.status!=='answered').map(t=>t.id).filter(id=>TESTS.some(t=>t.id===id));
 return <div className="rounded border border-border p-2 space-y-2 text-xs"><button type="button" className={button} disabled={active} onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded||active}>Independent order tests {active?'· running':expanded?'▾':'▸'}</button>
 {(expanded||active)&&<>
  <p className="text-warning">Practice MGC only, with real Practice orders. Test 16 joins the bid and then the ask with 1 contract, moves the order 10 ticks away, brings it back and waits for the fill, with an SL 60 and a TP 90 ticks away. Allow about 3 minutes. Test 15 holds 1 contract with a trailing stop 100 ticks behind the market and waits up to a minute for the market to move 5 ticks. Tests 9–14 trade 1 or 2 contracts with an SL 60 and a TP 90 ticks away. They wait for the market to reach each order, and pause now and then so the account view keeps up. Allow about 10 minutes for all six. Every test ends with Close all. Keep RR in front: leaving RR stops the test and closes everything.</p>
  <details><summary>About tests 1–8</summary><p className="text-warning">Tests 1–4 trade up to 2 contracts at market with a separate SL and TP 100 ticks away. Test 5 adds up to 10 contracts protected only by the native stop, which may be 500 ticks away until RR tries to move it closer: up to about $5,000 of Practice money at risk for a short time. Test 6 opens 10 contracts at once with a native stop that may be only about 50 ticks away, then moves it to 150. Test 7 holds 6 contracts up to three times with stops 4 and 5 ticks behind the market, follows the market until they are hit, and closes everything between rounds; it can open a reverse position on purpose and take several minutes. Test 8 holds 1–2 contracts and moves the native SL and TP up to 20,000 ticks away, so for about half a minute there is no real protection.</p></details>
  <p>In TopstepX, while flat: choose Position Brackets, set Risk and Profit to $500 and turn on the automatic bracket.</p>
  <fieldset disabled={active} className="space-y-1">{TESTS.filter(t=>CURRENT.includes(t.group)).map(choice)}<details><summary>Earlier tests</summary><div className="space-y-1 pt-1">{TESTS.filter(t=>!CURRENT.includes(t.group)).map(choice)}</div></details>
  <label className="block">Entry <select aria-label="Test entry side" className="rounded border border-border bg-bg-input px-2 py-1" value={side} onChange={e=>setSide(e.target.value)}><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
  <label className="flex items-start gap-2"><input type="checkbox" checked={ready} onChange={e=>setReady(e.target.checked)}/>TopstepX is set to Position Brackets with the automatic bracket on.</label></fieldset>
  {!active&&!enabled&&blockedReason&&<p className="text-warning">{blockedReason}</p>}
  <div className="flex gap-2 flex-wrap"><button type="button" className={button+' bg-accent text-accent-text'} disabled={!enabled||active||!ready||!selected.length} onClick={()=>{setMessage('');onRun({side,tests:[...selected]});}}>Run selected tests</button><button type="button" className={button} disabled={!active} onClick={onStop}>Stop and close all</button><button type="button" className={button} disabled={active||!result} onClick={copy}>Copy test result</button>{again.length>0&&<button type="button" className={button} onClick={()=>setSelected(again)}>Select only the {again.length===1?'one':again.length} that did not pass</button>}</div>
  {result&&<div role="status" className="space-y-1"><p>{result.status} · {result.message}</p>{result.tests.map(t=><div key={t.id}><p>{mark(t)}<strong>{t.name}</strong> · {t.conclusion??t.reason??t.status}</p><details><summary>What TopstepX showed</summary>{t.steps.map((s,i)=><p key={i}>{s.step}: {s.position?s.position.side+' '+s.position.size:'flat'}{s.orders.length?' · '+s.orders.map(row).join(', '):' · no orders'}</p>)}</details></div>)}</div>}
  {message&&<p role="status">{message}</p>}
 </>}
 </div>;
}
module.exports=PracticeIndependentOrdersPanel;
