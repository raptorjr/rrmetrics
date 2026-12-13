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
// iPhone's portrait camera is at the top. Legacy Safari orientation is
// +90 when turned left (camera left), -90 when turned right (camera right).
// Prefer it on iPhone; modern ScreenOrientation uses 90/270. Do not infer
// from viewport dimensions alone. Unknown devices retain both safe insets.
function mobileCameraSide({userAgent='',legacyAngle,screenAngle,screenType}={}){
 if(!/iPhone|iPod/i.test(userAgent))return null;
 const angle=typeof legacyAngle==='number'?legacyAngle:typeof screenType==='string'&&screenType.startsWith('landscape')?screenAngle:null;
 if(angle===90)return 'left';
 if(angle===-90||angle===270)return 'right';
 return null;
}
module.exports={mobileTradingView,initialTradingPage,mobileSections,mobileCameraSide};
