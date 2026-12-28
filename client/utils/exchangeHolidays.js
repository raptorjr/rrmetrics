// US exchange holidays on which a daily candle can be missing: the market is
// closed, or its short session is part of the next day's candle. Rules, not
// a list, so it needs no yearly update. Dates are 'YYYY-MM-DD' in UTC.
// A missing weekday that is none of these is worth a note on the chart.
const day=(y,m,d)=>new Date(Date.UTC(y,m,d));
const iso=t=>t.toISOString().slice(0,10);
// The nth given weekday of a month (n=-1: the last one).
function nth(y,m,weekday,n){
 if(n<0){const last=day(y,m+1,0);return day(y,m,last.getUTCDate()-(last.getUTCDay()-weekday+7)%7);}
 const first=day(y,m,1);return day(y,m,1+(weekday-first.getUTCDay()+7)%7+(n-1)*7);
}
// A fixed date on a weekend is kept on the Friday before or the Monday after.
function observed(t){const w=t.getUTCDay();return w===6?day(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate()-1):w===0?day(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate()+1):t;}
// Easter Sunday (anonymous Gregorian algorithm); Good Friday is two days before.
function easter(y){
 const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
 const month=Math.floor((h+l-7*m+114)/31),date=(h+l-7*m+114)%31+1;return day(y,month-1,date);
}
function holidays(y){
 const goodFriday=easter(y);goodFriday.setUTCDate(goodFriday.getUTCDate()-2);
 return new Set([observed(day(y,0,1)),nth(y,0,1,3),nth(y,1,1,3),goodFriday,nth(y,4,1,-1),observed(day(y,5,19)),observed(day(y,6,4)),nth(y,8,1,1),nth(y,10,4,4),observed(day(y,11,25)),
  // New Year's Day on a Saturday is kept on the Friday before, in December.
  ...(day(y+1,0,1).getUTCDay()===6?[day(y,11,31)]:[])].map(iso));
}
const cache=new Map();
function usExchangeHoliday(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const y=Number(date.slice(0,4));
 if(!cache.has(y))cache.set(y,holidays(y));
 return cache.get(y).has(date);
}
module.exports={usExchangeHoliday};
