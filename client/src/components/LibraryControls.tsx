import { Show, For } from 'solid-js';
export const PAGE_SIZE = 10;
export const cardClass =
  'bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-md transition-all flex flex-col overflow-hidden group';
export function LibrarySearch<F extends string>(props: {
  query: string;
  field: F;
  onQuery: (v: string) => void;
  onField: (v: F) => void;
  onSubmit: (e: Event) => void;
  public?: boolean;
}) {
  return (
    <form onSubmit={(e) => props.onSubmit(e)} class="flex flex-col sm:flex-row gap-2.5">
      <div class="relative flex-1">
        <span class="absolute left-3 top-2.5 text-slate-400">
          <span class="i-lucide-search w-4 h-4" aria-hidden="true" />
        </span>
        <input
          type="text"
          aria-label="Search templates"
          value={props.query}
          onInput={(e) => props.onQuery(e.currentTarget.value)}
          placeholder="Search templates, song title, artist, or lyrics..."
          class="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-all"
        />
        <Show when={props.query}>
          <button
            type="button"
            onClick={() => props.onQuery('')}
            class="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded"
            aria-label="Clear input"
          >
            <span class="i-lucide-x w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </Show>
      </div>

      <div class="flex items-center gap-2">
        <select
          value={props.field}
          onChange={(e) => props.onField(e.currentTarget.value as F)}
          class="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-all"
          aria-label="Search field category"
        >
          <option value="all">All Fields</option>
          <option value="name">Template Name</option>
          <option value="title">Song Title</option>
          <option value="artist">Artist</option>
          <option value="lyrics">Lyrics</option>
          <Show when={props.public}>
            <option value="contributor">Contributor</option>
          </Show>
        </select>

        <button
          type="submit"
          class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-sky-600 hover:bg-sky-500 text-white shadow-xs transition-colors shrink-0"
        >
          <span class="i-lucide-search w-3.5 h-3.5" aria-hidden="true" />
          <span>Search</span>
        </button>
      </div>
    </form>
  );
}
export function LibraryPages(props: { page: number; total: number; onPage: (p: number) => void }) {
  return (
    <Show when={props.total > 1}>
      <div class="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          disabled={props.page <= 1}
          onClick={() => props.onPage(props.page - 1)}
          class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
        >
          <span class="i-lucide-arrow-left w-3.5 h-3.5" aria-hidden="true" />
          <span>Previous</span>
        </button>

        <div class="flex items-center gap-1">
          <For
            each={Array.from(
              { length: Math.min(props.total, 3) },
              (_, i) => Math.max(1, Math.min(props.page - 1, props.total - 2)) + i,
            )}
          >
            {(pageNum) => (
              <button
                type="button"
                onClick={() => props.onPage(pageNum)}
                class={[
                  'w-8 h-8 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center',
                  props.page === pageNum
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800',
                ]}
              >
                {pageNum}
              </button>
            )}
          </For>
        </div>

        <button
          type="button"
          disabled={props.page >= props.total}
          onClick={() => props.onPage(props.page + 1)}
          class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
        >
          <span>Next</span>
          <span class="i-lucide-arrow-right w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </Show>
  );
}
