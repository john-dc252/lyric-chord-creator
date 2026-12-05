import { createMemo, createSignal, For, Show } from 'solid-js';
import { isCloudAvailable } from '../lib/auth-store';
import {
  activeRemoteConflict,
  dismissRemoteConflict,
  resolveConflictLoadRemote,
  resolveConflictOverwriteRemote,
  resolvingConflict,
} from '../lib/cloud-libraries-store';
import { ChordGuidePages } from '../lib/template-processor';

type DiffViewMode = 'raw' | 'preview';

export default function RemoteConflictModal() {
  const [viewMode, setViewMode] = createSignal<DiffViewMode>('raw', {
    name: 'conflict_modal_view_mode',
  });

  const formatTimestamp = (ts?: number) => {
    if (!ts) return 'Unknown time';
    return new Date(ts).toLocaleString();
  };

  const lineComparison = createMemo(() => {
    const conflict = activeRemoteConflict();
    if (!conflict) return { localLines: [] as { text: string; changed: boolean }[], remoteLines: [] as { text: string; changed: boolean }[] };

    const localRaw = conflict.localContent.split('\n');
    const remoteRaw = (conflict.remoteContent ?? '').split('\n');
    const maxLen = Math.max(localRaw.length, remoteRaw.length);

    const localLines: { text: string; changed: boolean }[] = [];
    const remoteLines: { text: string; changed: boolean }[] = [];

    for (let i = 0; i < maxLen; i++) {
      const l = localRaw[i] ?? '';
      const r = remoteRaw[i] ?? '';
      const changed = conflict.remoteContent !== null && l !== r;
      if (i < localRaw.length) {
        localLines.push({ text: l, changed });
      }
      if (conflict.remoteContent !== null && i < remoteRaw.length) {
        remoteLines.push({ text: r, changed });
      }
    }

    return { localLines, remoteLines };
  }, { name: 'conflict_line_comparison' });

  return (
    <Show when={activeRemoteConflict()}>
      {(conflict) => (
        <div
          class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs modal-backdrop"
          role="presentation"
        >
          <div
            class="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-rose-300 dark:border-rose-900 overflow-hidden modal-content"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="remote-conflict-title"
            aria-describedby="remote-conflict-warning"
          >
            {/* Header */}
            <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-lg bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <span class="i-lucide-alert-triangle w-5 h-5" aria-hidden="true" />
                </div>
                <div class="min-w-0">
                  <h2 id="remote-conflict-title" class="font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                    Remote Changes Detected — "{conflict().templateName}"
                  </h2>
                  <p class="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Cloud Library: {conflict().libraryName} • Inspect both versions before deciding
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  class={[
                    'px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors',
                    viewMode() === 'raw'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white',
                  ]}
                >
                  Source Diff
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  class={[
                    'px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors',
                    viewMode() === 'preview'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white',
                  ]}
                >
                  Sheet Preview
                </button>
              </div>
            </div>

            {/* Prominent Data Loss Warning */}
            <div
              id="remote-conflict-warning"
              class="mx-5 mt-4 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200 space-y-1.5 shrink-0"
            >
              <div class="font-bold flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                <span class="i-lucide-shield-alert w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Warning: Potential Permanent Data Loss</span>
              </div>
              <p class="leading-relaxed">
                This template was modified remotely while your edit session was active. Choosing
                either resolution below will <strong>permanently discard</strong> the other
                version&apos;s changes:
              </p>
              <ul class="list-disc pl-5 space-y-0.5 text-[11px]">
                <li>
                  <strong>Overwrite Remote Changes</strong> permanently replaces the newer file in
                  your cloud storage with your current local edits.
                </li>
                <li>
                  <strong>Load Remote Changes</strong> permanently discards your unsaved local edits
                  and replaces the editor with the remote cloud file.
                </li>
              </ul>
            </div>

            {/* Side-by-Side Comparison: Local vs Remote Changed State */}
            <div class="p-5 flex-1 min-h-0 overflow-hidden grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Local Version */}
              <div class="flex flex-col min-h-0 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div class="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs shrink-0">
                  <span class="font-bold text-slate-800 dark:text-slate-100">
                    Your Local Session
                  </span>
                  <span class="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatTimestamp(conflict().localUpdatedAt)}
                  </span>
                </div>
                <div class="flex-1 overflow-auto p-3 bg-white dark:bg-slate-950 font-mono text-xs leading-5">
                  <Show
                    when={viewMode() === 'raw'}
                    fallback={
                      <div class="guide-sheet-container flex flex-col gap-3">
                        <ChordGuidePages template={conflict().localContent} />
                      </div>
                    }
                  >
                    <For each={lineComparison().localLines}>
                      {(line, idx) => (
                        <div
                          class={[
                            'flex gap-2 px-1.5 rounded-xs whitespace-pre-wrap break-words',
                            line.changed
                              ? 'bg-amber-100/80 dark:bg-amber-950/60 text-amber-950 dark:text-amber-100'
                              : 'text-slate-700 dark:text-slate-300',
                          ]}
                        >
                          <span class="w-6 shrink-0 text-right select-none text-[10px] text-slate-400">
                            {idx() + 1}
                          </span>
                          <span>{line.text || ' '}</span>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>
              </div>

              {/* Remote Version */}
              <div class="flex flex-col min-h-0 rounded-lg border border-sky-300 dark:border-sky-800 overflow-hidden">
                <div class="px-3 py-2 bg-sky-50 dark:bg-sky-950/60 border-b border-sky-200 dark:border-sky-800 flex items-center justify-between text-xs shrink-0">
                  <span class="font-bold text-sky-900 dark:text-sky-200">
                    Remote Cloud Version
                  </span>
                  <span class="text-[11px] text-sky-700 dark:text-sky-300">
                    {formatTimestamp(conflict().remoteUpdatedAt)}
                  </span>
                </div>
                <div class="flex-1 overflow-auto p-3 bg-white dark:bg-slate-950 font-mono text-xs leading-5">
                  <Show
                    when={!conflict().loadingRemote}
                    fallback={
                      <div class="p-6 text-center text-xs text-slate-500">
                        Loading remote cloud content...
                      </div>
                    }
                  >
                    <Show
                      when={conflict().remoteContent !== null}
                      fallback={
                        <div class="p-6 text-center text-xs text-rose-500">
                          Unable to load remote preview. You can still load or overwrite.
                        </div>
                      }
                    >
                      <Show
                        when={viewMode() === 'raw'}
                        fallback={
                          <div class="guide-sheet-container flex flex-col gap-3">
                            <ChordGuidePages template={conflict().remoteContent ?? ''} />
                          </div>
                        }
                      >
                        <For each={lineComparison().remoteLines}>
                          {(line, idx) => (
                            <div
                              class={[
                                'flex gap-2 px-1.5 rounded-xs whitespace-pre-wrap break-words',
                                line.changed
                                  ? 'bg-sky-100/80 dark:bg-sky-950/60 text-sky-950 dark:text-sky-100'
                                  : 'text-slate-700 dark:text-slate-300',
                              ]}
                            >
                              <span class="w-6 shrink-0 text-right select-none text-[10px] text-slate-400">
                                {idx() + 1}
                              </span>
                              <span>{line.text || ' '}</span>
                            </div>
                          )}
                        </For>
                      </Show>
                    </Show>
                  </Show>
                </div>
              </div>
            </div>

            {/* Footer Action Buttons */}
            <div class="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                disabled={resolvingConflict()}
                onClick={dismissRemoteConflict}
                class="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors"
              >
                Cancel (Keep Editing Locally)
              </button>

              <div class="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={!isCloudAvailable() || resolvingConflict()}
                  onClick={() => void resolveConflictLoadRemote()}
                  class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-xs transition-colors"
                >
                  <span class="i-lucide-cloud-download w-3.5 h-3.5" aria-hidden="true" />
                  <span>Load Remote Changes</span>
                </button>

                <button
                  type="button"
                  disabled={!isCloudAvailable() || resolvingConflict()}
                  onClick={() => void resolveConflictOverwriteRemote()}
                  class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-xs transition-colors"
                >
                  <span class="i-lucide-cloud-upload w-3.5 h-3.5" aria-hidden="true" />
                  <span>Overwrite Remote Changes</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
}
