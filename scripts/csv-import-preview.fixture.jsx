const React = require('react');
const {createRoot} = require('react-dom/client');
const {ConfirmationProvider} = require('../client/components/shared/AppModal');
const {CsvSandboxProvider, CsvImportPage, TopstepCsvImportEntry, NamedCsvImportEntry, GenericCsvProviderSettings} = require('../client/components/settings/CsvSandbox');
const Sidebar=require('../client/components/Sidebar');
require('../client/styles/globals.css');

function Preview(){
  const [currentPage,setCurrentPage]=React.useState('settings');
  const [width,setWidth]=React.useState(240);
  return <>
    <Sidebar currentPage={currentPage} onNavigate={setCurrentPage} onWidthChange={setWidth} trades={[]} selectedAccounts={[]} setSelectedAccounts={()=>{}}/>
    <main className="p-4 max-lg:!ml-0 max-lg:pt-16" style={{marginLeft:width}}>
      {currentPage==='csv-import'?<CsvImportPage/>:<><section aria-label="Topstep provider settings"><h1>Topstep settings</h1><TopstepCsvImportEntry/></section><section aria-label="Generic CSV provider settings"><GenericCsvProviderSettings/></section>{[['tradeify','Tradeify'],['tradovate','Tradovate']].map(([key,label])=><section key={key} aria-label={label+' provider settings'}><h2>{label}</h2><NamedCsvImportEntry provider={key}/></section>)}</>}
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(
  <ConfirmationProvider>
    <CsvSandboxProvider><Preview /></CsvSandboxProvider>
  </ConfirmationProvider>
);
