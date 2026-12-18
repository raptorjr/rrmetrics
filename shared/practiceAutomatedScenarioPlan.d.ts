export interface PracticeScenarioPlan { schema:string; name:string; steps:ReadonlyArray<Readonly<Record<string,unknown>>> }
export interface PracticeScenarioPreference { source:string; result:Record<string,unknown>|null }
export const SCHEMA:string;
export const RESULT_SCHEMA:string;
export const ROUTES:Readonly<Record<string,string>>;
export const OUTCOMES:Readonly<Record<string,string>>;
export function parseAutomatedScenario(source:unknown):PracticeScenarioPlan;
export function validScenarioResult(result:unknown,plan:PracticeScenarioPlan):boolean;
export function practiceScenarioPreference(value:unknown):PracticeScenarioPreference|null;
