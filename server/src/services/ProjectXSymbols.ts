// TopstepX's contract IDs use an internal code for many products: E-mini S&P is
// CON.F.US.EP.H27, while its name, and everyone else, says ES. The provider's
// own contract names win once RR has seen them; this list is the start value.
// Keep it equal to client/utils/marketSymbols.js (a test compares them).
export const PROJECTX_SYMBOLS:Readonly<Record<string,string>>=Object.freeze({
 EP:'ES',ENQ:'NQ',EU6:'6E',BP6:'6B',DA6:'6A',CA6:'6C',JY6:'6J',SF6:'6S',MX6:'6M',NE6:'6N',EEU:'E7',
 GMET:'MET',GMCD:'MCD',CLE:'CL',NQM:'QM',MCLE:'MCL',NGE:'NG',NQG:'QG',RBE:'RB',HOE:'HO',PLE:'PL',
 GCE:'GC',SIE:'SI',CPE:'HG',TUA:'ZT',FVA:'ZF',TYA:'ZN',USA:'ZB',ULA:'UB',TNA:'TN',ZCE:'ZC',ZWA:'ZW',
 ZSE:'ZS',ZME:'ZM',ZLE:'ZL',GLE:'LE'
});
const learned=new Map<string,string>();
const DELIVERY=/^CON\.F\.US\.([A-Z0-9]+)\.([FGHJKMNQUVXZ])\d{1,4}$/;
export function learnProjectXSymbol(id:string,name:string){
 const contract=DELIVERY.exec(id),named=/^([A-Z0-9]{1,6})([FGHJKMNQUVXZ])\d{1,4}$/.exec(name);
 if(contract&&named&&contract[2]===named[2]&&contract[1]!==named[1])learned.set(contract[1],named[1]);
}
// Internal code (EP) -> common symbol (ES). Anything else is returned as it is.
export const projectXSymbol=(root:string):string=>learned.get(root)??(Object.hasOwn(PROJECTX_SYMBOLS,root)?PROJECTX_SYMBOLS[root]:root);
export const internalProjectXRoots=():string[]=>[...new Set([...Object.keys(PROJECTX_SYMBOLS),...learned.keys()])].filter(root=>projectXSymbol(root)!==root);
