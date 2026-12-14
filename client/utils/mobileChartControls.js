// Phone-only drawing preferences. Timeframe pins belong to the native chart widget.
const KEY='rr:mobile-chart-controls:v1';
const TOOLS=[['horizontalLine','Horizontal line'],['trendLine','Trend line'],['ray','Ray'],['horizontalRay','Horizontal ray'],['rectangle','Rectangle'],['fibRetracement','Fib retracement'],['verticalLine','Vertical line'],['measure','Measure'],['priceRange','Price range'],['text','Text'],['eraser','Eraser']];
// Catalogue matches the pinned TradeCanvas 076a2b9 widgetConfig. Runtime
// availability is still checked against the actual chart descriptors.
const TOOL_GROUPS=[
 {
  "label": "Lines",
  "tools": [
   [
    "trendLine",
    "Trend Line"
   ],
   [
    "ray",
    "Ray"
   ],
   [
    "extendedLine",
    "Extended Line"
   ],
   [
    "infoLine",
    "Info Line"
   ],
   [
    "trendAngle",
    "Trend Angle"
   ],
   [
    "horizontalLine",
    "Horizontal Line"
   ],
   [
    "horizontalRay",
    "Horizontal Ray"
   ],
   [
    "verticalLine",
    "Vertical Line"
   ],
   [
    "crossLine",
    "Cross Line"
   ],
   [
    "parallelChannel",
    "Parallel Channel"
   ],
   [
    "regressionChannel",
    "Regression Channel"
   ],
   [
    "disjointChannel",
    "Disjoint Channel"
   ],
   [
    "flatTopBottom",
    "Flat Top/Bottom"
   ]
  ]
 },
 {
  "label": "Fibonacci",
  "tools": [
   [
    "fibRetracement",
    "Fib Retracement"
   ],
   [
    "fibExtension",
    "Fib Extension"
   ],
   [
    "fibChannel",
    "Fib Channel"
   ],
   [
    "fibTimeZones",
    "Fib Time Zones"
   ],
   [
    "fibSpeedResistanceFan",
    "Fib Speed Resistance Fan"
   ],
   [
    "fibArcs",
    "Fib Speed Resistance Arcs"
   ],
   [
    "fibCircles",
    "Fib Circles"
   ],
   [
    "fibSpiral",
    "Fib Spiral"
   ],
   [
    "fibWedge",
    "Fib Wedge"
   ],
   [
    "pitchfork",
    "Pitchfork"
   ],
   [
    "schiffPitchfork",
    "Schiff Pitchfork"
   ],
   [
    "modifiedSchiffPitchfork",
    "Modified Schiff Pitchfork"
   ],
   [
    "gannFan",
    "Gann Fan"
   ],
   [
    "gannBox",
    "Gann Box"
   ],
   [
    "gannSquare",
    "Gann Square"
   ],
   [
    "pitchfan",
    "Pitchfan"
   ],
   [
    "cyclicLines",
    "Cyclic Lines"
   ],
   [
    "timeCycles",
    "Time Cycles"
   ],
   [
    "sineLine",
    "Sine Line"
   ]
  ]
 },
 {
  "label": "Patterns",
  "tools": [
   [
    "xabcdPattern",
    "XABCD Pattern"
   ],
   [
    "abcdPattern",
    "ABCD Pattern"
   ],
   [
    "headAndShoulders",
    "Head and Shoulders"
   ],
   [
    "cypherPattern",
    "Cypher Pattern"
   ],
   [
    "threeDrives",
    "Three Drives Pattern"
   ],
   [
    "elliottWave",
    "Elliott Wave"
   ],
   [
    "elliottImpulse",
    "Elliott Impulse Wave"
   ],
   [
    "elliottCorrection",
    "Elliott Correction Wave"
   ],
   [
    "elliottTriangle",
    "Elliott Triangle Wave"
   ],
   [
    "elliottDoubleCombo",
    "Elliott Double Combo Wave"
   ],
   [
    "elliottTripleCombo",
    "Elliott Triple Combo Wave"
   ]
  ]
 },
 {
  "label": "Forecasting",
  "tools": [
   [
    "riskReward",
    "Long/Short Position"
   ],
   [
    "anchoredVWAP",
    "Anchored VWAP"
   ],
   [
    "volumeProfileRange",
    "Fixed Range Volume Profile"
   ],
   [
    "forecast",
    "Forecast"
   ],
   [
    "projection",
    "Projection"
   ],
   [
    "barsPattern",
    "Bars Pattern"
   ],
   [
    "priceRange",
    "Price Range"
   ],
   [
    "dateRange",
    "Date Range"
   ],
   [
    "dateAndPriceRange",
    "Date and Price Range"
   ],
   [
    "measure",
    "Measure"
   ]
  ]
 },
 {
  "label": "Shapes",
  "tools": [
   [
    "rectangle",
    "Rectangle"
   ],
   [
    "rotatedRectangle",
    "Rotated Rectangle"
   ],
   [
    "circle",
    "Circle"
   ],
   [
    "ellipse",
    "Ellipse"
   ],
   [
    "triangle",
    "Triangle"
   ],
   [
    "polyline",
    "Polyline"
   ],
   [
    "curve",
    "Curve"
   ],
   [
    "arc",
    "Arc"
   ],
   [
    "brush",
    "Brush"
   ],
   [
    "highlighter",
    "Highlighter"
   ],
   [
    "path",
    "Path"
   ]
  ]
 },
 {
  "label": "Annotation",
  "tools": [
   [
    "text",
    "Text"
   ],
   [
    "priceLabel",
    "Price Label"
   ],
   [
    "arrow",
    "Arrow"
   ],
   [
    "note",
    "Note"
   ],
   [
    "callout",
    "Callout"
   ],
   [
    "flag",
    "Flag Mark"
   ],
   [
    "arrowMark",
    "Arrow Mark"
   ],
   [
    "icon",
    "Icon"
   ],
   [
    "signpost",
    "Signpost"
   ],
   [
    "balloon",
    "Balloon"
   ],
   [
    "anchoredText",
    "Anchored Text"
   ],
   [
    "anchoredNote",
    "Anchored Note"
   ]
  ]
 },
 {
  "label": "Other",
  "tools": [
   [
    "eraser",
    "Eraser"
   ]
  ]
 }
];
const TOOL_IDS=new Set(TOOL_GROUPS.flatMap(g=>g.tools.map(([id])=>id)));
const DEFAULT_TOOLS=TOOLS.map(([id])=>id);
const validInterval=x=>typeof x==='string'&&/^[1-9]\d{0,4}[smhdwM]$/.test(x);
function readMobileChartPreferences(raw){
 let p;try{p=typeof raw==='string'?JSON.parse(raw):raw;}catch{}
 const favoriteTools=Array.isArray(p?.favoriteTools)?[...new Set(p.favoriteTools.filter(id=>TOOL_IDS.has(id)))]:[];
 return {favoriteTools:favoriteTools.length?favoriteTools:DEFAULT_TOOLS.slice(),tool:typeof p?.tool==='string'&&/^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(p.tool)?p.tool:'horizontalLine'};
}
// Read on every picker opening from the same live widget that owns the stars.
function widgetTimeframeFavorites(widget,allowed){
 const pins=new Set(widget?.getTimeframeFavorites()||[]);
 return [...new Set((allowed||[]).filter(tf=>validInterval(tf)&&pins.has(tf)))];
}
function toggleWidgetTimeframeFavorite(widget,tf,allowed){
 if(!widget||!allowed.includes(tf)||!validInterval(tf))return false;
 const current=widgetTimeframeFavorites(widget,allowed);
 if(current.includes(tf)&&current.length===1)return false;
 widget.setTimeframeFavorite(tf,!current.includes(tf));
 return true;
}
function availableToolFavorites(p,allowed){
 const ids=new Set(allowed);
 const favorites=p.favoriteTools.filter(id=>ids.has(id));
 return favorites.length?favorites:DEFAULT_TOOLS.filter(id=>ids.has(id)).slice(0,5).concat(DEFAULT_TOOLS.some(id=>ids.has(id))?[]:allowed.slice(0,1));
}
function toggleToolFavorite(p,id,allowed){
 if(!allowed.includes(id))return p;
 const current=availableToolFavorites(p,allowed);
 if(current.includes(id)&&current.length===1)return p;
 const next=current.includes(id)?current.filter(x=>x!==id):[...current,id];
 return {...p,favoriteTools:[...new Set([...p.favoriteTools.filter(x=>!allowed.includes(x)),...next])]};
}
function supportedToolGroups(chart){
 if(!chart)return [];
 const whitelist=chart.getFeatures().drawingTools;
 if(!chart.getFeatures().drawings)return [];
 return TOOL_GROUPS.map(g=>({...g,tools:g.tools.filter(([id])=>id==='eraser'||((!whitelist?.length||whitelist.includes(id))&&chart.getDrawingToolDescriptor(id)))})).filter(g=>g.tools.length);
}
function toolName(id){return TOOLS.find(([key])=>key===id)?.[1]||TOOL_GROUPS.flatMap(g=>g.tools).find(([key])=>key===id)?.[1]||id;}
module.exports={KEY,TOOLS,TOOL_GROUPS,readMobileChartPreferences,widgetTimeframeFavorites,toggleWidgetTimeframeFavorite,availableToolFavorites,toggleToolFavorite,supportedToolGroups,toolName};
