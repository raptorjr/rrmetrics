// Edit a waiting Virtual order, or an SL or TP line, by typing: the same small
// dialog Live has. quantityOnly: opened from the number on the chart.
const React=require('react');
const {AppModal}=require('../shared/AppModal');
const {formatMarketPrice}=require('../../utils/marketPriceFormat');
const field='mt-1 w-full rounded border border-border bg-bg-input px-2 py-2 text-sm text-text-primary',button='rounded border border-border px-3 py-1.5 text-xs disabled:opacity-40';
function VirtualOrderEditor({order,label,spec,presets,resizable,quantityOnly,onApply,onClose}){
 const [price,setPrice]=React.useState(String(order.triggerPrice)),[quantity,setQuantity]=React.useState(String(order.quantity));
 const n=Number(quantity),p=Number(price),size=resizable&&Number.isSafeInteger(n)&&n>=1&&n<=100?n:null;
 const changed=resizable&&n!==order.quantity||!quantityOnly&&p!==order.triggerPrice,valid=(quantityOnly||p>0)&&(!resizable||size!==null);
 const apply=q=>onApply({price:quantityOnly?order.triggerPrice:p,quantity:q??order.quantity});
 return <AppModal title={quantityOnly?'Change order quantity':'Modify order'} onCancel={onClose}><form className="space-y-3 text-sm" onSubmit={e=>{e.preventDefault();if(changed&&valid)apply(size);}}>
  {quantityOnly?<p className="text-xs text-text-secondary">{label} · Price {formatMarketPrice(order.triggerPrice,spec.decimals)} (unchanged)</p>:<label className="block text-xs">New order price<input type="number" step={spec.tickSize} required value={price} onChange={e=>setPrice(e.target.value)} className={field}/></label>}
  {resizable&&<><div className="flex flex-wrap gap-2" aria-label="Contract quantity presets">{[...new Set([...presets,order.quantity])].filter(q=>Number.isSafeInteger(q)&&q>=1&&q<=100).sort((a,b)=>a-b).map(q=><button key={q} type="button" aria-pressed={n===q} className={button+(n===q?' border-accent text-accent':'')} disabled={quantityOnly&&q===order.quantity} onClick={()=>quantityOnly?apply(q):setQuantity(String(q))}>{q}</button>)}</div><label className="block text-xs">Contracts<input type="number" min="1" max="100" step="1" required value={quantity} onChange={e=>setQuantity(e.target.value)} className={field}/></label></>}
  <div className="flex justify-end gap-2"><button type="button" className={button} onClick={onClose}>Cancel</button><button type="submit" className={button} disabled={!changed||!valid}>Apply</button></div>
 </form></AppModal>;
}
module.exports=VirtualOrderEditor;
