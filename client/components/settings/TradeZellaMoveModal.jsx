const React = require('react');
const { useEffect, useState } = React;
const { AppModal } = require('../shared/AppModal');
const { authFetch } = require('../../helper.js');
const { formatDateTimeEST } = require('../../utils/dateUtils');
const TradeZellaReview = require('./TradeZellaReview');

// Joins imported TradeZella history to the provider account that continues it.
// An account that already joined one opens on its remaining uncertain trades.
function TradeZellaMoveModal({ account, providerLabel, onClose, onMoved }) {
  const [targets, setTargets] = useState(null);
  const [target, setTarget] = useState(account.movedTo?.key || '');
  const [preview, setPreview] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const request = async (path, body) => {
    const response = await authFetch('/api/tradezella/move/' + path, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The request failed.');
    return data;
  };
  const choose = async key => {
    setTarget(key); setPreview(null); setDecisions({}); setError('');
    if (!key) return;
    setBusy(true);
    try { setPreview(await request('preview', { sourceAccountName: account.sourceName, target: key })); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  useEffect(() => {
    if (account.movedTo) choose(account.movedTo.key);
    else request('targets').then(data => setTargets(data.targets)).catch(err => { setTargets([]); setError(err.message); });
  }, []);
  const move = async () => {
    setBusy(true); setError('');
    try {
      const result = await request('apply', { sourceAccountName: account.sourceName, target, decisions });
      onMoved(account.movedTo ? `Saved your choices for ${result.target.name}.` : `${account.name} is now part of ${result.target.name}.`);
    } catch (err) { setError(err.message); setBusy(false); }
  };

  const number = value => Number(value || 0).toLocaleString('en-US');
  const trades = value => `${number(value)} ${value === 1 ? 'trade' : 'trades'}`;
  const linked = Object.values(decisions).filter(item => item.action === 'link').length;
  return <AppModal wide title={account.movedTo ? `Possible duplicates in ${account.movedTo.name}` : 'Move to provider'} onCancel={onClose} busy={busy}>
    <div className="space-y-4 text-sm">
      {error && <div role="alert" className="rounded-lg border border-negative/30 bg-negative/10 text-negative px-3 py-2">{error}</div>}
      {!account.movedTo && <>
        <p className="text-text-secondary">Choose the account that continues <span className="text-text-primary">{account.name}</span>. Its TradeZella history then becomes part of that account.</p>
        {targets && !targets.length && !error ? <p className="rounded-lg border border-border p-3 text-text-secondary">There is no provider account yet. Connect your broker or import its CSV file first, then come back here.</p>
          : <label className="block text-text-secondary">Provider account
            <select value={target} disabled={busy || !targets} onChange={event => choose(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-bg-page px-3 py-2 text-text-primary">
              <option value="">{targets ? 'Choose an account' : 'Loading…'}</option>
              {(targets || []).map(item => <option key={item.key} value={item.key}>{providerLabel(item.provider)} · {item.name}</option>)}
            </select></label>}
      </>}
      {busy && !preview && target && <p className="text-text-secondary">Comparing trades…</p>}
      {preview && <>
        {!account.movedTo && <ul className="rounded-lg border border-border divide-y divide-border">
          <li className="p-3"><div className="text-text-primary font-medium">{trades(preview.matched)} in both</div><div className="text-text-secondary text-xs mt-0.5">The provider’s trade stays. Your notes, tags, pictures and rule checks move to it.</div></li>
          <li className="p-3"><div className="text-text-primary font-medium">{trades(preview.historyOnly)} only in TradeZella</div><div className="text-text-secondary text-xs mt-0.5">Added to {preview.target.name} unchanged.</div></li>
          {preview.uncertain > 0 && <li className="p-3"><div className="text-text-primary font-medium">{trades(preview.uncertain)} uncertain</div><div className="text-text-secondary text-xs mt-0.5">You can decide below, or later.</div></li>}
        </ul>}
        {!account.movedTo && preview.total > 0 && !preview.matched && !preview.uncertain && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-text-primary">No trade exists in both accounts. That is normal if the provider only has newer trades. Otherwise, check that this is the right account.</p>}
        {preview.currencyDiffers && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-text-primary">The TradeZella history is in {preview.currencyDiffers}, and {preview.target.name} is in {preview.target.currencyCode}. Amounts are not converted.</p>}
        {preview.reviews.length > 0 && <TradeZellaReview moving reviews={preview.reviews} candidates={preview.candidates} decisions={decisions} onChange={setDecisions} disabled={busy} formatTime={formatDateTimeEST}/>}
        {account.movedTo && !preview.reviews.length && <p className="text-text-secondary">There are no possible duplicates left.</p>}
        {preview.matched + linked > 0 && <p className="text-text-secondary">Replacing the TradeZella copy of {trades(preview.matched + linked)} can’t be undone.{account.movedTo ? '' : ' The rest can be separated again.'}</p>}
      </>}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-border bg-bg-input px-4 py-2 text-text-primary disabled:opacity-40">Cancel</button>
        <button type="button" disabled={busy || !preview || !!account.movedTo && !Object.keys(decisions).length} onClick={move} className="rounded-lg bg-accent px-4 py-2 font-semibold text-accent-text disabled:opacity-40">{account.movedTo ? 'Save choices' : 'Move account'}</button>
      </div>
    </div>
  </AppModal>;
}
module.exports = TradeZellaMoveModal;
