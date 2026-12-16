import { captureArtifact } from '@solidjs/diagnostics';
import { fireEvent, render, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_SIZE, generatePaperCss, restorePaperConfig } from '../lib/paperSize';
import ChordGuidePreview from './ChordGuidePreview';
import PaperSizeSelector from './PaperSizeSelector';

function setup() {
  const [config, setConfig] = createSignal(DEFAULT_PAPER_SIZE, { name: 'paper_config' });
  const ui = render(() => <PaperSizeSelector value={config()} onChange={setConfig} />);
  ui.getByTitle('Sheet Formatting & Paper Settings').click();
  flush();
  const click = (text: string) => {
    const button = ui.queryByRole('button', { name: text }) ?? ui.getByText(text);
    button.click();
    flush();
  };
  const input = (label: string, value: string) => {
    fireEvent.input(ui.getByLabelText(label), { target: { value } });
    flush();
  };
  return { ...ui, config, click, input };
}

it('keeps the selected preset across Letter, A4 and Legal', async () => {
  const ui = setup();
  ui.click('Wide');
  const { artifact } = await captureArtifact(() => ui.click('A4'), { scenario: 'switch to A4' });
  expect(artifact.diagnostics).toEqual([]);
  expect(ui.config()).toMatchObject({ width: 21, height: 29.7, margin: 'wide', displayUnit: 'cm' });
  expect(ui.getByText('Wide').closest('button')).toHaveAttribute('aria-pressed', 'true');
  expect(ui.queryByLabelText('Custom margin')).toBeNull();
  expect(generatePaperCss(ui.config())).toContain('margin: 1.905cm');
  ui.click('Legal');
  expect(ui.config()).toMatchObject({ width: 21.59, height: 35.56, margin: 'wide', displayUnit: 'in' });
  expect(ui.queryByLabelText('Margin unit')).toBeNull();
  ui.unmount();
});

it('shows independent unit controls only for custom margins', async () => {
  const ui = setup();
  expect(ui.queryByLabelText('Custom margin')).toBeNull();
  expect(ui.queryByLabelText('Margin unit')).toBeNull();
  ui.click('A4');
  ui.click('Custom margins');
  expect(ui.getByLabelText('Custom margin')).toHaveValue(1.27);
  const units = within(ui.getByRole('group', { name: 'Margin unit' }));
  expect(units.getByRole('button', { name: 'Centimeters (cm)' })).toHaveAttribute('aria-pressed', 'true');
  const { artifact } = await captureArtifact(() => {
    units.getByRole('button', { name: 'Inches (in)' }).click();
    flush();
  }, { scenario: 'change custom margin unit' });
  expect(artifact.diagnostics).toEqual([]);
  expect(ui.getByLabelText('Custom margin')).toHaveValue(0.5);
  expect(ui.config()).toMatchObject({ displayUnit: 'cm', margin: 1.27, customMarginUnit: 'in' });
  ui.input('Custom margin', '0.8');
  expect(ui.config().margin).toBe(2.032);
  expect(restorePaperConfig(JSON.parse(JSON.stringify(ui.config())))).toEqual(ui.config());
  ui.click('Normal');
  expect(ui.queryByLabelText('Custom margin')).toBeNull();
  expect(ui.queryByLabelText('Margin unit')).toBeNull();
  ui.unmount();
});

it('changes only the display unit and preserves custom values without rounding', () => {
  const ui = setup();
  ui.click('Custom');
  ui.input('Paper width', '8.25');
  ui.input('Paper height', '12');
  ui.click('Custom margins');
  ui.input('Custom margin', '0.25');
  const original = ui.config();
  expect(original.width).toBeCloseTo(20.955, 10);
  expect(original).toMatchObject({ height: 30.48, margin: 0.635 });
  expect(ui.getByText('Narrow').closest('button')).toHaveAttribute('aria-pressed', 'false');
  const paperUnits = within(ui.getByRole('group', { name: 'Paper unit' }));
  paperUnits.getByText('Centimeters (cm)').click();
  flush();
  expect(ui.config()).toEqual({ ...original, displayUnit: 'cm' });
  expect(ui.getByLabelText('Custom margin')).toHaveValue(0.25);
  paperUnits.getByText('Inches (in)').click();
  flush();
  expect(ui.config()).toEqual(original);
  ui.click('A4');
  expect(ui.config().margin).toBe(0.635);
  ui.click('Reset');
  expect(ui.config()).toEqual(DEFAULT_PAPER_SIZE);
  ui.unmount();
});

it('uses identical centimeter measurements in the preview and print styles', (context) => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  context.onTestFinished(() => { vi.unstubAllGlobals(); });
  const [config, setConfig] = createSignal(DEFAULT_PAPER_SIZE, { name: 'preview_config' });
  const ui = render(() => (
    <ChordGuidePreview template="Test" paperConfig={config()} onPaperConfigChange={setConfig} />
  ));
  const styles = () => ui.container.querySelector('style')?.textContent;
  expect(styles()).toContain('size: 21.59cm 27.94cm;');
  setConfig({ ...DEFAULT_PAPER_SIZE, margin: 'narrow', orientation: 'landscape' });
  flush();
  expect(styles()).toContain('size: 27.94cm 21.59cm;');
  expect(styles()).toContain('padding: 0.635cm;');
  expect(styles()).toContain('margin: 0.635cm;');
  ui.unmount();
});
