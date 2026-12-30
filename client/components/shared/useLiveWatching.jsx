const {useEffect,useRef}=require('react');
const {authFetch}=require('../../helper');
const {createWatchReporter}=require('../../utils/liveWatching');
// `accounts` is empty while Live is not shown or its account data is not current.
function useLiveWatching(sourceId,accounts){
 const reporter=useRef(null),key=accounts.join();
 useEffect(()=>{reporter.current=createWatchReporter({send:authFetch});return()=>{reporter.current.stop();reporter.current=null;};},[]);
 useEffect(()=>{reporter.current?.set(sourceId&&key?{sourceId,accounts:key.split(',').map(Number)}:null);},[sourceId,key]);
}
module.exports=useLiveWatching;
