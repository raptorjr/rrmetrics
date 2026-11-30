export type ThemeColors=Record<'bgPage'|'bgSurface'|'bgInput'|'border'|'textPrimary'|'textSecondary'|'textTertiary'|'textMuted'|'accent'|'positive'|'negative'|'info'|'warning',string>;
export interface AppTheme {id:string;name:string;mode:'dark'|'light';colors:ThemeColors}
export interface AppearanceSettings {version:1;activeId:string;customThemes:AppTheme[]}
export const PRESETS:AppTheme[];
export function validateAppearance(value:unknown):AppearanceSettings|null;
export function legacyAppearance(mode:unknown,overrides?:unknown):AppearanceSettings;
export function activeTheme(settings:AppearanceSettings):AppTheme;
