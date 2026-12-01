// Read-only educational examples, not published catalogue entries or verified setups.
const disclaimer='Educational example only. Not backtested or verified to have a profitable edge. Review, adapt and test independently.';
function example(id,name,description,groups){
 return {id,definition:{name,description,notes:disclaimer+' Define the market, timeframe and precise interpretation of each condition before testing.',changeNote:'Created from an educational example; not a verified strategy.',minimumOptionalPercent:0,enforcement:'off',conditions:groups.map(([section,kind,label,notes],i)=>({id:id+'-'+(i+1),section,kind,label,notes:notes||''}))}};
}
const examples=[
 example('opening-range','Opening Range Breakout','Illustrates a time-based market context and breakout confirmation.',[
  ['context','required','Opening range established','Define the opening period and session in your own draft.'],
  ['context','optional','Higher timeframe supports the planned direction'],
  ['entry','required','Price breaks outside the defined range'],
  ['entry','optional','Price retests the breakout level'],
  ['entry','optional','Volume confirmation'],
  ['entry','prohibited','Entry directly into significant opposing structure'],
  ['management','prohibited','Widen the original protective stop'],
  ['exit','required','Follow the predefined exit plan']
 ]),
 example('trend-pullback','Trend Pullback','Illustrates trend context, supporting observations and continuation conditions.',[
  ['context','required','Trend direction defined','Describe how you identify trend in your own version.'],
  ['context','optional','Higher timeframe alignment'],
  ['entry','required','Pullback into a predefined area'],
  ['entry','optional','Continuation confirmation'],
  ['entry','prohibited','Entry against the defined trend'],
  ['management','required','Manage risk according to the original plan'],
  ['exit','required','Follow the predefined exit plan']
 ]),
 example('range-reversal','Range Reversal','Illustrates range structure and prohibited entry conditions.',[
  ['context','required','Range boundaries identified','Define what qualifies as a range before testing.'],
  ['context','optional','Repeated reactions at range boundaries'],
  ['entry','required','Price reaches a defined range boundary'],
  ['entry','optional','Rejection confirmation'],
  ['entry','prohibited','Entry in the middle of the range'],
  ['entry','prohibited','Confirmed breakout in the opposing direction'],
  ['management','required','Follow the original risk plan'],
  ['management','prohibited','Increase risk beyond the plan'],
  ['exit','required','Follow the predefined exit plan']
 ])
];
function copyExample(id){
 const found=examples.find(e=>e.id===id);
 return found?JSON.parse(JSON.stringify(found.definition)):null;
}
module.exports={examples,disclaimer,copyExample};
