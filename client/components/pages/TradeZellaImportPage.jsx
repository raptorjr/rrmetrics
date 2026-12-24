const React = require('react');
const { useState } = React;
const Papa = require('papaparse');
const { authFetch } = require('../../helper.js');
const { formatDateTimeEST } = require('../../utils/dateUtils');
const CsvTimeZoneInput = require('../settings/CsvTimeZoneInput');
const TradeZellaReview = require('../settings/TradeZellaReview');

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY'];

const TradeZellaImportPage = ({ triggerReload }) => {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [rrAccounts, setRrAccounts] = useState([]);
  const [selected, setSelected] = useState([]);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [timeZone, setTimeZone] = useState('');
  const [decisions, setDecisions] = useState({});

  const reset = () => {
    setPreview(null); setRows([]); setAccounts([]); setSelected([]); setResult(null);
    setDecisions({}); setTimeZone(''); setError('');
  };

  const post = async (path, body) => {
    const response = await authFetch('/api/tradezella/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The request failed.');
    return data;
  };

  const settingsOf = list => list.map(a => ({
    sourceAccountName: a.accountName, displayName: a.displayName,
    currencyCode: a.currencyCode, isEval: a.isEval, matchAccount: a.matchAccount || null,
  }));

  const scanRows = async (data, zone) => {
    const savedResponse = await authFetch('/api/tradezella/accounts');
    const savedData = await savedResponse.json();
    if (!savedResponse.ok) throw new Error(savedData.error || 'Could not load your accounts.');
    const next = await post('preview', { rows: data, timeZone: zone });
    setRows(data); setRrAccounts(savedData.rrAccounts || []); setDecisions({});
    setAccounts(next.accounts); setSelected(next.accounts.map(a => a.accountName)); setPreview(next);
  };

  const scanFile = (file) => {
    reset(); setBusy(true); setFileName(file.name);
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          if (parsed.errors.length) throw new Error('Could not read the CSV: ' + parsed.errors[0].message);
          await scanRows(parsed.data, '');
        } catch (err) { setError(err.message || 'Scan failed.'); }
        setBusy(false);
      },
      error: (err) => { setError(err.message || 'Could not read the CSV.'); setBusy(false); },
    });
  };

  const applyTimeZone = async () => {
    setBusy(true); setError('');
    try { await scanRows(rows, timeZone); } catch (err) { setError(err.message || 'Scan failed.'); }
    setBusy(false);
  };

  // Which trades match depends on the chosen accounts, so the preview is
  // refreshed with them; names, currencies and other edits stay as typed.
  const rescan = async (nextAccounts, nextSelected) => {
    setAccounts(nextAccounts); setSelected(nextSelected); setBusy(true); setError('');
    try {
      const next = await post('preview', { rows, timeZone, accounts: settingsOf(nextAccounts), selectedAccounts: nextSelected });
      const fresh = new Map(next.accounts.map(a => [a.accountName, a]));
      setAccounts(current => current.map(a => ({ ...fresh.get(a.accountName), displayName: a.displayName, currencyCode: a.currencyCode, isEval: a.isEval, matchAccount: a.matchAccount })));
      setPreview(next); setDecisions({});
    } catch (err) { setError(err.message || 'Scan failed.'); }
    setBusy(false);
  };

  const updateAccount = (name, key, value) => {
    const next = accounts.map(a => a.accountName === name ? { ...a, [key]: value } : a);
    if (key === 'matchAccount') rescan(next, selected); else setAccounts(next);
  };

  const runImport = async () => {
    setBusy(true); setError(''); setResult(null);
    try {
      const chosen = accounts.filter(a => selected.includes(a.accountName));
      setResult(await post('import', { rows, timeZone, selectedAccounts: selected, accounts: settingsOf(chosen), decisions }));
      triggerReload();
    } catch (err) { setError(err.message || 'Import failed.'); }
    setBusy(false);
  };

  const reviews = (preview?.matches || []).filter(match => match.status === 'review')
    .flatMap(match => match.rows.filter(row => selected.includes(row.sourceAccount)).map(row => ({ row, match })));
  const total = accounts.filter(a => selected.includes(a.accountName)).reduce((sum, a) => sum + a.tradeCount, 0);
  const number = (value) => Number(value || 0).toLocaleString();

  return (
    <div className="space-y-6">
      <p className="text-sm text-text-secondary">Scan an export, review account mapping and duplicate detection, then import only the accounts you choose.</p>

      {error && <div className="rounded-lg border border-negative/30 bg-negative/10 text-negative px-4 py-3 text-sm">{error}</div>}

      {!preview && (
        <section className="rounded-xl border border-border bg-bg-surface p-6">
          <div className="flex items-start gap-4">
            <div className="rounded-lg bg-accent/10 text-accent p-3"><span className="text-xl">⇧</span></div>
            <div className="flex-1">
              <h2 className="font-semibold text-text-primary">Upload TradeZella CSV</h2>
              <p className="text-sm text-text-secondary mt-1 mb-4">The file is scanned first. No trades are added until you confirm the import.</p>
              <label className="inline-flex items-center gap-2 rounded-lg bg-accent text-accent-text px-4 py-2.5 text-sm font-medium cursor-pointer hover:brightness-110">
                {busy ? 'Scanning…' : 'Choose CSV file'}
                <input type="file" accept=".csv,text/csv" className="hidden" disabled={busy} onChange={e => e.target.files?.[0] && scanFile(e.target.files[0])} />
              </label>
            </div>
          </div>
        </section>
      )}

      {preview?.needsTimeZone > 0 && (
        <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-4">
          <div><h2 className="font-semibold text-text-primary">Which time zone are the times in?</h2>
            <p className="text-sm text-text-secondary mt-1">RR can’t tell the time zone for {number(preview.needsTimeZone)} of {number(preview.totalRows)} rows in {fileName}. Use the time zone set in TradeZella when you exported the file.</p></div>
          <div className="max-w-sm text-sm text-text-primary"><CsvTimeZoneInput value={timeZone} onChange={setTimeZone} disabled={busy} help="Trades with their own time zone keep it. Summer and winter time are handled for you."/></div>
          <div className="flex gap-3"><button disabled={busy || !timeZone.trim()} onClick={applyTimeZone} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40">Continue</button>
            <button disabled={busy} onClick={reset} className="text-sm text-text-secondary hover:text-text-primary underline">Choose another file</button></div>
        </section>
      )}

      {preview && !preview.needsTimeZone && !result && (
        <>
          <section className="rounded-xl border border-border bg-bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-semibold text-text-primary">File scan</h2>
                <p className="text-xs text-text-muted mt-1">{fileName} · {number(preview.validTrades)} valid trades · {number(preview.skippedRows)} skipped</p>
              </div>
              <button className="text-sm text-text-secondary hover:text-text-primary underline" onClick={reset}>Choose another file</button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                ['Accounts', accounts.length],
                ['Selected trades', total],
                ['Already imported', accounts.filter(a => selected.includes(a.accountName)).reduce((n,a)=>n+a.alreadyInRR,0)],
                ['Needs review', accounts.filter(a => selected.includes(a.accountName)).reduce((n,a)=>n+a.needsReview,0)],
              ].map(([label, value]) => <div key={label} className="rounded-lg bg-bg-page border border-border p-3"><div className="text-xs text-text-muted">{label}</div><div className="text-xl font-semibold text-text-primary mt-1">{number(value)}</div></div>)}
            </div>
          </section>

          <section className="rounded-xl border border-border bg-bg-surface p-5">
            <div className="flex items-center justify-between mb-4">
              <div><h2 className="font-semibold text-text-primary">Accounts to import</h2><p className="text-xs text-text-muted mt-1">Choose accounts and set their RR Metrics account details.</p></div>
              <button className="text-xs text-accent" disabled={busy} onClick={() => rescan(accounts, selected.length === accounts.length ? [] : accounts.map(a => a.accountName))}>{selected.length === accounts.length ? 'Deselect all' : 'Select all'}</button>
            </div>
            <div className="space-y-3">
              {accounts.map(a => {
                const checked = selected.includes(a.accountName);
                return <div key={a.accountName} className={`rounded-lg border p-4 ${checked ? 'border-accent/50 bg-accent/5' : 'border-border'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <label className="flex items-center gap-3 text-sm font-medium text-text-primary cursor-pointer">
                      <input type="checkbox" checked={checked} disabled={busy} onChange={e => rescan(accounts, e.target.checked ? [...selected, a.accountName] : selected.filter(x => x !== a.accountName))} />
                      <span>{a.accountName}</span>
                      <span className="text-xs text-text-muted font-normal">{number(a.tradeCount)} trades</span>
                    </label>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <span className="text-positive">{number(a.alreadyInRR)} already in RR</span>
                      <span className="text-accent">{number(a.newTrades)} new</span>
                      <span className={a.needsReview ? 'text-negative' : 'text-text-muted'}>{number(a.needsReview)} review</span>
                    </div>
                  </div>
                  {checked && <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <label className="text-xs text-text-secondary">Display name
                      <input value={a.displayName} onChange={e => updateAccount(a.accountName, 'displayName', e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg-page px-3 py-2 text-sm text-text-primary" />
                    </label>
                    <label className="text-xs text-text-secondary">Currency
                      <select value={a.currencyCode} onChange={e => updateAccount(a.accountName, 'currencyCode', e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg-page px-3 py-2 text-sm text-text-primary">{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
                    </label>
                    <label className="text-xs text-text-secondary">Match against existing RR account
                      <select disabled={busy} value={a.matchAccount || ''} onChange={e => updateAccount(a.accountName, 'matchAccount', e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg-page px-3 py-2 text-sm text-text-primary"><option value="">No matching — import as new</option>{rrAccounts.map(name => <option key={name} value={name}>{name}</option>)}</select>
                    </label>
                    <label className="flex items-center gap-2 text-sm text-text-primary self-end pb-2"><input type="checkbox" checked={a.isEval} onChange={e => updateAccount(a.accountName, 'isEval', e.target.checked)} /> Evaluation account</label>
                  </div>}
                </div>;
              })}
            </div>
          </section>

          {preview.missingCosts > 0 && <div className="rounded-lg border border-warning/40 bg-warning/10 text-text-primary px-4 py-3 text-sm">Fee or Commission is missing for {number(preview.missingCosts)} of {number(preview.validTrades)} trades and will be saved as 0. To include them, export again from TradeZella with both columns selected.</div>}

          {preview.skippedRows > 0 && <section className="rounded-xl border border-warning/40 bg-bg-surface p-5">
            <h2 className="font-semibold text-text-primary">{number(preview.skippedRows)} {preview.skippedRows === 1 ? 'row' : 'rows'} can’t be imported</h2>
            <ul className="mt-3 max-h-56 overflow-y-auto space-y-1 text-sm text-text-secondary">
              {preview.skipped.map(item => <li key={item.sourceRow}><span className="text-text-primary">Row {item.sourceRow}</span>{item.sourceAccount ? ' · ' + item.sourceAccount : ''}: {item.reason}.</li>)}
            </ul>
            {preview.skippedRows > preview.skipped.length && <p className="mt-2 text-xs text-text-muted">Showing the first {number(preview.skipped.length)}.</p>}
          </section>}

          {reviews.length > 0 && <TradeZellaReview reviews={reviews} candidates={preview.candidates} decisions={decisions} onChange={setDecisions} disabled={busy} formatTime={formatDateTimeEST}/>}

          <section className="rounded-xl border border-border bg-bg-surface p-5">
            <h2 className="font-semibold text-text-primary mb-2">Import safeguards</h2>
            <ul className="list-disc pl-5 space-y-1 text-sm text-text-secondary">
              <li>Trades are checked against the selected RR account first, then other RR accounts for possible cross-account duplicates.</li>
              <li>Exact and consolidated position matches are linked to existing RR trades instead of duplicated.</li>
              <li>Trades with an uncertain match are only imported or linked when you choose so.</li>
              <li>Original TradeZella account names are retained in the import source mapping.</li>
              <li>Currency is not included in the export; confirm the currency for each account above.</li>
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t border-border">
              <div className="text-sm text-text-secondary">{number(total)} source trades in selected accounts</div>
              <button disabled={busy || !selected.length || selected.some(name => { const a=accounts.find(x=>x.accountName===name); return !a || !a.displayName.trim(); })} onClick={runImport} className="rounded-lg bg-accent text-accent-text px-5 py-2.5 text-sm font-semibold disabled:opacity-40">{busy ? 'Importing…' : 'Import selected accounts'}</button>
            </div>
          </section>
        </>
      )}

      {result && <section className="rounded-xl border border-border bg-bg-surface p-6">
        <h2 className="text-lg font-semibold text-text-primary">Import complete</h2>
        <p className="text-sm text-text-secondary mt-1 mb-5">{result.needsReview > 0 ? 'Trades you did not decide on were not imported. Import the same file again to decide.' : 'The selected source accounts have been processed.'}</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[['Imported', result.imported],['Linked to existing',result.linked],['Already imported',result.alreadyImported],['Not decided',result.needsReview],...(result.skipped ? [['Skipped by you',result.skipped]] : []),...(result.unreadable ? [['Rows not readable',result.unreadable]] : [])].map(([label,value])=><div key={label} className="rounded-lg bg-bg-page border border-border p-3"><div className="text-xs text-text-muted">{label}</div><div className="text-xl font-semibold text-text-primary mt-1">{number(value)}</div></div>)}
        </div>
        <button className="mt-5 rounded-lg border border-border px-4 py-2 text-sm text-text-primary hover:bg-bg-page" onClick={reset}>Import another export</button>
      </section>}
    </div>
  );
};

module.exports = TradeZellaImportPage;
