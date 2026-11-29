export interface HistoricalDataset {
  instrument: string;
  source_symbol?: string | null;
  timeframe: string;
  start_time: string;
  end_time: string;
  data_kind?: string;
}
export interface CoverageRange { start: number; end: number }
export interface BaseCoverage { instrument: string; sourceSymbol: string; timeframe: string; seconds: number; ranges: CoverageRange[] }
export function intervalSeconds(value: unknown): number;
export function isRegularClosure(instrument: string, start: number, end: number): boolean;
export function baseCoverage(datasets: HistoricalDataset[]): BaseCoverage[];
export function coversRange(range: CoverageRange | undefined, start: number, end: number): boolean;
