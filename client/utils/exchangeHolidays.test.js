const {test}=require('node:test');
const assert=require('node:assert/strict');
const {usExchangeHoliday}=require('./exchangeHolidays');
test('the US exchange holidays of a year, kept on a weekday when they fall on a weekend',()=>{
 for(const d of ['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25','2027-03-26','2027-12-24','2027-12-31'])assert.equal(usExchangeHoliday(d),true,d);
 for(const d of ['2026-07-04','2026-12-28','2026-03-02','2027-12-25','bad',null])assert.equal(usExchangeHoliday(d),false,String(d));
});
