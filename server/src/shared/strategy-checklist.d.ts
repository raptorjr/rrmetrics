import type { StrategyDefinition, Condition } from '../db/strategy-catalogue';
export type Answer={id:string;answer:'yes'|'no'};
export type Evidence={strategyId:string;version:number;answers:Answer[];orderId:string;submittedAt:number;acknowledged:boolean};
export function entryConditions(definition:StrategyDefinition):Condition[];
export function evaluateChecklist(definition:StrategyDefinition,answers:Answer[]):{checks:(Condition&{answer:'yes'|'no'|'unknown';satisfied:boolean|null})[];eligible:boolean;optionalPercent:number|null;confirmed:number;optionalCount:number;unanswered:number;notMet:number};
export function validAnswers(definition:StrategyDefinition,answers:unknown):answers is Answer[];
export function setAnswer(answers:Answer[],id:string,answer:string):Answer[];
export function makeEvidence(strategy:{id:string;version:number}|null,answers:Answer[],orderId:string,submittedAt:number,acknowledged:boolean):Evidence|null;
