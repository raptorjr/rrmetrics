const NO_ACCOUNTS = '__rrmetrics_no_accounts__';

const getTradeAccountKey = (trade, accountBrokers = {}) => {
  if (trade.domain === 'backtesting' && (trade.replayAccountId || trade.replaySessionId)) return 'replay::'+(trade.replayAccountId || trade.replaySessionId);
  // TradeZella history that joined a provider account carries that account's key.
  if(trade.movedAccountKey)return trade.movedAccountKey;
  const name = trade.account || 'Manual';
  if(trade.tradovateSource==='csv-test'&&trade.csvTestAccountId)return 'csv-test::'+trade.csvTestAccountId;

  // Generic CSV trades encode the account UUID in their durable journal ID.
  // A display-name change or collision cannot change the account scope.
  if(trade.tradovateSource==='generic-csv'){
    const match=String(trade._id||'').match(/^gcsv:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):[0-9a-f]{64}$/);
    if(match)return 'generic-csv::'+match[1];
  }

  if (trade.projectxSource === 'topstep-csv') return 'topstep-csv::'+name;

  // ProjectX/Topstep trade IDs encode both the connection and exchange account ID.
  if (trade.projectxSource === 'projectx' && trade.projectxTradeId) {
    const match = String(trade.projectxTradeId).match(/^px:([^:]+):px:([^:]+):/);
    if (match) return `projectx::${match[1]}::${match[2]}`;
  }

  // TradeZella accounts can share display names with live broker accounts.
  if (trade.tradovateSource === 'tradezella') return `tradezella::${name}`;

  if (trade.brokerConnectionId) {
    return `broker::${trade.brokerConnectionId}::${name}`;
  }

  return `manual::${name}`;
};

const getTradeAccountEntries = (trades = [], accountBrokers = {}) => {
  const entries = new Map();
  for (const trade of trades || []) {
    const name = trade.account || 'Manual';
    const key = getTradeAccountKey(trade, accountBrokers);
    if (!entries.has(key)) {
      let provider = 'manual';
      if (trade.movedAccountKey) provider = trade.provider || 'broker';
      else if (key.startsWith('csv-test::')) provider = 'csv-test';
      else if (key.startsWith('topstep-csv::') || key.startsWith('projectx::')) provider = 'projectx';
      else if (key.startsWith('generic-csv::')) provider = trade.provider || 'generic-csv';
      else if (key.startsWith('tradezella::')) provider = 'tradezella';
      else if (trade.brokerConnectionId) provider = trade.provider || accountBrokers[name] || 'broker';
      entries.set(key, { key, name, provider });
    }
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name) || a.provider.localeCompare(b.provider));
};

module.exports = { NO_ACCOUNTS, getTradeAccountKey, getTradeAccountEntries };
