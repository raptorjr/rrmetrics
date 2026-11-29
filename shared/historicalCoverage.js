// Metadata envelopes only: no inference about gaps inside individual files.
const zoned = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const regularCme = new Set(['ES','MES','NQ','MNQ','GC','MGC','YM','MYM','RTY','M2K']);
function intervalSeconds(value) {
  const m = /^(\d+)(s|m|h|d)$/.exec(String(value || '').toLowerCase());
  return m ? Number(m[1]) * ({s:1,m:60,h:3600,d:86400}[m[2]]) : 0;
}
// Identify a *single* regular closure, not an arbitrary multi-day tolerance.
// New York time handles the DST transition within a weekend.
function closureKey(time) {
  const p = Object.fromEntries(zoned.formatToParts(new Date(time)).map(x => [x.type, x.value]));
  const date = Date.UTC(+p.year,+p.month-1,+p.day), day = new Date(date).getUTCDay();
  const second = +p.hour*3600 + +p.minute*60 + +p.second;
  if (day === 5 && second >= 17*3600) return 'weekend:'+date;
  if (day === 6) return 'weekend:'+(date-86400000);
  if (day === 0 && second < 18*3600) return 'weekend:'+(date-2*86400000);
  if (day >= 1 && day <= 4 && second >= 17*3600 && second < 18*3600) return 'daily:'+date;
  return null;
}
function isRegularClosure(instrument, start, end) {
  if (!regularCme.has(instrument) || !Number.isFinite(start) || !Number.isFinite(end) || end < start || end-start > 50*3600000) return false;
  const key = closureKey(start);
  return key !== null && key === closureKey(end);
}
function baseCoverage(datasets) {
  const markets = new Map();
  for (const d of datasets || []) {
    if (!d || (d.data_kind && d.data_kind !== 'ohlcv') || !d.instrument) continue;
    const seconds = intervalSeconds(d.timeframe);
    const start = Date.parse(d.start_time), end = Date.parse(d.end_time);
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || !Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    const key = JSON.stringify([d.instrument,d.source_symbol || '']);
    let market = markets.get(key);
    if (!market || seconds < market.seconds) {
      market = {instrument:d.instrument,sourceSymbol:d.source_symbol || '',timeframe:d.timeframe,seconds,ranges:[]};
      markets.set(key,market);
    }
    // Never join different source resolutions, even if a coarser file spans a gap.
    if (seconds === market.seconds && d.timeframe === market.timeframe) market.ranges.push({start,end});
  }
  for (const market of markets.values()) {
    const step = market.seconds * 1000;
    market.ranges = market.ranges.sort((a,b)=>a.start-b.start || a.end-b.end).reduce((ranges, range)=>{
      const previous = ranges[ranges.length-1];
      if (previous && (range.start <= previous.end+step ||
        isRegularClosure(market.instrument,previous.end+step,range.start-step))) previous.end = Math.max(previous.end,range.end);
      else ranges.push({...range});
      return ranges;
    },[]);
  }
  return [...markets.values()];
}
function coversRange(range,start,end) {
  return Number.isFinite(start) && Number.isFinite(end) && end >= start && !!range && start >= range.start && end <= range.end;
}
module.exports = { intervalSeconds, isRegularClosure, baseCoverage, coversRange };
