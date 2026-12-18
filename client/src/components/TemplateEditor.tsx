import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show, untrack } from 'solid-js';
import { Compartment, EditorState, Extension } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  scrollPastEnd,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from '@codemirror/commands';
import { bracketMatching } from '@codemirror/language';
import { getCM, vim, Vim } from '@replit/codemirror-vim';

import { theme } from '../lib/theme';
import {
  createEditorTheme,
  createLineNumbersGutter,
  getLyricChordLanguage,
  lyricChordDarkHighlight,
  lyricChordLightHighlight,
} from '../lib/editor-extensions';
import {
  activeFile,
  activePrivateTemplate,
  editorIsDirty,
  exportTemplateAsFile,
  getTemplateLibraryId,
  LOCAL_LIBRARY_ID,
  saveTemplate,
} from '../lib/templates-store';
import { changePublicationDetails, publicDocument, savePublication, savingPublication } from '../lib/public-editor';
import { ApiError } from '../lib/api-client';
import { currentUser, isOnline } from '../lib/auth-store';
import PublicationEditor from './PublicationEditor';
import { publicEnabled, publicLink } from '../lib/public-library-store';
import AuthModal from './AuthModal';
import { pushCloudTemplate } from '../lib/cloud-libraries-store';
import SaveTemplateModal from './SaveTemplateModal';
import {
  detectPotentialMonospaceFormat,
  detectTemplateStyle,
  extractSongTitle,
  monospaceToTemplate,
  type TemplateStyle,
  templateToMonospace,
} from '../lib/template-processor';

export { detectTemplateStyle, type TemplateStyle };

interface TemplateEditorProps {
  value: string;
  onInput: (val: string) => void;
  templateStyle?: TemplateStyle;
  onTemplateStyleChange?: (style: TemplateStyle) => void;
  onCursorLineChange?: (line: number) => void;
  onFileDrop?: (content: string, filename: string) => void;
  onResetToDefault?: () => void;
  onNewTemplate?: () => void;
  onToast?: (message: string) => void;
}

type VimEditorMode = 'NORMAL' | 'INSERT' | 'VISUAL' | 'VISUAL LINE' | 'VISUAL BLOCK' | 'REPLACE';
type VimModeInfo = readonly [modeName: VimEditorMode, attrMode: string];

interface VimExHandlers {
  save: () => void;
  enableRelativeLineNumbers: () => void;
  disableRelativeLineNumbers: () => void;
  convertMonoToTemplate: () => void;
}

const vimExHandlersByView = new WeakMap<EditorView, VimExHandlers>();

function withVimExHandlers(cm: { cm6?: EditorView }, fn: (handlers: VimExHandlers) => void) {
  const editorView = cm.cm6;
  if (!editorView) return;
  const handlers = vimExHandlersByView.get(editorView);
  if (handlers) {
    untrack(() => fn(handlers));
  }
}

const exSave = (cm: { cm6?: EditorView }) => withVimExHandlers(cm, (h) => h.save());
const exEnableRelNum = (cm: { cm6?: EditorView }) =>
  withVimExHandlers(cm, (h) => h.enableRelativeLineNumbers());
const exDisableRelNum = (cm: { cm6?: EditorView }) =>
  withVimExHandlers(cm, (h) => h.disableRelativeLineNumbers());
const exToTemplate = (cm: { cm6?: EditorView }) =>
  withVimExHandlers(cm, (h) => h.convertMonoToTemplate());

Vim.defineEx('write', 'w', exSave);
Vim.defineEx('update', 'up', exSave);
Vim.defineEx('rnu', 'rnu', exEnableRelNum);
Vim.defineEx('relativenumber', 'relativenumber', exEnableRelNum);
Vim.defineEx('nornu', 'nornu', exDisableRelNum);
Vim.defineEx('norelativenumber', 'norelativenumber', exDisableRelNum);
Vim.defineEx('totemplate', 'totemplate', exToTemplate);

const VIM_MODE_NORMAL: VimModeInfo = ['NORMAL', 'normal'];
const VIM_MODE_INSERT: VimModeInfo = ['INSERT', 'insert'];
const VIM_MODE_REPLACE: VimModeInfo = ['REPLACE', 'replace'];
const VIM_MODE_VISUAL: VimModeInfo = ['VISUAL', 'visual'];
const VIM_MODE_VISUAL_LINE: VimModeInfo = ['VISUAL LINE', 'visual-line'];
const VIM_MODE_VISUAL_BLOCK: VimModeInfo = ['VISUAL BLOCK', 'visual-block'];

const WORD_WRAP_KEY = 'scgt_word_wrap';
const VIM_MODE_KEY = 'scgt_vim_mode';
const RELATIVE_LINE_NUMBERS_KEY = 'scgt_relative_line_numbers';

function getInitialWordWrap(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(WORD_WRAP_KEY);
    return saved !== null ? saved === 'true' : true;
  } catch (e) {
    console.error('Failed to read word wrap preference:', e);
    return true;
  }
}

function getInitialVimMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem(VIM_MODE_KEY);
    return saved === 'true';
  } catch (e) {
    console.error('Failed to read vim mode preference:', e);
    return false;
  }
}

function getInitialRelativeLineNumbers(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem(RELATIVE_LINE_NUMBERS_KEY);
    return saved === 'true';
  } catch (e) {
    console.error('Failed to read relative line numbers preference:', e);
    return false;
  }
}

function resolveVimMode(mode: string, subMode?: string): VimModeInfo {
  switch (mode) {
    case 'insert':
      return VIM_MODE_INSERT;
    case 'replace':
      return VIM_MODE_REPLACE;
    case 'visual':
      return resolveVisualMode(subMode);
    case 'normal':
    default:
      return VIM_MODE_NORMAL;
  }

  function resolveVisualMode(subMode?: string): VimModeInfo {
    switch (subMode) {
      case 'linewise':
        return VIM_MODE_VISUAL_LINE;
      case 'blockwise':
        return VIM_MODE_VISUAL_BLOCK;
      default:
        return VIM_MODE_VISUAL;
    }
  }
}

function extractConvertibleSelection(state: EditorState) {
  const sel = state.selection.main;
  if (sel.empty) return null;

  const startLine = state.doc.lineAt(sel.from);
  const endLine = state.doc.lineAt(sel.to);
  if (endLine.number <= startLine.number) return null;

  return {
    from: startLine.from,
    to: endLine.to,
    text: state.doc.sliceString(startLine.from, endLine.to),
  };
}

export default function TemplateEditor(props: TemplateEditorProps) {
  let editorContainerRef: HTMLDivElement | undefined = undefined;
  let view: EditorView | undefined = undefined;
  let fileInputRef: HTMLInputElement | undefined = undefined;
  let lastReportedLine = 1;

  const [wordWrap, setWordWrapSignal] = createSignal(getInitialWordWrap(), { name: 'word_wrap' });
  const [vimMode, setVimModeSignal] = createSignal(getInitialVimMode(), { name: 'vim_mode' });
  const [relativeLineNumbers, setRelativeLineNumbersSignal] = createSignal(
    getInitialRelativeLineNumbers(),
    { name: 'relative_line_numbers' },
  );
  const [internalStyle, setInternalStyle] = createSignal<TemplateStyle>(
    untrack(() => detectTemplateStyle(props.value)),
    { name: 'template_style' },
  );

  const templateStyle = () => props.templateStyle ?? internalStyle();

  const [vimModeName, setVimModeName] = createSignal<VimEditorMode>('NORMAL', {
    name: 'vim_mode_name',
  });
  const [isDraggingOver, setIsDraggingOver] = createSignal(false, { name: 'drag_over' });
  const [cursorInfo, setCursorInfo] = createSignal({ line: 1, col: 1 }, { name: 'cursor_info' });
  const [canUndo, setCanUndo] = createSignal(false, { name: 'can_undo' });
  const [canRedo, setCanRedo] = createSignal(false, { name: 'can_redo' });

  // Menu and Save Modal states
  const [isFileMenuOpen, setIsFileMenuOpen] = createSignal(false, { name: 'file_menu_open' });
  const [isSaveModalOpen, setIsSaveModalOpen] = createSignal(false, { name: 'save_modal_open' });
  const [saveAsMode, setSaveAsMode] = createSignal(false, { name: 'save_as_mode' });

  // Mono to Template
  const [selectedFragment, setSelectedFragment] = createSignal<{
    from: number;
    to: number;
    text: string;
  } | null>(null, { name: 'selected_fragment' });

  const isPotentiallyMonosource = createMemo(
    () => detectPotentialMonospaceFormat(selectedFragment()?.text ?? props.value),
    { name: 'potentially_monosource' },
  );

  const isDirty = createMemo(() => editorIsDirty(props.value), { name: 'editor_is_dirty' });
  const [saveError, setSaveError] = createSignal('', { name: 'editor_public_error' });
  const [login, setLogin] = createSignal(false, { name: 'editor_public_login' });
  const editingPublic = () => publicDocument()?.mode === 'edit';
  const [publishing, setPublishing] = createSignal(false, { name: 'editor_publishing' });
  const publishDisabledReason = () => {
    if (!isOnline()) return 'Connect to the internet to publish.';
    if (!props.value.trim()) return 'Add content to the template before publishing.';
    return '';
  };

  function handlePublish() {
    if (editingPublic() || publishDisabledReason()) return;
    if (!currentUser()) {
      setLogin(true);
      return;
    }
    setPublishing(true);
  }

  // CodeMirror Extension Compartments for fine-grained dynamic updates
  const vimCompartment = new Compartment();
  const lineNumbersCompartment = new Compartment();
  const wordWrapCompartment = new Compartment();
  const themeCompartment = new Compartment();
  const highlightCompartment = new Compartment();
  const languageCompartment = new Compartment();

  const toggleWordWrap = () => {
    const next = !wordWrap();
    setWordWrapSignal(next);
    try {
      localStorage.setItem(WORD_WRAP_KEY, String(next));
    } catch (e) {
      console.error('Failed to save word wrap preference:', e);
    }
  };

  const applyDetectedStyle = (content: string) => {
    const detected = detectTemplateStyle(content);
    setInternalStyle(detected);
    props.onTemplateStyleChange?.(detected);
    return detected;
  };

  const handleTemplateStyleChange = (nextStyle: TemplateStyle) => {
    const current = templateStyle();
    if (nextStyle === current) return;

    setInternalStyle(nextStyle);
    props.onTemplateStyleChange?.(nextStyle);

    const currentDoc = view ? view.state.doc.toString() : props.value;
    const converted =
      nextStyle === 'monospace'
        ? templateToMonospace(currentDoc)
        : monospaceToTemplate(currentDoc);

    if (view) {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: converted,
        },
        effects: languageCompartment.reconfigure(getLyricChordLanguage(nextStyle)),
      });
    } else if (converted !== props.value) {
      props.onInput(converted);
    }
  };

  const convertMonoToTemplate = (): boolean => {
    if (!view || templateStyle() !== 'embedded' || !isPotentiallyMonosource()) return false;

    const fragment = selectedFragment();
    if (!fragment) {
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: monospaceToTemplate(view.state.doc.toString()),
        },
      });
      view.focus();
      return true;
    }

    const converted = monospaceToTemplate(fragment.text);
    view.dispatch({
      changes: {
        from: fragment.from,
        to: fragment.to,
        insert: converted,
      },
      selection: {
        anchor: fragment.from,
        head: fragment.from + converted.length,
      },
    });
    view.focus();
    return true;
  };

  const handleUndo = () => {
    if (view) {
      undo(view);
      view.focus();
    }
  };

  const handleRedo = () => {
    if (view) {
      redo(view);
      view.focus();
    }
  };

  const toggleVimMode = () => {
    const next = !vimMode();
    setVimModeSignal(next);
    try {
      localStorage.setItem(VIM_MODE_KEY, String(next));
    } catch (e) {
      console.error('Failed to save vim mode preference:', e);
    }
  };

  const updateRelativeLineNumbers = (enabled: boolean) => {
    setRelativeLineNumbersSignal(enabled);
    try {
      localStorage.setItem(RELATIVE_LINE_NUMBERS_KEY, String(enabled));
    } catch (e) {
      console.error('Failed to save relative line numbers preference:', e);
    }
  };

  const toggleRelativeLineNumbers = () =>
    updateRelativeLineNumbers(!relativeLineNumbers());

  // Quick Save handler
  async function savePublicChanges() {
    if (savingPublication()) return;
    setSaveError('');
    try {
      if (await savePublication(props.value)) props.onToast?.('Saved to the Public Library.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setLogin(true);
      setSaveError(error instanceof ApiError ? error.message : 'Unable to reach the Public Library. Try saving again.');
    }
  }

  const handleQuickSave = () => {
    setIsFileMenuOpen(false);
    if (editingPublic()) {
      void savePublicChanges();
      return;
    }
    const existing = activePrivateTemplate();
    if (!existing) {
      setSaveAsMode(false);
      setIsSaveModalOpen(true);
      return;
    }

    const res = saveTemplate(existing.name, props.value, existing.id);
    if (res.success && res.template) {
      if (getTemplateLibraryId(res.template) !== LOCAL_LIBRARY_ID) {
        void pushCloudTemplate(res.template);
      }
      props.onToast?.(`Saved "${existing.name}" successfully!`);
    } else {
      props.onToast?.(res.error || 'Failed to save.');
    }
  };

  const handleSaveAs = () => {
    setIsFileMenuOpen(false);
    setSaveAsMode(true);
    setIsSaveModalOpen(true);
  };

  const handleExport = () => {
    setIsFileMenuOpen(false);
    const existing = activeFile();
    const filename = existing?.name || publicDocument()?.source.name || 'song-chord-guide';
    exportTemplateAsFile(filename, props.value);
    props.onToast?.(`Exported "${filename}.lcct.txt"!`);
  };

  const handleImportClick = () => {
    setIsFileMenuOpen(false);
    fileInputRef?.click();
  };

  const loadTemplateFile = (file: File, showToast = false) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (!content) return;

      const detected = applyDetectedStyle(content);
      props.onInput(content);
      if (view) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: content },
          effects: languageCompartment.reconfigure(getLyricChordLanguage(detected)),
        });
      }
      props.onFileDrop?.(content, file.name);
      if (showToast) {
        props.onToast?.(`Imported "${file.name}" successfully!`);
      }
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: Event) => {
    const target = e.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;

    loadTemplateFile(file, true);
    target.value = '';
  };

  const lineCount = createMemo(() => props.value.split('\n').length, { name: 'line_count' });

  const stats = createMemo(() => {
    const text = props.value;
    const processedText =
      templateStyle() === 'monospace' && detectPotentialMonospaceFormat(text)
        ? monospaceToTemplate(text)
        : text;
    const chords = (processedText.match(/\{[^}]+}/g) || []).length;
    const sections = (text.match(/^\[.*?]/gm) || []).length;
    const columnBreaks = (text.match(/@column_break\b/g) || []).length;
    const pageBreaks = (text.match(/@page_break\b/g) || []).length;
    return { chords, sections, columnBreaks, pageBreaks, chars: text.length };
  }, { name: 'editor_stats' });

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer?.files[0];
    if (!file) return;

    loadTemplateFile(file);
  };

  const applyVimMode = (mode: string, subMode?: string) => {
    const [modeName, attrMode] = resolveVimMode(mode, subMode);
    setVimModeName(modeName);
    view?.dom.setAttribute('data-vim-mode', attrMode);
  };

  const handleVimModeChange = (data: { mode: string; subMode?: string }) =>
    applyVimMode(data.mode, data.subMode);

  const syncCodeMirrorVimModeListener = (enabled: boolean) => {
    if (!view) return;
    const cm = getCM(view);

    if (!enabled) {
      cm?.off('vim-mode-change', handleVimModeChange);
      view.dom.removeAttribute('data-vim-mode');
      return;
    }

    applyVimMode('normal');
    if (!cm) return;

    cm.off('vim-mode-change', handleVimModeChange);
    cm.on('vim-mode-change', handleVimModeChange);
  };

  onSettled(() => {
    if (!editorContainerRef) return;

    const isDark = theme() === 'dark';

    const getVimExtension = (enabled: boolean): Extension => (enabled ? [vim()] : []);

    const getWordWrapExtension = (enabled: boolean): Extension =>
      enabled ? [EditorView.lineWrapping] : [];

    const startState = EditorState.create({
      doc: props.value,
      extensions: [
        scrollPastEnd(),
        vimCompartment.of(getVimExtension(vimMode())),
        lineNumbersCompartment.of(createLineNumbersGutter(relativeLineNumbers())),
        wordWrapCompartment.of(getWordWrapExtension(wordWrap())),
        themeCompartment.of(createEditorTheme(isDark)),
        highlightCompartment.of(isDark ? lyricChordDarkHighlight : lyricChordLightHighlight),
        languageCompartment.of(getLyricChordLanguage(templateStyle())),
        bracketMatching(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              handleQuickSave();
              return true;
            },
          },
          {
            key: 'Meta-Shift-t',
            run: () => convertMonoToTemplate(),
          },
          {
            key: 'Meta-Shift-T',
            run: () => convertMonoToTemplate(),
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          setCanUndo(undoDepth(update.state) > 0);
          setCanRedo(redoDepth(update.state) > 0);
          if (update.docChanged) {
            const currentDoc = update.state.doc.toString();
            untrack(() => props.onInput(currentDoc));
          }
          if (!update.selectionSet && !update.docChanged) return;

          setSelectedFragment(extractConvertibleSelection(update.state));

          const pos = update.state.selection.main.head;
          const line = update.state.doc.lineAt(pos);
          setCursorInfo({
            line: line.number,
            col: pos - line.from + 1,
          });
          if (line.number !== lastReportedLine) {
            lastReportedLine = line.number;
            untrack(() => props.onCursorLineChange?.(line.number));
          }
        }),
      ],
    });

    view = new EditorView({
      state: startState,
      parent: editorContainerRef,
    });

    vimExHandlersByView.set(view, {
      save: handleQuickSave,
      enableRelativeLineNumbers: () => updateRelativeLineNumbers(true),
      disableRelativeLineNumbers: () => updateRelativeLineNumbers(false),
      convertMonoToTemplate,
    });

    const initialPos = view.state.selection.main.head;
    const initialLine = view.state.doc.lineAt(initialPos);
    lastReportedLine = initialLine.number;
    props.onCursorLineChange?.(initialLine.number);
  });

  // Keep editor content and detected style in sync if a template is loaded externally
  createEffect(
    () => props.value,
    (val) => {
      if (!view || view.state.doc.toString() === val) return;

      const detected = applyDetectedStyle(val);
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: val },
        effects: languageCompartment.reconfigure(getLyricChordLanguage(detected)),
      });
      const pos = view.state.selection.main.head;
      const line = view.state.doc.lineAt(pos);
      setCursorInfo({
        line: line.number,
        col: pos - line.from + 1,
      });
      if (line.number !== lastReportedLine) {
        lastReportedLine = line.number;
        props.onCursorLineChange?.(line.number);
      }
    },
  );

  // Reconfigure Vim mode dynamically
  createEffect(
    () => vimMode(),
    (enabled) => {
      if (!view) return;

      view.dispatch({
        effects: vimCompartment.reconfigure(enabled ? [vim()] : []),
      });
      syncCodeMirrorVimModeListener(enabled);
    },
  );

  // Reconfigure Relative Line Numbers dynamically
  createEffect(
    () => relativeLineNumbers(),
    (isRel) => view?.dispatch({
      effects: lineNumbersCompartment.reconfigure(createLineNumbersGutter(isRel)),
    }),
  );

  // Reconfigure Word Wrap dynamically
  createEffect(
    () => wordWrap(),
    (wrap) => view?.dispatch({
      effects: wordWrapCompartment.reconfigure(wrap ? [EditorView.lineWrapping] : []),
    }),
  );

  // Reconfigure syntax highlighting language when template style changes
  createEffect(
    () => templateStyle(),
    (style) => view?.dispatch({
      effects: languageCompartment.reconfigure(getLyricChordLanguage(style)),
    }),
  );

  // Reconfigure Light/Dark Theme dynamically
  createEffect(
    () => theme(),
    (currTheme) => {
      const isDark = currTheme === 'dark';
      view?.dispatch({
        effects: [
          themeCompartment.reconfigure(createEditorTheme(isDark)),
          highlightCompartment.reconfigure(
            isDark ? lyricChordDarkHighlight : lyricChordLightHighlight,
          ),
        ],
      });
    },
  );

  onCleanup(() => {
    if (view) {
      syncCodeMirrorVimModeListener(false);
      vimExHandlersByView.delete(view);
      view.destroy();
    }
  });

  return (
    <div
      class={[
        'relative flex flex-col h-full w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-sm transition-colors',
        {'ring-2 ring-sky-500 bg-sky-50/20': isDraggingOver()},
      ]}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden File Input for Import */}
      <input
        ref={(el) => (fileInputRef = el)}
        type="file"
        accept=".txt,.scgt,.lcct.txt"
        onChange={handleFileChange}
        class="hidden"
      />

      <Show when={editingPublic() && saveError()}>
        <div role="alert" class="flex flex-wrap items-center gap-2 p-2 bg-amber-100 text-amber-950 text-xs">
          {saveError()}
          <button class="underline" onClick={handleSaveAs}>Save As</button>
          <a class="underline" href={publicLink(publicDocument()!.source.id)}>View latest publication</a>
        </div>
      </Show>
      <Show when={login()}><AuthModal onClose={() => setLogin(false)} /></Show>

      <Show when={editingPublic()}>
        <details class="px-3 py-2 text-xs text-violet-800 bg-violet-50 dark:bg-violet-950 dark:text-violet-200">
          <summary class="cursor-pointer font-medium">Publication details · Save updates the public sheet</summary>
          <fieldset
            disabled={savingPublication()}
            class="mt-2 flex flex-col gap-2"
            onKeyDown={(event) => {
              if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                handleQuickSave();
              }
            }}
          >
            <label>Template name
              <input class="w-full rounded border border-violet-300 bg-transparent px-2 py-1"
                value={publicDocument()?.changes?.name ?? publicDocument()?.source.name}
                onInput={(e) => changePublicationDetails({name: e.currentTarget.value})} />
            </label>
            <label>Description
              <textarea class="w-full rounded border border-violet-300 bg-transparent px-2 py-1"
                value={publicDocument()?.changes?.description ?? publicDocument()?.description}
                onInput={(e) => changePublicationDetails({description: e.currentTarget.value})} />
            </label>
          </fieldset>
        </details>
      </Show>

      {/* Editor Toolbar Header */}
      <div
        class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 select-none">
        <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* File Menu Dropdown */}
          <div class="relative">
            <button
              type="button"
              onClick={() => setIsFileMenuOpen(!isFileMenuOpen())}
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs transition-colors"
            >
              <span class="i-lucide-folder w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true"/>
              <span>File</span>
              <span class="i-lucide-chevron-down w-3.5 h-3.5 text-slate-400" aria-hidden="true"/>
            </button>

            {/* Dropdown Menu Popup */}
            <Show when={isFileMenuOpen()}>
              <>
                <div
                  class="fixed inset-0 z-20"
                  onClick={() => setIsFileMenuOpen(false)}
                />
                <div
                  class="absolute left-0 top-full mt-1 w-56 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-30 menu-popover text-xs">
                  {/* New Empty Template */}
                  <Show when={props.onNewTemplate}>
                    <button
                      type="button"
                      onClick={() => {
                        setIsFileMenuOpen(false);
                        props.onNewTemplate?.();
                      }}
                      class="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium"
                    >
                      <span class="i-lucide-plus w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                            aria-hidden="true"/>
                      <div class="flex-1">
                        <div>New Template</div>
                        <div class="text-[10px] text-slate-400">Start with empty editor</div>
                      </div>
                    </button>
                    <div class="my-1 border-t border-slate-200 dark:border-slate-700"/>
                  </Show>

                  {/* Save to Library / Update */}
                  <button
                    type="button"
                    onClick={handleQuickSave}
                    class="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    <span class="i-lucide-save w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true"/>
                    <div class="flex-1">
                      <div>{activeFile() ? 'Save Changes' : 'Save to Library'}</div>
                      <div class="text-[10px] text-slate-400">
                        {activeFile() ? `Update "${activeFile()?.name}"` : 'Save as unique template'}
                      </div>
                    </div>
                  </button>

                  {/* Save As New */}
                  <button
                    type="button"
                    onClick={handleSaveAs}
                    class="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    <span class="i-lucide-copy-plus w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                          aria-hidden="true"/>
                    <div class="flex-1">
                      <div>Save As New Template...</div>
                      <div class="text-[10px] text-slate-400">Save with a new unique name</div>
                    </div>
                  </button>

                  <div class="my-1 border-t border-slate-200 dark:border-slate-700"/>

                  {/* Import from File */}
                  <button
                    type="button"
                    onClick={handleImportClick}
                    class="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    <span class="i-lucide-folder-open w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                          aria-hidden="true"/>
                    <div class="flex-1">
                      <div>Import from File (*.lcct.txt)</div>
                      <div class="text-[10px] text-slate-400">Load template file from device</div>
                    </div>
                  </button>

                  {/* Export as File */}
                  <button
                    type="button"
                    onClick={handleExport}
                    class="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    <span class="i-lucide-download w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                          aria-hidden="true"/>
                    <div class="flex-1">
                      <div>Export as File (*.lcct.txt)</div>
                      <div class="text-[10px] text-slate-400">Download current sheet template</div>
                    </div>
                  </button>

                  <Show when={props.onResetToDefault}>
                    <div class="my-1 border-t border-slate-200 dark:border-slate-700"/>
                    <button
                      type="button"
                      onClick={() => {
                        setIsFileMenuOpen(false);
                        props.onResetToDefault?.();
                      }}
                      class="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-700 text-rose-600 dark:text-rose-400 font-medium"
                    >
                      <span class="i-lucide-rotate-ccw w-4 h-4 text-rose-500 shrink-0" aria-hidden="true"/>
                      <div class="flex-1">
                        <div>Reset to Default Sample</div>
                        <div class="text-[10px] text-slate-400">Discard unsaved edits</div>
                      </div>
                    </button>
                  </Show>
                </div>
              </>
            </Show>
          </div>

          {/* Quick Save Button */}
          <button
            type="button"
            onClick={handleQuickSave}
            disabled={editingPublic() && savingPublication()}
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white shadow-xs transition-colors"
            title={
              activeFile()
                ? `Save changes to "${activeFile()?.name}" (Ctrl/Cmd+S)`
                : 'Save template to library (Ctrl/Cmd+S)'
            }
          >
            <span class="i-lucide-save w-3.5 h-3.5" aria-hidden="true"/>
            <span>{editingPublic() && savingPublication() ? 'Saving…' : 'Save'}</span>
          </button>

          <Show when={publicEnabled && !editingPublic()}>
            <button
              type="button"
              onClick={handlePublish}
              disabled={!!publishDisabledReason()}
              title={publishDisabledReason() || (currentUser() ? 'Publish to Public Library' : 'Sign in to publish')}
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border border-sky-500 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <span class="i-lucide-globe w-3.5 h-3.5" aria-hidden="true" />
              Publish
            </button>
          </Show>

          {/* Undo & Redo Buttons */}
          <div class="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={!canUndo()}
              onClick={handleUndo}
              class={[
                'inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold border transition-colors',
                canUndo()
                  ? 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs cursor-pointer'
                  : 'bg-slate-200/70 dark:bg-slate-800/60 border-slate-300/70 dark:border-slate-700/70 text-slate-400 dark:text-slate-500 cursor-not-allowed',
              ]}
              title="Undo (Ctrl/Cmd+Z)"
              aria-label="Undo"
            >
              <span class="i-lucide-undo-2 w-3.5 h-3.5" aria-hidden="true"/>
            </button>
            <button
              type="button"
              disabled={!canRedo()}
              onClick={handleRedo}
              class={[
                'inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold border transition-colors',
                canRedo()
                  ? 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs cursor-pointer'
                  : 'bg-slate-200/70 dark:bg-slate-800/60 border-slate-300/70 dark:border-slate-700/70 text-slate-400 dark:text-slate-500 cursor-not-allowed',
              ]}
              title="Redo (Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z)"
              aria-label="Redo"
            >
              <span class="i-lucide-redo-2 w-3.5 h-3.5" aria-hidden="true"/>
            </button>
          </div>

          {/* Active Template & Unsaved Changes Status Badge */}
          <div
            class={[
              'flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium border transition-all select-none max-w-[200px]',
              isDirty()
                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800/80 shadow-2xs'
                : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700',
            ]}
            title={
              isDirty()
                ? activeFile()
                  ? `Unsaved changes in "${activeFile()?.name}". Click Save or press Ctrl/Cmd+S to update.`
                  : 'Unsaved new draft. Click Save or press Ctrl/Cmd+S to store in your library.'
                : activeFile()
                  ? `All changes saved to "${activeFile()?.name}".`
                  : 'No unsaved changes.'
            }
          >
            <span class="inline-flex items-center justify-center w-3.5 h-3.5 shrink-0">
              <Show
                when={isDirty()}
                fallback={
                  <span
                    class="i-lucide-check w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                }
              >
                <span class="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400 animate-pulse" />
              </Show>
            </span>
            <span class="truncate">
              {activeFile() ? activeFile()?.name : 'Draft'}
            </span>
          </div>

          {/* Template Style Dropdown */}
          <select
            aria-label="Template style"
            title="Select template style"
            value={templateStyle()}
            onChange={(e) => handleTemplateStyleChange(e.currentTarget.value as TemplateStyle)}
            class="px-2 py-1 rounded text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs transition-colors focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
          >
            <option value="monospace" selected={templateStyle() === 'monospace'}>
              Monospace
            </option>
            <option value="embedded" selected={templateStyle() === 'embedded'}>
              Embedded
            </option>
          </select>

          {/* Monospace to Embedded */}
          <Show when={templateStyle() === 'embedded'}>
            <button
              type="button"
              disabled={!isPotentiallyMonosource()}
              onClick={() => convertMonoToTemplate()}
              class={[
                'inline-flex items-center justify-center px-2 py-1 rounded text-xs font-semibold transition-colors',
                isPotentiallyMonosource()
                  ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-xs'
                  : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700',
              ]}
              title="Convert from monospace format to template format (Win/Cmd+Shift+T)"
              aria-label="Convert from monospace format to template format"
            >
              <span class="i-lucide-wand-sparkles w-3.5 h-3.5" aria-hidden="true"/>
            </button>
          </Show>

          <span class="text-slate-300 dark:text-slate-600">|</span>

          {/* Vim Mode Toggle Button */}
          <button
            type="button"
            onClick={toggleVimMode}
            class={[
              'px-2 py-0.5 rounded text-[11px] font-semibold transition-colors border flex items-center gap-1',
              vimMode()
                ? 'bg-emerald-100 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50',
            ]}
            title="Toggle Vim Modal Editing Mode"
          >
            <span>Vim:</span>
            <strong class="inline-block w-[3ch] text-center">{vimMode() ? 'ON' : 'OFF'}</strong>
          </button>

          {/* Relative Line Numbers Toggle Button */}
          <button
            type="button"
            onClick={toggleRelativeLineNumbers}
            class={[
              'px-2 py-0.5 rounded text-[11px] font-semibold transition-colors border flex items-center gap-1',
              relativeLineNumbers()
                ? 'bg-indigo-100 dark:bg-indigo-950/70 border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50',
            ]}
            title="Toggle Relative Line Numbers (relativenumber)"
          >
            <span>Rel Nums:</span>
            <strong class="inline-block w-[3ch] text-center">{relativeLineNumbers() ? 'ON' : 'OFF'}</strong>
          </button>

          {/* Word Wrap Toggle Button */}
          <button
            type="button"
            onClick={toggleWordWrap}
            class={[
              'px-2 py-0.5 rounded text-[11px] font-semibold transition-colors border flex items-center gap-1',
              wordWrap()
                ? 'bg-sky-100 dark:bg-sky-950/70 border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50',
            ]}
            title="Toggle Soft Word Wrapping"
          >
            <span>Wrap:</span>
            <strong class="inline-block w-[3ch] text-center">{wordWrap() ? 'ON' : 'OFF'}</strong>
          </button>
        </div>

        {/* Template Stats */}
        <div class="flex items-center gap-2.5 text-[11px]">
          <span title="Number of chords in template" class="inline-flex items-center gap-1">
            <span class="i-lucide-music w-3 h-3 text-slate-400" aria-hidden="true"/>
            <span><strong class="text-slate-800 dark:text-slate-200">{stats().chords}</strong> chords</span>
          </span>
          <span title="Number of sections" class="inline-flex items-center gap-1">
            <span class="i-lucide-tag w-3 h-3 text-slate-400" aria-hidden="true"/>
            <span><strong class="text-slate-800 dark:text-slate-200">{stats().sections}</strong> sections</span>
          </span>
          <span title="Number of column breaks (@column_break)" class="hidden sm:inline-flex items-center gap-1">
            <span class="i-lucide-columns w-3 h-3 text-slate-400" aria-hidden="true"/>
            <span><strong class="text-slate-800 dark:text-slate-200">{stats().columnBreaks}</strong> col breaks</span>
          </span>
          <span title="Number of page breaks (@page_break)" class="hidden sm:inline-flex items-center gap-1">
            <span class="i-lucide-file-text w-3 h-3 text-slate-400" aria-hidden="true"/>
            <span><strong class="text-slate-800 dark:text-slate-200">{stats().pageBreaks}</strong> page breaks</span>
          </span>
        </div>
      </div>

      {/* Editor Body Canvas */}
      <div class="relative flex-1 min-h-0 overflow-hidden bg-white dark:bg-slate-900">
        <div ref={(el) => (editorContainerRef = el)} class="h-full w-full overflow-hidden"/>

        {/* Drag and drop overlay hint */}
        <Show when={isDraggingOver()}>
          <div
            class="absolute inset-0 bg-sky-500/10 dark:bg-sky-500/20 backdrop-blur-sm flex items-center justify-center pointer-events-none z-10 border-2 border-dashed border-sky-500 rounded-lg">
            <div
              class="bg-white dark:bg-slate-800 px-4 py-2 rounded-lg shadow-lg text-sm font-semibold text-sky-600 dark:text-sky-400 inline-flex items-center gap-2">
              <span class="i-lucide-upload w-4 h-4 text-sky-500 dark:text-sky-400 animate-bounce" aria-hidden="true"/>
              <span>Drop *.lcct.txt template file here to load</span>
            </div>
          </div>
        </Show>
      </div>

      {/* Editor Status Bar Footer */}
      <div
        class="flex items-center justify-between px-3 py-1 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 select-none">
        <div class="flex items-center gap-2">
          {/* Vim Mode Badge when Vim is Active */}
          <Show when={vimMode()}>
            <span
              class={[
                'px-1.5 py-0.2 rounded font-bold uppercase tracking-wider text-[10px] shadow-xs',
                vimModeName() === 'NORMAL'
                  ? 'bg-sky-500 text-white dark:bg-sky-600'
                  : vimModeName() === 'INSERT'
                    ? 'bg-emerald-500 text-white dark:bg-emerald-600'
                    : vimModeName() === 'REPLACE'
                      ? 'bg-rose-500 text-white dark:bg-rose-600'
                      : 'bg-purple-500 text-white dark:bg-purple-600',
              ]}
            >
              -- {vimModeName()} --
            </span>
            <span>•</span>
          </Show>

          <span>
            Ln {cursorInfo().line}, Col {cursorInfo().col}
          </span>
          <span>•</span>
          <span>{lineCount()} lines</span>
          <span>•</span>
          <span>{stats().chars} chars</span>
        </div>

        <div class="flex items-center gap-2">
          <Show when={relativeLineNumbers()}>
            <span class="text-indigo-600 dark:text-indigo-400 font-medium">RelNum</span>
            <span>•</span>
          </Show>
          <span>Tab = 2 spaces</span>
        </div>
      </div>

      <Show when={publishing() && currentUser() && !editingPublic()}>
        <PublicationEditor
          initial={{
            name: activePrivateTemplate()?.name ?? publicDocument()?.source.name ?? extractSongTitle(props.value),
            content: props.value,
            description: '',
            source: publicDocument()?.source ?? activePrivateTemplate()?.publicSource,
          }}
          onClose={() => setPublishing(false)}
        />
      </Show>

      {/* Save Template Modal */}
      <Show when={isSaveModalOpen()}>
        <SaveTemplateModal
          content={props.value}
          existingTemplate={saveAsMode() ? null : activePrivateTemplate()}
          initialName={publicDocument()?.source.name}
          publicSource={publicDocument()?.source ?? activePrivateTemplate()?.publicSource}
          onSaveSuccess={(saved) => {
            props.onToast?.(`Template "${saved.name}" saved to library!`);
            setIsSaveModalOpen(false);
          }}
          onClose={() => setIsSaveModalOpen(false)}
        />
      </Show>
    </div>
  );
}
