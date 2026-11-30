export type ThemeColors=Record<'bgPage'|'bgSurface'|'bgInput'|'border'|'textPrimary'|'textSecondary'|'textTertiary'|'textMuted'|'accent'|'accentSecondary'|'positive'|'negative'|'info'|'warning',string>;
export type AppearanceMode='dark'|'light';
export interface AppTheme {id:string;name:string;palettes:Record<AppearanceMode,ThemeColors>}
export interface ResolvedTheme extends AppTheme {mode:AppearanceMode;colors:ThemeColors}
export interface AppearanceSettings {version:2;activeId:string;mode:AppearanceMode;customThemes:AppTheme[]}
export const PRESETS:AppTheme[];
export function validateAppearance(value:unknown):AppearanceSettings|null;
export function migrateAppearance(value:unknown):AppearanceSettings|null;
export function legacyAppearance(mode:unknown,overrides?:unknown):AppearanceSettings;
export function activeTheme(settings:AppearanceSettings):ResolvedTheme;
