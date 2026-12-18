import { currentUser } from '../lib/auth-store';
import { createSignal, createMemo, Show, For, onSettled } from 'solid-js';
import {
  activeLibraryId,
  getTemplateLibraryId,
  isTemplateNameUnique,
  LOCAL_LIBRARY_ID,
  PUBLIC_LIBRARY_ID,
  saveTemplate,
  type SavedTemplate,
} from '../lib/templates-store';
import { cloudLibraries, pushCloudTemplate } from '../lib/cloud-libraries-store';
import { extractSongTitle, extractSongsMetadata } from '../lib/template-processor';

interface SaveTemplateModalProps {
  preserveEditor?: boolean;
  publicSource?: SavedTemplate['publicSource'];
  initialName?: string;
  content: string;
  existingTemplate?: SavedTemplate | null;
  onSaveSuccess: (template: SavedTemplate) => void;
  onClose: () => void;
}

export default function SaveTemplateModal(props: SaveTemplateModalProps) {
  let nameInputRef: HTMLInputElement | undefined;

  const defaultInitialName = () => {
    if (props.existingTemplate) {
      return props.existingTemplate.name;
    }
    const songTitle = extractSongTitle(props.content);
    if (songTitle && songTitle !== 'Untitled Song') {
      return songTitle;
    }
    return '';
  };

  const defaultTargetLibrary = () => {
    if (props.existingTemplate) {
      return getTemplateLibraryId(props.existingTemplate);
    }
    const library = activeLibraryId();
    return props.preserveEditor || library === PUBLIC_LIBRARY_ID ? LOCAL_LIBRARY_ID : library;
  };

  const [name, setName] = createSignal(() => props.initialName ?? defaultInitialName(), {
    name: 'save_template_name',
  });
  const [targetLibraryId, setTargetLibraryId] = createSignal(defaultTargetLibrary, {
    name: 'save_template_target_library',
  });
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null, { name: 'save_error' });

  const songsList = createMemo(() => extractSongsMetadata(props.content));

  const trimmedName = () => name().trim();

  const isUnique = createMemo(() => {
    if (!trimmedName()) return true;
    return isTemplateNameUnique(trimmedName(), props.existingTemplate?.id, targetLibraryId());
  });

  const targetLibraryLabel = createMemo(() => {
    const id = targetLibraryId();
    if (id === LOCAL_LIBRARY_ID) return 'Local Library';
    return cloudLibraries().find((l) => l.id === id)?.name || 'Cloud Library';
  });

  onSettled(() => {
    nameInputRef?.focus();
    nameInputRef?.select();
  });

  const handleSave = (e?: Event) => {
    e?.preventDefault();
    setErrorMessage(null);

    const val = trimmedName();
    if (!val) {
      setErrorMessage('Template name is required.');
      return;
    }

    if (!isUnique()) {
      setErrorMessage(
        `A template named "${val}" already exists in ${targetLibraryLabel()}. Please choose a unique name.`,
      );
      return;
    }

    if (props.preserveEditor && targetLibraryId() !== LOCAL_LIBRARY_ID && !currentUser()) {
      setErrorMessage('Please sign in again to save to a cloud library.');
      return;
    }
    const result = saveTemplate(val, props.content, props.existingTemplate?.id, targetLibraryId(), {
      preserveEditor: props.preserveEditor,
      publicSource: props.publicSource,
    });
    if (result.success && result.template) {
      if (targetLibraryId() !== LOCAL_LIBRARY_ID) {
        void pushCloudTemplate(result.template);
      }
      props.onSaveSuccess(result.template);
      props.onClose();
    } else {
      setErrorMessage(result.error || 'Failed to save template.');
    }
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div
        class="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-modal-title"
      >
        {/* Header */}
        <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-sky-100 dark:bg-sky-950/80 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <span class="i-lucide-save w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="save-modal-title" class="font-bold text-sm text-slate-900 dark:text-white">
                {props.existingTemplate ? 'Update Saved Template' : 'Save Template'}
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400">
                {targetLibraryId() === LOCAL_LIBRARY_ID
                  ? 'Templates are stored locally on your device'
                  : `Syncs as .lcct.txt to ${targetLibraryLabel()}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => props.onClose()}
            class="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <span class="i-lucide-x w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} class="p-5 space-y-4">
          {/* Destination Library Picker */}
          <Show when={(!props.preserveEditor || currentUser()) && cloudLibraries().length > 0}>
            <div>
              <label
                for="template-library-select"
                class="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Save To Library
              </label>
              <select
                id="template-library-select"
                value={targetLibraryId()}
                onChange={(e) => {
                  setTargetLibraryId(e.currentTarget.value);
                  setErrorMessage(null);
                }}
                class="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value={LOCAL_LIBRARY_ID}>Local Library (This Device)</option>
                <For each={cloudLibraries()}>
                  {(lib) => (
                    <option value={lib.id}>
                      {lib.name} ({lib.provider === 'google_drive' ? 'Google Drive' : 'OneDrive'})
                    </option>
                  )}
                </For>
              </select>
            </div>
          </Show>

          <div>
            <label
              for="template-name-input"
              class="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Template Name <span class="text-rose-500">*</span>
            </label>
            <input
              id="template-name-input"
              ref={(el) => (nameInputRef = el)}
              type="text"
              value={name()}
              onInput={(e) => {
                setName(e.currentTarget.value);
                setErrorMessage(null);
              }}
              placeholder="e.g. Amazing Grace (Acoustic Lead)"
              class={[
                'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 transition-all',
                !isUnique() || errorMessage()
                  ? 'border-rose-300 dark:border-rose-800 focus:ring-rose-400'
                  : 'border-slate-300 dark:border-slate-700 focus:ring-sky-500',
              ]}
            />
            <Show when={!isUnique()}>
              <p class="mt-1.5 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <span class="i-lucide-alert-triangle w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>A template with this name already exists. Please choose a unique name.</span>
              </p>
            </Show>
            <Show when={errorMessage() && isUnique()}>
              <p class="mt-1.5 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <span class="i-lucide-alert-triangle w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{errorMessage()}</span>
              </p>
            </Show>
          </div>

          {/* Extracted Metadata Preview */}
          <div class="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs space-y-2">
            <div class="font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
              Extracted Song Metadata ({songsList().length}{' '}
              {songsList().length === 1 ? 'song' : 'songs'})
            </div>
            <Show
              when={songsList().length > 0}
              fallback={
                <div class="text-slate-500 dark:text-slate-400 italic text-[11px]">
                  No @title or @artist directives detected
                </div>
              }
            >
              <div class="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                <For each={songsList()}>
                  {(song, idx) => (
                    <div class="flex items-center justify-between text-slate-700 dark:text-slate-300 py-0.5 border-b border-slate-200/40 dark:border-slate-700/40 last:border-b-0">
                      <div class="flex items-center gap-1.5 min-w-0">
                        <span class="text-[10px] text-slate-400 shrink-0">#{idx() + 1}</span>
                        <span class="font-medium text-slate-900 dark:text-white truncate">
                          {song.title}
                        </span>
                      </div>
                      <Show when={song.artist}>
                        <span class="text-slate-500 dark:text-slate-400 truncate max-w-[140px] text-right ml-2">
                          by {song.artist}
                        </span>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>

          {/* Action Buttons */}
          <div class="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => props.onClose()}
              class="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!trimmedName() || !isUnique()}
              class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg shadow-sm transition-colors"
            >
              <span class="i-lucide-save w-3.5 h-3.5" aria-hidden="true" />
              <span>{props.existingTemplate ? 'Save Changes' : 'Save Template'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
