const {test}=require('node:test');const assert=require('node:assert/strict');
const {groupCalendarEvents,strongestImpact,calendarQueryRange}=require('./economicCalendarView');
const {validateFilters,DEFAULT_FILTERS,OPTIONS}=require('../../shared/economicCalendar');
test('economic event bins match journal NY date across UTC midnight, and strongest impact wins',()=>{
 const rows=[{scheduledMs:Date.parse('2026-12-16T02:00Z'),impact:'low'},{scheduledMs:Date.parse('2026-12-15T13:30Z'),impact:'high'}];
 const grouped=groupCalendarEvents(rows);
 assert.deepEqual(Object.keys(grouped),['2026-12-15']);assert.equal(strongestImpact(grouped['2026-12-15']),'high');
 const range=calendarQueryRange(2026,11);assert.ok(range.end-range.start<=35*86400000);
});
test('all and none filter choices validate, unknown filter values do not',()=>{
 assert.deepEqual(validateFilters(OPTIONS),OPTIONS);
 assert.deepEqual(validateFilters({impacts:[],currencies:[],categories:[]}),{impacts:[],currencies:[],categories:[]});
 assert.equal(validateFilters({...DEFAULT_FILTERS,impacts:['invalid']}),null);
});