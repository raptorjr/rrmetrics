const React=require('react');
const LiveAccountMirror=require('./LiveAccountMirror');
function LivePage({visible=true,mobile=false}){
 return <LiveAccountMirror mobile={mobile} visible={visible} onActivity={noopActivity}/>;
}
const noopActivity=()=>{};
module.exports=LivePage;
