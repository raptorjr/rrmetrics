const test=require('node:test'),assert=require('node:assert/strict');
const {setDeveloperTools,developerToolsEnabled}=require('./developerTools');
const {validateDisplayPreferences,DEFAULT_DISPLAY}=require('../../shared/displayPreferences');
test('developer tools are off by default, follow the saved preference and only accept a boolean',()=>{
 assert.equal(developerToolsEnabled(),false);
 assert.equal(validateDisplayPreferences(DEFAULT_DISPLAY).developerTools,false);
 assert.equal(validateDisplayPreferences({...DEFAULT_DISPLAY,developerTools:true}).developerTools,true);
 assert.equal(validateDisplayPreferences({...DEFAULT_DISPLAY,developerTools:'true'}),null);
 setDeveloperTools(validateDisplayPreferences({...DEFAULT_DISPLAY,developerTools:true}).developerTools);assert.equal(developerToolsEnabled(),true);
 setDeveloperTools('yes');assert.equal(developerToolsEnabled(),false);
});
