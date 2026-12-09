const {replayMarketSymbol}=require('./replayChartMarkets');
const URL='/api/backtesting/market-favorites';
const validKey=key=>typeof key==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(key);
function marketFavoriteKey(markets,symbol){
 const market=markets.find(m=>replayMarketSymbol(m)===symbol);
 const key=typeof market?.instrument==='string'?market.instrument.toUpperCase():null;
 return validKey(key)?key:null;
}
function createMarketFavoriteHost({request,getMarkets,onError}){
 async function read(url,options){
  const response=await request(url,{...options,cache:'no-store'});
  if(!response.ok)throw Error('Could not synchronize market favourites.');
  const {favorites}=await response.json();
  if(!Array.isArray(favorites)||favorites.length>256||!favorites.every(validKey)||new Set(favorites).size!==favorites.length)throw Error('Invalid market favourites.');
  return favorites;
 }
 return {key:symbol=>marketFavoriteKey(getMarkets(),symbol),load:()=>read(URL),
  set:(key,favorite)=>{
   if(!validKey(key)||typeof favorite!=='boolean')return Promise.reject(Error('Invalid market favourite.'));
   return read(URL+'/'+encodeURIComponent(key),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({favorite})});
  },onError};
}
module.exports={marketFavoriteKey,createMarketFavoriteHost};
