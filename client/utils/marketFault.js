// Plain words for a broken price connection, by the part that failed. A slow
// market is not a fault and never gets a text (owner, 2026-12-30).
const STOPPED='Prices from TopstepX have stopped';
function marketFaultText(status){
 const s=status??'';
 if(s.includes(STOPPED))return STOPPED;
 if(!/disconnected|unavailable|revoked|failed/i.test(s))return null;
 if(/server unreachable|relay heartbeat timed out|event relay ended/i.test(s))return 'No contact with the server';
 if(/Market stream heartbeat timed out|handshake|network or origin failure|WebSocket closed|WebSocket ping failed|could not be opened|Provider closed|Provider stream ended/i.test(s))return 'TopstepX is not responding';
 return 'Market data unavailable';
}
module.exports={marketFaultText,STOPPED};
