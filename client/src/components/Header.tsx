import { createMemo, Show } from 'solid-js';
import { extractSongAtLine } from '../lib/template-processor';
import {
  activeFile,
  activeLibraryId,
  editorIsDirty,
  LOCAL_LIBRARY_ID,
} from '../lib/templates-store';
import { publicDocument } from '../lib/public-editor';
import { cloudLibraries } from '../lib/cloud-libraries-store';
import { clampColumns, type PaperSizeConfig } from '../lib/paperSize';

interface HeaderProps {
  template: string;
  cursorLine?: number;
  paperConfig?: PaperSizeConfig;
}

export default function Header(props: HeaderProps) {
  const currentSong = createMemo(() => extractSongAtLine(props.template, props.cursorLine ?? 1), {
    name: 'header_current_song',
  });
  const songTitle = () => currentSong().title;
  const songArtist = () => currentSong().artist;

  const isPublic = () => publicDocument()?.mode === 'edit';
  const destination = createMemo(
    () => {
      if (isPublic()) return 'Public Library';
      if (publicDocument()) return 'New version';
      if (activeLibraryId() === LOCAL_LIBRARY_ID) return 'Local Library';
      return cloudLibraries().find((lib) => lib.id === activeLibraryId())?.name ?? 'Cloud Library';
    },
    { name: 'editor_library_label' },
  );
  const filename = () => activeFile()?.name ?? publicDocument()?.source.name ?? 'Draft';

  return (
    <div class="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-2 flex items-center justify-between gap-3 shrink-0 z-20 select-none">
      <div class="flex flex-col min-w-0 gap-1">
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="i-lucide-music w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0"
            aria-hidden="true"
          />
          <h1 class="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
            {songTitle()}
          </h1>
          <Show when={songArtist()}>
            <span class="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 truncate">
              by {songArtist()}
            </span>
          </Show>
        </div>
        <div
          class="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-600 dark:text-slate-300"
          title={destination() + ' / ' + filename()}
        >
          <span
            class={[
              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold max-w-[60%] shrink-0',
              isPublic()
                ? 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200'
                : 'bg-slate-100 dark:bg-slate-800',
            ]}
          >
            <span
              class={[
                'w-3.5 h-3.5 shrink-0',
                isPublic()
                  ? 'i-lucide-globe'
                  : publicDocument()
                    ? 'i-lucide-copy'
                    : activeLibraryId() === LOCAL_LIBRARY_ID
                      ? 'i-lucide-folder'
                      : 'i-lucide-cloud',
              ]}
              aria-hidden="true"
            />
            <span class="truncate">{destination()}</span>
          </span>
          <span aria-hidden="true">/</span>
          <span class="truncate">{filename()}</span>
        </div>
      </div>

      {/* Right Info Badges */}
      <div class="flex items-center gap-2 text-xs shrink-0">
        {/* Unsaved indicator pill in header */}
        <Show when={editorIsDirty(props.template)}>
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-semibold border border-amber-300 dark:border-amber-800">
            <span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            <span>Unsaved</span>
          </span>
        </Show>

        {props.paperConfig && (
          <span class="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
            <span class="i-lucide-file-text w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{props.paperConfig.preset.toUpperCase()}</span>
            <span class="text-slate-400">
              ({props.paperConfig.orientation === 'landscape' ? 'LANDSCAPE' : 'PORTRAIT'} •{' '}
              {clampColumns(props.paperConfig.columns, props.paperConfig.orientation)}{' '}
              {clampColumns(props.paperConfig.columns, props.paperConfig.orientation) === 1
                ? 'COL'
                : 'COLS'}
              )
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
