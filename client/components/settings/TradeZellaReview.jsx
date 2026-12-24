const React = require('react');

const price = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 6 });
const signed = value => value == null ? 'no P&L' : (value < 0 ? '−' : '') + Math.abs(value).toFixed(2);
const side = quantity => `${quantity < 0 ? 'Short' : 'Long'} ${Math.abs(quantity)}`;

// A row can only be linked to trades that are already in RR. Candidates from
// another account in the same file are explained, not offered as a link.
function optionsFor(match, candidates, moving) {
  const ids = match.existingTradeIds.filter(id => candidates[id]);
  return [
    ...ids.map((id, index) => ({ key: 'link:' + id, label: ids.length > 1 ? `Link to trade ${index + 1}` : 'Link to this trade', value: { action: 'link', tradeIds: [id] } })),
    ...(ids.length > 1 ? [{ key: 'link:all', label: `Link to all ${ids.length} trades`, value: { action: 'link', tradeIds: ids } }] : []),
    ...(moving ? [{ key: 'keep', label: 'Different trade, keep both', value: { action: 'keep' } }] : [
      { key: 'add', label: 'Add as a new trade', value: { action: 'add' } },
      { key: 'skip', label: 'Skip', value: { action: 'skip' } },
    ]),
  ];
}
const idOf = row => row.key ?? row.sourceRow;
const keyOf = decision => !decision ? '' : decision.action !== 'link' ? decision.action
  : decision.tradeIds.length > 1 ? 'link:all' : 'link:' + decision.tradeIds[0];

const BULK = 'rounded-lg border border-border px-3 py-2 text-text-primary disabled:opacity-40';

function TradeZellaReview({ reviews, candidates, decisions, onChange, disabled, formatTime, moving = false }) {
  const undecided = reviews.filter(({ row }) => !decisions[idOf(row)]);
  const set = (rowNumber, value) => {
    const next = { ...decisions };
    if (value) next[rowNumber] = value; else delete next[rowNumber];
    onChange(next);
  };
  const setRest = action => onChange({ ...decisions, ...Object.fromEntries(undecided.map(({ row }) => [idOf(row), { action }])) });
  // Only rows with one possible trade that no other row also points at.
  const known = match => match.existingTradeIds.filter(id => candidates[id]);
  const uses = new Map();
  for (const { match } of reviews) for (const id of known(match)) uses.set(id, (uses.get(id) || 0) + 1);
  const single = undecided.filter(({ match }) => known(match).length === 1 && uses.get(known(match)[0]) === 1);
  const linkSingle = () => onChange({ ...decisions, ...Object.fromEntries(single.map(({ row, match }) => [idOf(row), { action: 'link', tradeIds: known(match) }])) });
  return (
    <section className="rounded-xl border border-warning/40 bg-bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-semibold text-text-primary">Is this the same trade?</h2>
          <p className="text-xs text-text-secondary mt-1">{moving ? 'These trades look alike, but RR can’t be sure. Linking keeps the provider’s trade and moves your notes and tags to it. Undecided trades stay as they are.' : 'These trades look like ones you already have, but RR can’t be sure. Trades you leave undecided are not imported.'}</p>
        </div>
        <span className="text-sm font-semibold text-text-primary">{undecided.length} of {reviews.length} undecided</span>
      </div>
      {undecided.length > 1 && <div className="flex flex-wrap gap-2 mb-4 text-xs">
        {single.length > 1 && <button disabled={disabled} onClick={linkSingle} className={BULK}>Link {single.length} with one possible match</button>}
        {(moving ? [['keep', 'Keep both for all undecided']] : [['add', 'Add all undecided'], ['skip', 'Skip all undecided']]).map(([action, label]) =>
          <button key={action} disabled={disabled} onClick={() => setRest(action)} className={BULK}>{label}</button>)}
      </div>}
      <ul className="space-y-3 max-h-[32rem] overflow-y-auto">
        {reviews.map(({ row, match }) => {
          const trades = known(match);
          return <li key={idOf(row)} className="rounded-lg border border-border p-3 text-xs">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_12rem] items-start">
              <div><div className="text-text-muted mb-1">In TradeZella · {row.sourceAccount}</div>
                <div className="text-text-primary">{row.ticker} · {side(row.quantity)} · {signed(row.manualPL)}</div>
                <div className="text-text-secondary">{formatTime(row.enterTime)} · {price(row.enterPrice)} → {price(row.exitPrice)}</div></div>
              <div className="space-y-2">{trades.map((id, index) => <div key={id}><div className="text-text-muted mb-1">In RR · {candidates[id].account || 'Manual'}{trades.length > 1 ? ` · trade ${index + 1}` : ''}</div>
                <div className="text-text-primary">{candidates[id].ticker} · {side(candidates[id].quantity)} · {signed(candidates[id].netPL)}</div>
                <div className="text-text-secondary">{formatTime(candidates[id].enterTime)} · {price(candidates[id].enterPrice)} → {price(candidates[id].exitPrice)}</div></div>)}
                {!trades.length && <div className="text-text-secondary">The same trade is also in another account in this file.</div>}</div>
              <select aria-label={`Choice for ${row.ticker} ${formatTime(row.enterTime)}`} disabled={disabled} value={keyOf(decisions[idOf(row)])}
                onChange={event => set(idOf(row), optionsFor(match, candidates, moving).find(option => option.key === event.target.value)?.value)}
                className="w-full rounded-lg border border-border bg-bg-page px-3 py-2 text-sm text-text-primary">
                <option value="">Choose…</option>
                {optionsFor(match, candidates, moving).map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
              </select>
            </div>
            <p className="mt-2 text-text-muted">{match.reason}</p>
          </li>;
        })}
      </ul>
    </section>
  );
}

module.exports = TradeZellaReview;
