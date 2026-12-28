// The provider's name as people know it: TopstepX, TradeZella or the
// configured broker's label. `configs` is BROKER_CONFIGS.
const norm=v=>String(v||'').trim().toLowerCase().replace(/[ _-]+/g,'');
function providerLabel(provider,configs={}){
 const normalized=norm(provider);
 if(['projectx','toptep','topstep'].includes(normalized))return 'TopstepX';
 if(normalized==='tradezella')return 'TradeZella';
 const configured=Object.values(configs).find(c=>norm(c.key)===normalized||norm(c.label)===normalized);
 return configured?.label||String(provider||'Other').split(/[_\s-]+/).map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join(' ');
}
module.exports={providerLabel};
