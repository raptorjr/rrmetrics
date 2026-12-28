// Saves each settings change as it is made. Changes made while a save is on
// its way go out together in the next one. A failed save puts the last saved
// values back, so what the screen shows is always what is kept.
function createSettingsAutoSave({read,save,onSaved,onFailed}){
 let running=null,saved=null;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 async function run(){
  for(;;){
   const values=read();
   if(!values||same(values,saved))return true;
   try{const result=await save(values);saved=values;onSaved(result);}
   catch{onFailed(!same(read(),values));return false;}
  }
 }
 return {
  // What is on screen is already saved (just loaded, or put back).
  settled:values=>{saved=values;},
  changed:()=>running??=run().finally(()=>{running=null;}),
  idle:async()=>{await running;}
 };
}
module.exports={createSettingsAutoSave};
