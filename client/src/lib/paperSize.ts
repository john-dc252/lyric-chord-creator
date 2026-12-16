/**
 * Paper size definitions and utilities for Lyric-Chord Creator
 */

export type PaperPreset = 'letter' | 'legal' | 'a4' | 'custom';
export type PaperUnit = 'in' | 'cm';
export type PaperOrientation = 'portrait' | 'landscape';

export type MarginPreset = 'narrow' | 'normal' | 'wide';
export type PageMargin = MarginPreset | number; // Custom margins are in cm.

/** All physical measurements are in cm. Unit preferences only affect the controls. */
export interface PaperSizeConfig {
  preset: PaperPreset;
  orientation: PaperOrientation;
  width: number;
  height: number;
  displayUnit: PaperUnit;
  fontSize: number; // in pt (points, e.g. 10)
  margin: PageMargin;
  customMarginUnit?: PaperUnit;
  columns?: number; // 1 to 2 for portrait, 1 to 4 for landscape
}

export const MIN_COLUMNS = 1;
export const PORTRAIT_MAX_COLUMNS = 2;
export const LANDSCAPE_MAX_COLUMNS = 4;

export function getMaxColumns(orientation: PaperOrientation): number {
  return orientation === 'landscape' ? LANDSCAPE_MAX_COLUMNS : PORTRAIT_MAX_COLUMNS;
}

export function clampColumns(columns: number | undefined, orientation: PaperOrientation = 'portrait'): number {
  const max = getMaxColumns(orientation);
  if (columns === undefined || isNaN(columns)) {
    return 2;
  }
  return Math.min(Math.max(MIN_COLUMNS, Math.round(columns)), max);
}

export const PAPER_PRESETS = {
  letter: { label: 'Letter', width: 21.59, height: 27.94, displayUnit: 'in' },
  legal: { label: 'Legal', width: 21.59, height: 35.56, displayUnit: 'in' },
  a4: { label: 'A4', width: 21, height: 29.7, displayUnit: 'cm' },
} as const;

export const FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16] as const;

export const MARGIN_PRESETS = {
  narrow: { label: 'Narrow', cm: 0.635 },
  normal: { label: 'Normal', cm: 1.27 },
  wide: { label: 'Wide', cm: 1.905 },
} as const;

export const MARGIN_KEYS = Object.keys(MARGIN_PRESETS) as MarginPreset[];
export const COLUMN_GAP_CSS = '0.508cm';

export function resolveMargin(margin: PageMargin): number {
  return typeof margin === 'number' ? margin : MARGIN_PRESETS[margin].cm;
}

export const DEFAULT_PAPER_SIZE: PaperSizeConfig = {
  preset: 'letter',
  orientation: 'portrait',
  ...getPresetDimensions('letter'),
  fontSize: 10,
  margin: 'normal',
  columns: 2,
};

/**
 * Returns effective paper width and height based on the selected orientation.
 * Landscape ensures width > height, Portrait ensures height >= width.
 */
export function getEffectiveDimensions(config: {
  width: number;
  height: number;
  orientation: PaperOrientation;
}): { width: number; height: number } {
  const minDim = Math.min(config.width, config.height);
  const maxDim = Math.max(config.width, config.height);

  if (config.orientation === 'landscape') {
    return { width: maxDim, height: minDim };
  }
  return { width: minDim, height: maxDim };
}

/**
 * Gets preset dimensions adjusted for orientation.
 */
export function getPresetDimensions(
  preset: Exclude<PaperPreset, 'custom'>,
  orientation: PaperOrientation = 'portrait',
): { width: number; height: number; displayUnit: PaperUnit } {
  const info = PAPER_PRESETS[preset];
  const { width, height } = getEffectiveDimensions({
    width: info.width,
    height: info.height,
    orientation,
  });
  return { width, height, displayUnit: info.displayUnit };
}

const CM_PER_INCH = 2.54;

export function toCm(value: number, unit: PaperUnit): number {
  return unit === 'in' ? value * CM_PER_INCH : value;
}

// Round only for presentation. Never write the displayed number back on a unit switch.
export function displayLength(cm: number, unit: PaperUnit): number {
  return Number((unit === 'in' ? cm / CM_PER_INCH : cm).toFixed(2));
}

export function formatCssDimension(cm: number): string {
  return `${cm}cm`;
}

/** Legacy configs used unit for storage. displayUnit marks the new cm-only format. */
export function restorePaperConfig(saved: Partial<PaperSizeConfig> & { unit?: PaperUnit }): PaperSizeConfig {
  const preset = saved.preset ?? DEFAULT_PAPER_SIZE.preset;
  const orientation = saved.orientation ?? DEFAULT_PAPER_SIZE.orientation;
  const defaults = getPresetDimensions(preset === 'custom' ? 'letter' : preset, orientation);
  const displayUnit = saved.displayUnit ?? saved.unit ?? defaults.displayUnit;
  const legacy = saved.displayUnit === undefined;
  const storageUnit = legacy ? displayUnit : 'cm';
  let margin: PageMargin = 'normal';
  if (typeof saved.margin === 'number' && Number.isFinite(saved.margin) && saved.margin >= 0) {
    const match = legacy && MARGIN_KEYS.find(
      key => displayLength(MARGIN_PRESETS[key].cm, displayUnit) === saved.margin,
    );
    margin = match || toCm(saved.margin, storageUnit);
  } else if (typeof saved.margin === 'string' && MARGIN_KEYS.includes(saved.margin)) {
    margin = saved.margin;
  }

  return {
    preset,
    orientation,
    displayUnit,
    width: saved.width == null ? defaults.width : toCm(saved.width, storageUnit),
    height: saved.height == null ? defaults.height : toCm(saved.height, storageUnit),
    margin,
    customMarginUnit: saved.customMarginUnit ?? (typeof margin === 'number' ? displayUnit : undefined),
    fontSize: saved.fontSize ?? DEFAULT_PAPER_SIZE.fontSize,
    columns: clampColumns(saved.columns, orientation),
  };
}

/**
 * Generates CSS rules for a given paper size configuration
 */
export function generatePaperCss(config: PaperSizeConfig): string {
  const { width, height } = getEffectiveDimensions(config);
  const widthCss = formatCssDimension(width);
  const heightCss = formatCssDimension(height);
  const marginCss = formatCssDimension(resolveMargin(config.margin));
  const fontSizeCss = `${config.fontSize ?? 10}pt`;
  const columns = clampColumns(config.columns, config.orientation);

  return `
@media only print {
    @page {
        margin: ${marginCss};
        size: ${widthCss} ${heightCss};
    }
    body {
        background: #fff !important;
        font-size: ${fontSizeCss} !important;
    }
    .page {
        padding: 0 !important;
        margin: 0 !important;
        width: 100% !important;
        min-height: 0 !important;
        box-shadow: none !important;
        break-after: page;
        font-size: ${fontSizeCss} !important;
        column-count: ${columns} !important;
    }
}

@media only screen {
    .page {
        white-space: pre-wrap;
        padding: ${marginCss};
        width: ${widthCss};
        height: ${heightCss};
        margin: 1.27cm auto;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4), 0 8px 10px -6px rgba(0, 0, 0, 0.3);
        font-size: ${fontSizeCss};
        column-count: ${columns};
    }
}
`;
}
