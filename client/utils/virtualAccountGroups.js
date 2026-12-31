// Groups for the account switcher in the Virtual view:
// - one group per prop journey: the journey as a whole, with its Combines and
//   XFAs as children;
// - one group per virtual (practice) account, with its years as children;
// - one shared group for traditional backtests, one child per session.
// A journey's accounts are offered only inside their journey.
const yearOf=sequence=>Math.floor((sequence-1)/12)+1;

function virtualAccountGroups(accounts,periods=[]){
 const list=accounts||[];
 const journeys=list.filter(a=>a.journeyId&&String(a.id).startsWith('journey:'));
 const members=new Set(list.filter(a=>a.propJourneyId&&!journeys.includes(a)).map(a=>a.key));
 const groups=[];
 for(const j of journeys){
  const name=String(j.name).replace(/ · journey$/,'');
  const children=list.filter(a=>a.propJourneyId===j.journeyId&&!journeys.includes(a)).sort((x,y)=>(x.propOrder??0)-(y.propOrder??0)).map(a=>({key:a.key,label:String(a.name).startsWith(name+' · ')?String(a.name).slice(name.length+3):a.name,account:a}));
  groups.push({kind:'journey',id:j.key,label:name,key:j.key,children});
 }
 for(const a of list){
  if(a.mode!=='practice'||members.has(a.key)||journeys.includes(a))continue;
  const years=[...new Set((periods||[]).filter(p=>p.accountId===a.id).map(p=>yearOf(p.sequence)))].sort((x,y)=>x-y);
  groups.push({kind:'practice',id:a.key,label:a.name,key:a.key,children:years.map(year=>({key:a.key,year,label:'Year '+year,account:a}))});
 }
 const backtests=list.filter(a=>a.mode!=='practice'&&!members.has(a.key)&&!journeys.includes(a));
 if(backtests.length)groups.push({kind:'backtests',id:'backtests',label:'Backtesting',key:null,children:backtests.map(a=>({key:a.key,label:a.name,account:a}))});
 return groups;
}

// Keys the group's header selects: the journey or account itself, or every
// backtest in the shared group.
const headerKeys=group=>group.key?[group.key]:group.children.map(c=>c.key);

module.exports={virtualAccountGroups,headerKeys,yearOf};
