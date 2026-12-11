const React = require('react');
const {createRoot} = require('react-dom/client');
const {ConfirmationProvider} = require('../client/components/shared/AppModal');
const {CsvSandboxProvider, CsvSandboxPanel, TopstepCsvImportEntry} = require('../client/components/settings/CsvSandbox');
require('../client/styles/globals.css');

function Preview(){
  const [open,setOpen]=React.useState(false);
  return open?<CsvSandboxPanel />:<TopstepCsvImportEntry onOpen={()=>setOpen(true)} />;
}

createRoot(document.getElementById('root')).render(
  <ConfirmationProvider>
    <CsvSandboxProvider><Preview /></CsvSandboxProvider>
  </ConfirmationProvider>
);
