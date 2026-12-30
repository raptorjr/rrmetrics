// Join: a buy limit at the bid or a sell limit at the ask, priced by TopstepX
// when it receives the order (order types 6 and 7 of its API). While it waits
// it is an ordinary limit order, so everything that reads orders sees one. If
// TopstepX reports no price for it, the row stays as it came: never a guess.
const JOIN_BID=6,JOIN_ASK=7;
const joinType=direction=>direction==='long'?JOIN_BID:JOIN_ASK;
const joined=o=>o?.type===JOIN_BID||o?.type===JOIN_ASK;
const asWorkingOrder=o=>joined(o)&&Number.isFinite(o.limitPrice)&&o.limitPrice>0?{...o,type:1}:o;
module.exports={joinType,joined,asWorkingOrder};
