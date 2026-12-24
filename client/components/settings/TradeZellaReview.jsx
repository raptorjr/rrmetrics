const React = require('react');

const price = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 6 });
const signed = value => value == null ? 'no P&L' : (value < 0 ? '−' : '') + Math.abs(value).toFixed(2);
const side = quantity => `${quantity < 0 ? 'Short' : 'Long'} ${Math.abs(quantity)}`;

// A row can only be linked to trades that are already in RR. Candidates from
// another account in the same file are explained, not offered as a link.
function optionsFor(match, candidates) {
  const ids = match.existingTradeIds.filter(id => candidates[id]);
  return [
    ...ids.map((id, index) => ({ key: 'link:' + id, label: ids.length > 1 ? `Link to trade ${index + 1}` : 'Link to this trade', value: { action: 'link', tradeIds: [id] } })),
    ...(ids.length > 1 ? [{ key: 'link:all', label: `Link to all ${ids.length} trades`, value: { action: 'link', tradeIds: ids } }] : []),
    { key: 'add', label: 'Add as a new trade', value: { action: 'add' } },
    { key: 'skip', label: 'Skip', value: { action: 'skip' } },
  ];
}
const keyOf = decision => !decision ? '' : decision.action !== 'link' ? decision.action
  : decision.tradeIds.length > 1 ? 'link:all' : 'link:' + decision.tradeIds[0];

function TradeZellaReview({ reviews, candidates, decisions, onChange, disabled, formatTime }) {
  const undecided = reviews.filter(({ row }) => !decisions[row.sourceRow]);
  const set = (rowNumber, value) => {
    const next = { ...decisions };
    if (value) next[rowNumber] = value; else delete next[rowNumber];
    onChange(next);
  };
  const setRest = action => onChange({ ...decisions, ...Object.fromEntries(undecided.map(({ row }) => [row.sourceRow, { action }])) });
  return (
    <section className="rounded-xl border border-warning/40 bg-bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-semibold text-text-primary">Is this the same trade?</h2>
          <p className="text-xs text-text-secondary mt-1">These trades look like ones you already have, but RR can’t be sure. Trades you leave undecided are not imported.</p>
        </div>
        <span className="text-sm font-semibold text-text-primary">{undecided.length} of {reviews.length} undecided</span>
      </div>
      {undecided.length > 1 && <div className="flex flex-wrap gap-2 mb-4 text-xs">
        <button disabled={disabled} onClick={() => setRest('add')} className="rounded-lg border border-border px-3 py-2 text-text-primary disabled:opacity-40">Add all undecided</button>
        <button disabled={disabled} onClick={() => setRest('skip')} className="rounded-lg border border-border px-3 py-2 text-text-primary disabled:opacity-40">Skip all undecided</button>
      </div>}
      <ul className="space-y-3 max-h-[32rem] overflow-y-auto">
        {reviews.map(({ row, match }) => {
          const known = match.existingTradeIds.filter(id => candidates[id]);
          return <li key={row.sourceRow} className="rounded-lg border border-border p-3 text-xs">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_12rem] items-start">
              <div><div className="text-text-muted mb-1">In TradeZella · {row.sourceAccount}</div>
                <div className="text-text-primary">{row.ticker} · {side(row.quantity)} · {signed(row.manualPL)}</div>
                <div className="text-text-secondary">{formatTime(row.enterTime)} · {price(row.enterPrice)} → {price(row.exitPrice)}</div></div>
              <div className="space-y-2">{known.map((id, index) => <div key={id}><div className="text-text-muted mb-1">In RR · {candidates[id].account || 'Manual'}{known.length > 1 ? ` · trade ${index + 1}` : ''}</div>
                <div className="text-text-primary">{candidates[id].ticker} · {side(candidates[id].quantity)} · {signed(candidates[id].netPL)}</div>
                <div className="text-text-secondary">{formatTime(candidates[id].enterTime)} · {price(candidates[id].enterPrice)} → {price(candidates[id].exitPrice)}</div></div>)}
                {!known.length && <div className="text-text-secondary">The same trade is also in another account in this file.</div>}</div>
              <select aria-label={`Choice for row ${row.sourceRow}`} disabled={disabled} value={keyOf(decisions[row.sourceRow])}
                onChange={event => set(row.sourceRow, optionsFor(match, candidates).find(option => option.key === event.target.value)?.value)}
                className="w-full rounded-lg border border-border bg-bg-page px-3 py-2 text-sm text-text-primary">
                <option value="">Choose…</option>
                {optionsFor(match, candidates).map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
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
