const React = require('react');
const { createRoot } = require('react-dom/client');
const ContinuousHistoryPreview = require('../client/components/pages/ContinuousHistoryPreview');
require('../client/styles/globals.css');

function Fixture() {
  const [open, setOpen] = React.useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)}>Open MGC preview</button>
    {open && <ContinuousHistoryPreview connectionId={1}
      market={{ contractId: 'CON.F.US.MGC.G27', marketKey: 'F.US.MGC' }}
      onClose={() => setOpen(false)} />}
  </>;
}

createRoot(document.getElementById('root')).render(<Fixture />);
