// How old the last full TopstepX account read may be.
// While the server's own live stream is open and has applied every event since
// the last full read, the server reads every 30 s instead of every 10-15 s and
// marks the read with streamPollMs (owner decision 2026-12-28: the stream
// check found no missed change in 1,878 events). Every age limit then follows
// that interval. Without the mark, the limits stay exactly as before.
const STREAM_POLL_MS=30000,STREAM_GRACE_MS=5000;
function streamPollMs(snapshot){const v=snapshot?.streamPollMs;return typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=120000?v:null;}
// limit: the age allowed for a read that is not stream-backed.
function accountMaxAgeMs(snapshot,limit){const p=streamPollMs(snapshot);return p===null?limit:Math.max(limit,p+STREAM_GRACE_MS);}
module.exports={STREAM_POLL_MS,STREAM_GRACE_MS,streamPollMs,accountMaxAgeMs};
