// Ticket preferences are not the working order. A chart action is a
// one-shot instruction; submitting from the ticket restores the draft
// that preceded the temporary pending-order selection.
const MARKET_DRAFT=Object.freeze({type:'market',price:''});
function afterTicketSubmission({options={},type,previous}){
 if(Object.hasOwn(options,'type'))return null;
 if(type==='market')return null;
 return previous?.type&&previous.type!==type?{...previous}:{...MARKET_DRAFT};
}
module.exports={MARKET_DRAFT,afterTicketSubmission};
