// Phone-only preferences; never write the desktop widget's favourites.
const KEY='rr:mobile-chart-controls:v1';
const DEFAULTS=['1m','5m','15m','30m','1h'];
const TOOLS=[['horizontalLine','Horizontal line'],['trendLine','Trend line'],['ray','Ray'],['horizontalRay','Horizontal ray'],['rectangle','Rectangle'],['fibRetracement','Fib retracement'],['verticalLine','Vertical line'],['measure','Measure'],['priceRange','Price range'],['text','Text'],['eraser','Eraser']];
const validInterval=x=>typeof x==='string'&&/^[1-9]\d{0,4}[smhdwM]$/.test(x);
function readMobileChartPreferences(raw){
 let p;try{p=typeof raw==='string'?JSON.parse(raw):raw;}catch{}
 const favorites=Array.isArray(p?.favorites)?[...new Set(p.favorites.filter(validInterval))].slice(0,30):[];
 return {favorites:favorites.length?favorites:DEFAULTS.slice(),tool:typeof p?.tool==='string'&&/^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(p.tool)?p.tool:'horizontalLine'};
}
function availableFavorites(preferences,allowed){
 const available=[...new Set((allowed||[]).filter(validInterval))];
 const favorites=available.filter(x=>preferences.favorites.includes(x));
 return favorites.length?favorites:available.slice(0,5);
}
function toggleFavorite(p,tf,allowed){
 if(!allowed.includes(tf))return p;
 const current=availableFavorites(p,allowed);
 if(current.includes(tf)&&current.length===1)return p;
 const favorites=current.includes(tf)?current.filter(x=>x!==tf):[...current,tf];
 // Keep selected favourites for markets with different resolutions.
 return {...p,favorites:[...new Set([...p.favorites.filter(x=>!allowed.includes(x)),...favorites])].slice(0,30)};
}
module.exports={KEY,TOOLS,readMobileChartPreferences,availableFavorites,toggleFavorite};
