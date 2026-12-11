// Synthetic TopstepX fixtures with a fixed UTC clock and deliberately simple prices.
const account = 'CSV Acceptance A';
const contract = 'MGCH5';
const orderHeader = 'Id,AccountName,ContractName,Status,Type,Size,Side,CreatedAt,FilledAt,ExecutePrice,PositionDisposition';
const time = second => '02/03/2025 09:00:' + String(second).padStart(2, '0') + ' +00:00';
const order = (id, second, side, disposition, price, size, owner = account) =>
  [id, owner, contract, 'Filled', 'Market', size, side, time(second), time(second), price, disposition].join(',');
const orders = (...rows) => [orderHeader, ...rows].join('\r\n');

// Three MGC contracts at 200, with exits at 202 (one) and 205 (two).
// Gross = (2 + 2 * 5) * 10 = 120. Reported round-trip sums are 3 fees and 1.5 commissions.
const opening = order('open', 0, 'Bid', 'Opening', 200, 3);
const partial = order('partial', 10, 'Ask', 'Closing', 202, 1);
const closing = order('close', 20, 'Ask', 'Closing', 205, 2);
const trades = [
  'Id,ContractName,EnteredAt,ExitedAt,EntryPrice,ExitPrice,Fees,PnL,Size,Type,Commissions',
  ['trade-1', contract, time(0), time(10), 200, 202, 1, 20, 1, 'Long', 0.5].join(','),
  ['trade-2', contract, time(0), time(20), 200, 205, 2, 100, 2, 'Long', 1].join(','),
].join('\r\n');

module.exports = {account, contract, order, orders, opening, partial, closing, trades};
