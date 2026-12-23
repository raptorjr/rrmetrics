const React=require('react');
const {useState}=React;
const {TESTS}=require('../../utils/practiceIndependentOrders');
const row=o=>o.label+' '+o.size+(o.ticks===null?'':' @ '+(o.ticks>0?'+':'')+o.ticks);
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
// Tap-only so it can be run from the phone: no JSON to paste.
function PracticeIndependentOrdersPanel({enabled,blockedReason,active,result,onRun,onStop}){
 const [expanded,setExpanded]=useState(false),[side,setSide]=useState('buy'),[ready,setReady]=useState(false),[selected,setSelected]=useState(['far']),[message,setMessage]=useState('');
 async function copy(){try{await navigator.clipboard.writeText(JSON.stringify(result,null,2));setMessage('Result copied.');}catch{setMessage('Clipboard unavailable.');}}
 return <div className="rounded border border-border p-2 space-y-2 text-xs"><button type="button" className={button} disabled={active} onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded||active}>Independent order tests {active?'· running':expanded?'▾':'▸'}</button>
 {(expanded||active)&&<>
  <p className="text-warning">Practice MGC only. Tests 1–4 trade up to 2 contracts at market with a separate SL and TP 100 ticks away. Test 5 adds up to 10 contracts protected only by the native stop, which may be 500 ticks away until RR tries to move it closer: up to about $5,000 of Practice money at risk for a short time. Test 6 opens 10 contracts at once with a native stop that may be only about 50 ticks away, then moves it to 150. Test 7 holds 6 contracts up to three times with stops 4 and 5 ticks behind the market, follows the market until they are hit, and closes everything between rounds; it can open a reverse position on purpose and take several minutes. Test 8 holds 1–2 contracts and moves the native SL and TP up to 20,000 ticks away, so for about half a minute there is no real protection. Every test ends with Close all. Keep RR in front: leaving RR stops the test and closes everything.</p>
  <p>In TopstepX, while flat: choose Position Brackets, set Risk and Profit to $500 and turn on the automatic bracket.</p>
  <fieldset disabled={active} className="space-y-1">{TESTS.map(t=><label key={t.id} className="flex items-start gap-2"><input type="checkbox" checked={selected.includes(t.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,t.id]:old.filter(x=>x!==t.id))}/><span>{t.name}<span className="block text-text-secondary">{t.question}</span></span></label>)}
  <label className="block">Entry <select aria-label="Test entry side" className="rounded border border-border bg-bg-input px-2 py-1" value={side} onChange={e=>setSide(e.target.value)}><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
  <label className="flex items-start gap-2"><input type="checkbox" checked={ready} onChange={e=>setReady(e.target.checked)}/>TopstepX is set to Position Brackets with the automatic bracket on.</label></fieldset>
  {!active&&!enabled&&blockedReason&&<p className="text-warning">{blockedReason}</p>}
  <div className="flex gap-2 flex-wrap"><button type="button" className={button+' bg-accent text-accent-text'} disabled={!enabled||active||!ready||!selected.length} onClick={()=>{setMessage('');onRun({side,tests:[...selected]});}}>Run selected tests</button><button type="button" className={button} disabled={!active} onClick={onStop}>Stop and close all</button><button type="button" className={button} disabled={active||!result} onClick={copy}>Copy test result</button></div>
  {result&&<div role="status" className="space-y-1"><p>{result.status} · {result.message}</p>{result.tests.map(t=><div key={t.id}><p><strong>{t.name}</strong> · {t.conclusion??t.reason??t.status}</p><details><summary>What TopstepX showed</summary>{t.steps.map((s,i)=><p key={i}>{s.step}: {s.position?s.position.side+' '+s.position.size:'flat'}{s.orders.length?' · '+s.orders.map(row).join(', '):' · no orders'}</p>)}</details></div>)}</div>}
  {message&&<p role="status">{message}</p>}
 </>}
 </div>;
}
module.exports=PracticeIndependentOrdersPanel;
