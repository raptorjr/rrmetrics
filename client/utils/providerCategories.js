// Capability membership is independent of provider identity. Add a category only
// when the corresponding integration exists; coming-soon brokers retain their status.
const categories={historical_futures:['Market Data'],tradezella:[],projectx:['Prop Firms'],tradovate:['Brokers'],ninjatrader:['Brokers'],robinhood:['Brokers'],webull:['Brokers'],alpha_futures:['Prop Firms'],apex_trader_funding:['Prop Firms'],tradeify:['Prop Firms'],my_funded_futures:['Prop Firms'],lucid_trading:['Prop Firms'],top_one_futures:['Prop Firms'],fundednext_futures:['Prop Firms'],blue_guardian:['Prop Firms']};
const providerCategories=provider=>categories[provider.key]??[];
module.exports={providerCategories};
