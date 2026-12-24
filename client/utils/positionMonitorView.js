// Texts and choices of the Position & Order Monitor settings.
const CLOSE_MINUTES=[5,10,15,30,60];
function watchLabel(s,devices){
 if(!devices)return 'Enable notifications on this device first.';
 if(!s.enabled)return 'Off';
 if(s.lastSeenAgoMs===null)return 'On · waiting for the first look at your accounts…';
 const seconds=Math.round(s.lastSeenAgoMs/1000);
 return 'On · '+s.watching+(s.watching===1?' account':' accounts')+' · last checked '+(seconds<90?seconds+' seconds':Math.round(seconds/60)+' minutes')+' ago'+(seconds>200?' · cannot reach the account now':'');
}
// null means every account RR follows in Live, also new ones. Returns
// undefined when the last account would be removed.
function toggleAccount(s,id){
 const all=s.available.map(a=>a.id),chosen=new Set(s.accounts??all);
 if(chosen.has(id))chosen.delete(id);else chosen.add(id);
 if(!chosen.size)return undefined;
 return all.every(a=>chosen.has(a))?null:[...chosen].sort((a,b)=>a-b);
}
module.exports={CLOSE_MINUTES,watchLabel,toggleAccount};
