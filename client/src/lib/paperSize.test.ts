import { describe, expect, it } from 'vitest';
import {
  clampColumns,
  toCm,
  displayLength,
  restorePaperConfig,
  resolveMargin,
  DEFAULT_PAPER_SIZE,
  FONT_SIZE_PRESETS,
  formatCssDimension,
  generatePaperCss,
  getEffectiveDimensions,
  getMaxColumns,
  getPresetDimensions,
  LANDSCAPE_MAX_COLUMNS,
  MIN_COLUMNS,
  PORTRAIT_MAX_COLUMNS,
  type PaperSizeConfig,
} from './paperSize';

describe('paperSize utilities', () => {
  it('rounds only for display', () => {
    expect(toCm(0.25, 'in')).toBe(0.635);
    expect(displayLength(0.635, 'cm')).toBe(0.64);
    expect(displayLength(0.635, 'in')).toBe(0.25);
    expect(formatCssDimension(resolveMargin('narrow'))).toBe('0.635cm');
  });

  it('migrates legacy dimensions and custom margins once', () => {
    const saved = restorePaperConfig({
      preset: 'custom', unit: 'in', width: 8.5, height: 11, margin: 0.8,
    });
    expect(saved).toMatchObject({ displayUnit: 'in', width: 21.59, height: 27.94, margin: 2.032 });
    expect(saved).not.toHaveProperty('unit');
    expect(restorePaperConfig(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('recognizes legacy presets only in their saved unit', () => {
    expect(restorePaperConfig({ unit: 'in', margin: 0.5 }).margin).toBe('normal');
    expect(restorePaperConfig({ unit: 'cm', margin: 0.64 }).margin).toBe('narrow');
    expect(restorePaperConfig({ unit: 'cm', margin: 1.91 }).margin).toBe('wide');
    expect(restorePaperConfig({ unit: 'cm', margin: 0.5 }).margin).toBe(0.5);
    expect(restorePaperConfig({ displayUnit: 'in', margin: 1.27 }).margin).toBe(1.27);
    expect(restorePaperConfig({ displayUnit: 'cm', margin: 'wide' }).margin).toBe('wide');
  });

  it('calculates effective dimensions based on orientation', () => {
    // Portrait: height >= width
    const portraitDim = getEffectiveDimensions({
      width: 8.5,
      height: 11,
      orientation: 'portrait',
    });
    expect(portraitDim.width).toBe(8.5);
    expect(portraitDim.height).toBe(11);

    // Landscape: width > height
    const landscapeDim = getEffectiveDimensions({
      width: 8.5,
      height: 11,
      orientation: 'landscape',
    });
    expect(landscapeDim.width).toBe(11);
    expect(landscapeDim.height).toBe(8.5);
    expect(landscapeDim.width).toBeGreaterThan(landscapeDim.height);

    // Custom dimensions: landscape always guarantees width > height
    const customLandscape = getEffectiveDimensions({
      width: 6,
      height: 9,
      orientation: 'landscape',
    });
    expect(customLandscape.width).toBe(9);
    expect(customLandscape.height).toBe(6);
    expect(customLandscape.width).toBeGreaterThan(customLandscape.height);

    const customPortrait = getEffectiveDimensions({
      width: 9,
      height: 6,
      orientation: 'portrait',
    });
    expect(customPortrait.width).toBe(6);
    expect(customPortrait.height).toBe(9);
  });

  it('gets preset dimensions adjusted for orientation', () => {
    const letterPortrait = getPresetDimensions('letter', 'portrait');
    expect(letterPortrait).toEqual({ width: 21.59, height: 27.94, displayUnit: 'in' });

    const letterLandscape = getPresetDimensions('letter', 'landscape');
    expect(letterLandscape).toEqual({ width: 27.94, height: 21.59, displayUnit: 'in' });
    expect(letterLandscape.width).toBeGreaterThan(letterLandscape.height);

    const a4Landscape = getPresetDimensions('a4', 'landscape');
    expect(a4Landscape).toEqual({ width: 29.7, height: 21, displayUnit: 'cm' });
    expect(a4Landscape.width).toBeGreaterThan(a4Landscape.height);
  });

  it('has valid default config and presets', () => {
    expect(DEFAULT_PAPER_SIZE.orientation).toBe('portrait');
    expect(DEFAULT_PAPER_SIZE.fontSize).toBe(10);
    expect(DEFAULT_PAPER_SIZE.margin).toBe('normal');
    expect(DEFAULT_PAPER_SIZE.columns).toBe(2);
    expect(FONT_SIZE_PRESETS).toContain(10);
  });

  it('correctly reports min and max columns for portrait and landscape', () => {
    expect(MIN_COLUMNS).toBe(1);
    expect(PORTRAIT_MAX_COLUMNS).toBe(2);
    expect(LANDSCAPE_MAX_COLUMNS).toBe(4);
    expect(getMaxColumns('portrait')).toBe(2);
    expect(getMaxColumns('landscape')).toBe(4);
  });

  it('clamps column count correctly for portrait (min 1, max 2)', () => {
    expect(clampColumns(1, 'portrait')).toBe(1);
    expect(clampColumns(2, 'portrait')).toBe(2);
    expect(clampColumns(3, 'portrait')).toBe(2);
    expect(clampColumns(4, 'portrait')).toBe(2);
    expect(clampColumns(0, 'portrait')).toBe(1);
    expect(clampColumns(-1, 'portrait')).toBe(1);
    expect(clampColumns(undefined, 'portrait')).toBe(2);
  });

  it('clamps column count correctly for landscape (min 1, max 4)', () => {
    expect(clampColumns(1, 'landscape')).toBe(1);
    expect(clampColumns(2, 'landscape')).toBe(2);
    expect(clampColumns(3, 'landscape')).toBe(3);
    expect(clampColumns(4, 'landscape')).toBe(4);
    expect(clampColumns(5, 'landscape')).toBe(4);
    expect(clampColumns(0, 'landscape')).toBe(1);
    expect(clampColumns(-2, 'landscape')).toBe(1);
    expect(clampColumns(undefined, 'landscape')).toBe(2);
  });

  it('generates paper CSS with font size, margins, orientation, and columns', () => {
    const config: PaperSizeConfig = {
      preset: 'letter',
      orientation: 'landscape',
      width: 21.59,
      height: 27.94,
      displayUnit: 'in',
      fontSize: 12,
      margin: 'wide',
      columns: 3,
    };

    const css = generatePaperCss(config);
    expect(css).toContain('size: 27.94cm 21.59cm;');
    expect(css).toContain('margin: 1.905cm;');
    expect(css).toContain('padding: 1.905cm;');
    expect(css).toContain('font-size: 12pt;');
    expect(css).toContain('column-count: 3;');
    expect(css).toContain('column-count: 3 !important;');
  });

  it('generates paper CSS for cm units, custom margins, and clamped columns', () => {
    const config: PaperSizeConfig = {
      preset: 'a4',
      orientation: 'portrait',
      width: 21,
      height: 29.7,
      displayUnit: 'cm',
      fontSize: 14,
      margin: 1.5,
      columns: 4, // Exceeds portrait max (2), should be clamped to 2
    };

    const css = generatePaperCss(config);
    expect(css).toContain('size: 21cm 29.7cm;');
    expect(css).toContain('margin: 1.5cm;');
    expect(css).toContain('padding: 1.5cm;');
    expect(css).toContain('font-size: 14pt;');
    expect(css).toContain('column-count: 2;');
  });

  it('generates paper CSS with 1 column when set to 1', () => {
    const config: PaperSizeConfig = {
      preset: 'letter',
      orientation: 'portrait',
      width: 21.59,
      height: 27.94,
      displayUnit: 'in',
      fontSize: 10,
      margin: 'normal',
      columns: 1,
    };

    const css = generatePaperCss(config);
    expect(css).toContain('column-count: 1;');
    expect(css).toContain('column-count: 1 !important;');
  });
});
