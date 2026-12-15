const {toEST}=require('./dateUtils');
const {calendarKey}=require('./tradeChronology');
const rank={'non-economic':0,low:1,medium:2,high:3};
// The journal uses New York civil dates; popup times follow display preferences.
function groupCalendarEvents(events){
 const days={};
 for(const event of events){
  const d=toEST(event.scheduledMs),key=calendarKey(d.year,d.month-1,d.day);
  (days[key]??=[]).push(event);
 }
 return days;
}
function strongestImpact(events){return events.reduce((impact,event)=>rank[event.impact]>rank[impact]?event.impact:impact,'non-economic');}
function calendarQueryRange(year,month){return {start:Date.UTC(year,month,1)-86400000,end:Date.UTC(year,month+1,1)+86400000};}
module.exports={groupCalendarEvents,strongestImpact,calendarQueryRange};