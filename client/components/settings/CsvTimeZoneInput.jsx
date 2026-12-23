const React=require('react');
const {useId}=React;
const InfoTooltip=require('../shared/InfoTooltip');
const ZONES=['America/New_York','America/Chicago','America/Los_Angeles','UTC','Europe/Oslo','Europe/London','Europe/Stockholm','Asia/Tokyo','Australia/Sydney'];
function CsvTimeZoneInput({value,onChange,disabled=false,help}){
 const id=useId(),list=useId();
 return <div><div className="flex items-center gap-2"><label htmlFor={id}>Time zone in the file</label><InfoTooltip label="About the time zone" text={help}/></div>
  <input id={id} list={list} className="w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary" value={value} disabled={disabled} placeholder="Choose time zone" onChange={e=>onChange(e.target.value)}/>
  <datalist id={list}>{ZONES.map(z=><option key={z} value={z}/>)}</datalist></div>;
}
module.exports=CsvTimeZoneInput;
