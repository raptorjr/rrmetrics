const React=require('react');
const {RiskProfileManager}=require('../shared/RiskProfileManager');
function RiskManagementPage(){
 return <div className="space-y-4">
  <div><h1 className="text-2xl font-bold text-text-primary">Risk Management</h1><p className="text-sm text-text-secondary mt-1">Define your own trading boundaries.</p></div>
  <RiskProfileManager/>
  <p className="text-xs text-text-secondary">Profiles are currently available in virtual practice and backtesting. Real account integration is planned; no live orders are controlled by these settings.</p>
 </div>;
}
module.exports=RiskManagementPage;
