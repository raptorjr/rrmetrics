// Native indicator-owned volume. The overlay delegates bars to TradeCanvas's
// original pixel-snapped Canvas/WebGL renderer; its optional average is
// calculated only over the visible window. The separate pane uses native plots.
const {IndicatorBase,IndicatorValueMap}=require('@tradecanvas/chart');
const VOLUME_ID='rr-volume',PANE_ID='rr-volume-pane';
const DEFAULT_HEIGHT=11.5;
const commonDefaults={showAverage:false,period:20,opacity:100};
const commonInputs={
 showAverage:{kind:'boolean',label:'Show moving average'},
 period:{kind:'int',label:'Moving average period',min:1,max:500},
 opacity:{kind:'number',label:'Bar opacity (%)',min:0,max:100,step:5},
};
const plots=[
 {key:'value',title:'Volume',color:0,kind:'histogram',tone:{field:'up'},downColor:1},
 {key:'average',title:'Moving average',color:2,kind:'line'},
];
const defaultStyle=theme=>({colors:[theme.candleUp,theme.candleDown,theme.lineColor],lineWidths:[1.5],opacity:1});
function bounded(n,min,max,fallback){const value=Number(n);return Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;}
function options(params={}){
 return {showAverage:params.showAverage===true,period:Math.round(bounded(params.period,1,500,20)),
  opacity:bounded(params.opacity,0,100,100)/100,heightRatio:bounded(params.height,5,50,DEFAULT_HEIGHT)/100};
}
const shown=(style,key)=>style.plots?.[key]?.visible!==false;
const volume=bar=>Number.isFinite(bar?.volume)&&bar.volume>0?bar.volume:0;
const label=p=>p.showAverage===true?'Volume · MA '+options(p).period:'Volume';
// Seed the trailing sum once, then walk only the requested tail.
function forVolumePoints(data,from,to,period,visit){
 let sum=0;
 for(let i=Math.max(0,from-period+1);i<from;i++)sum+=volume(data[i]);
 for(let i=from;i<=to;i++){
  sum+=volume(data[i]);
  if(i-period>=0&&i!==from)sum-=volume(data[i-period]);
  visit(i,volume(data[i]),i+1>=period?sum/period:undefined);
 }
}
function drawOverlayAverage(ctx,output,vp,style){
 const opt=output.meta,data=vp.data;
 if(!opt.showAverage||!shown(style,'average')||!data?.length)return;
 const from=Math.max(0,Math.floor(vp.visibleRange.from)),to=Math.min(data.length-1,Math.ceil(vp.visibleRange.to));
 if(to<from)return;
 let max=0;for(let i=from;i<=to;i++)max=Math.max(max,volume(data[i]));
 if(!max)return;
 const rect=vp.chartRect,bottom=rect.y+rect.height,band=rect.height*opt.heightRatio;
 const unit=vp.barWidth+vp.barSpacing,offset=rect.x-vp.offset+vp.barWidth/2;
 ctx.save();
 try{
  ctx.beginPath();ctx.rect(rect.x,bottom-band,rect.width,band);ctx.clip();
  ctx.strokeStyle=style.colors[2]??style.colors[0];ctx.lineWidth=style.lineWidths?.[0]??1.5;
  const dash=style.plots?.average?.lineStyle;ctx.setLineDash(dash==='dashed'?[6,4]:dash==='dotted'?[1,3]:[]);
  ctx.beginPath();let started=false;
  forVolumePoints(data,from,to,opt.period,(i,_v,average)=>{
   if(average===undefined)return;
   const x=i*unit+offset,y=bottom-average*band/max;
   if(started)ctx.lineTo(x,y);else{ctx.moveTo(x,y);started=true;}
  });
  if(started)ctx.stroke();
 }finally{ctx.restore();}
}
// The legend reads one revealed candle and at most the configured trailing
// period. It does not create a second per-candle history array.
function volumeLegendPoint(data,index,params){
 const bar=data[index];if(!bar)return null;
 const opt=options(params),point={value:volume(bar),up:bar.close>=bar.open?1:0};
 if(opt.showAverage&&index+1>=opt.period){
  let sum=0;for(let i=index-opt.period+1;i<=index;i++)sum+=volume(data[i]);
  point.average=sum/opt.period;
 }
 return point;
}
const volumeIndicator={
 descriptor:{id:VOLUME_ID,name:'Volume',shortName:'Volume',placement:'overlay',category:'volume',
  independentScale:true,readsExchangeTimeZone:false,legendLabel:label,legendPoint:volumeLegendPoint,legendValueFormat:'volume',
  defaultConfig:{...commonDefaults,height:DEFAULT_HEIGHT},inputs:{...commonInputs,height:{kind:'number',label:'Height (% of chart)',min:5,max:50,step:.5}},
  plots,defaultStyle},
 // The original volume renderer reads the chart's OHLCV bars directly.
 // No duplicate history, volume arrays or rolling sums on each replay tick.
 calculate(_data,config){return {values:new Map(),meta:options(config.params)};},
 update(_data,_config,previous){return previous;},
 volumeBand(config,style){
  const opt=options(config.params),drawBars=shown(style,'value')&&opt.opacity>0;
  if(!drawBars&&!(opt.showAverage&&shown(style,'average')))return null;
  return {heightRatio:opt.heightRatio,up:style.colors[0],down:style.colors[1]??style.colors[0],opacity:opt.opacity,drawBars};
 },
 render:drawOverlayAverage,
};
class VolumePaneIndicator extends IndicatorBase {
 descriptor={id:PANE_ID,name:'Volume (separate pane)',shortName:'Volume',placement:'panel',category:'volume',
  readsExchangeTimeZone:false,legendLabel:label,legendValueFormat:'volume',defaultConfig:commonDefaults,inputs:commonInputs,plots,scale:{min:0,zero:true},defaultStyle};
 calculate(data,config){
  const out={values:new IndicatorValueMap(),series:[],meta:options(config.params)};
  this.fill(data,out,0);return out;
 }
 update(data,config,previous,from){
  if(!this.canResume(data,previous,from))return null;
  previous.meta=options(config.params);this.fill(data,previous,from);return previous;
 }
 fill(data,out,from){
  const opt=out.meta;
  forVolumePoints(data,from,data.length-1,opt.showAverage?opt.period:1,(i,value,average)=>{
   const bar=data[i],point={value,up:bar.close>=bar.open?1:0};
   if(opt.showAverage&&average!==undefined)point.average=average;
   this.writePoint(out,data,i,point);
  });
 }
 render(ctx,out,vp,style,context){
  const opt=out.meta;
  if(shown(style,'value')&&opt.opacity>0){
   ctx.save();try{
    ctx.globalAlpha*=opt.opacity;
    super.render(ctx,out,vp,{...style,plots:{...style.plots,average:{visible:false}}},context);
   }finally{ctx.restore();}
  }
  if(opt.showAverage&&shown(style,'average')){
   super.render(ctx,out,vp,{...style,plots:{...style.plots,value:{visible:false}}},context);
  }
 }
}
const volumePaneIndicator=new VolumePaneIndicator();
const volumeChartPlugins=[{kind:'indicator',plugin:volumeIndicator},{kind:'indicator',plugin:volumePaneIndicator}];
// A legacy layout stores volume separately from its indicator list. A new
// layout stores the indicator (or its intentional absence) and has the old
// setting disabled. This flag is also carried into the next Practice month.
function migrateVolumeLayout(layout){
 return {...layout,cells:layout.cells.map(cell=>{
  const legacy=cell.settings?.volumeVisible!==false;
  const settings={...cell.settings,volumeVisible:false};
  // Legacy v1 never promised an indicator list. Upgrade only to v2,
  // so its missing v3 style overrides are not interpreted as an explicit reset.
  const chart=cell.chart??(legacy?null:{version:2,indicators:[],drawings:[]});
  if(!chart)return {...cell,settings};
  const indicators=Array.isArray(chart.indicators)?chart.indicators:[];
  const version=Number(chart.version)>=2?chart.version:2;
  if(!legacy||indicators.some(ind=>ind.id===VOLUME_ID||ind.id===PANE_ID))return {...cell,settings,chart:{...chart,version,indicators}};
  let id='rr-volume-migrated',n=1;while(indicators.some(ind=>ind.instanceId===id))id='rr-volume-migrated-'+n++;
  return {...cell,settings,chart:{...chart,version,indicators:[{id:VOLUME_ID,instanceId:id,params:{}},...indicators]}};
 })};
}
function markManagedVolumeLayout(layout){
 return {...layout,cells:layout.cells.map(cell=>({...cell,settings:{...cell.settings,volumeVisible:false}}))};
}
module.exports={VOLUME_ID,PANE_ID,volumeIndicator,volumePaneIndicator,volumeChartPlugins,options,forVolumePoints,migrateVolumeLayout,markManagedVolumeLayout};
