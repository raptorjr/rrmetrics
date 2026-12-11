const React = require('react');
const {createRoot} = require('react-dom/client');
const {ConfirmationProvider} = require('../client/components/shared/AppModal');
const {CsvSandboxProvider, CsvSandboxPanel} = require('../client/components/settings/CsvSandbox');
require('../client/styles/globals.css');

createRoot(document.getElementById('root')).render(
  <ConfirmationProvider>
    <CsvSandboxProvider><CsvSandboxPanel /></CsvSandboxProvider>
  </ConfirmationProvider>
);
