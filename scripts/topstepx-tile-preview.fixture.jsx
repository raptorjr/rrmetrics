// Test-only host for the actual TopstepX tile. The page answers its requests.
const React=require('react');
const {createRoot}=require('react-dom/client');
const {ConfirmationProvider}=require('../client/components/shared/AppModal');
const TopstepXProvider=require('../client/components/settings/TopstepXProvider');
const {CsvSandboxProvider}=require('../client/components/settings/CsvSandbox');
require('../client/styles/globals.css');
function Fixture(){
 const [connections,setConnections]=React.useState(null);
 const refresh=React.useCallback(async()=>{const r=await fetch('/api/projectx/status');setConnections((await r.json()).connections);},[]);
 React.useEffect(()=>{void refresh();window.refreshTile=refresh;},[refresh]);
 return <main className="p-4"><TopstepXProvider connections={connections} refresh={refresh}/></main>;
}
createRoot(document.getElementById('root')).render(<ConfirmationProvider><CsvSandboxProvider><Fixture/></CsvSandboxProvider></ConfirmationProvider>);
