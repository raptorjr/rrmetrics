// Device-local layout decision. Explicit routes (including OAuth callbacks)
// remain accessible; rotation does not remount an active trading workspace.
function mobileTradingView(search,smallViewport){
 const params=new URLSearchParams(search);
 if(params.get('view')==='desktop')return false;
 if(params.get('view')==='mobile')return true;
 return !!smallViewport;
}
function initialTradingPage(search,mobile){
 const params=new URLSearchParams(search);
 if(params.get('tv_code')||params.get('tv_error')||params.get('webull_code')||params.get('wb_error'))return 'settings';
 return params.get('tab')||(mobile?'live':'dashboard');
}
const mobileSections=['trade','positions','history','stats'];
module.exports={mobileTradingView,initialTradingPage,mobileSections};
