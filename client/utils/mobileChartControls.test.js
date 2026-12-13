const test=require('node:test'),assert=require('node:assert/strict');
const {readMobileChartPreferences,availableFavorites,toggleFavorite}=require('./mobileChartControls');
test('mobile preferences default safely, independent of desktop keys',()=>{
 assert.deepEqual(readMobileChartPreferences('invalid'),{favorites:['1m','5m','15m','30m','1h'],tool:'horizontalLine'});
 assert.deepEqual(readMobileChartPreferences({favorites:['1m','bad','1m'],tool:'rectangle'}),{favorites:['1m'],tool:'rectangle'});
});
test('favourites only show supported timeframes, retain other markets, never leave picker empty',()=>{
 let p=readMobileChartPreferences({favorites:['1m','5m'],tool:'ray'});
 assert.deepEqual(availableFavorites(p,['5m','15m']),['5m']);
 assert.equal(toggleFavorite(p,'5m',['5m','15m']),p);
 p=toggleFavorite(p,'15m',['5m','15m']);
 p=toggleFavorite(p,'5m',['5m','15m']);
 assert.deepEqual(p.favorites,['1m','15m']);
 assert.deepEqual(availableFavorites(p,['1h','4h']),['1h','4h']);
 assert.deepEqual(availableFavorites(p,[]),[]);
});