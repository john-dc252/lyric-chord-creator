import { TemplateSyntaxHighlighter } from '../../components/TemplateSyntaxHighlighter';

interface SyntaxGuideSectionProps {
  ref?: (el: HTMLElement) => void;
}

export function SyntaxGuideSection(props: SyntaxGuideSectionProps) {
  return (
    <section
      ref={props.ref}
      id="syntax-guide"
      class="mb-10 border-b border-slate-200 dark:border-slate-800 pb-10 scroll-mt-8"
    >
      <h2 class="text-2xl font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
        <span class="i-lucide-book-open w-5 h-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
        <span>Formatting Guide</span>
      </h2>
      <p class="text-sm text-slate-600 dark:text-slate-400 mb-6">
        Use these simple tags in your song text to add titles, section headers, spacing, and page breaks. Songs are
        saved as ordinary text files (<code class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-xs">.lcct.txt</code>).
      </p>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* @title: */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
              @title: &lt;Song Title&gt;
            </span>
            <span class="text-xs text-slate-500">Song Info</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Adds the song title at the top in bold, underlined text.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter code="@title: I Know" />
          </div>
        </div>

        {/* @artist: */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
              @artist: &lt;Artist Name&gt;
            </span>
            <span class="text-xs text-slate-500">Song Info</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Adds the artist or writer&apos;s name below the title.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter code="@artist: Liveloud" />
          </div>
        </div>

        {/* [Section] */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-900/50">
              [&lt;Section Name&gt;]
            </span>
            <span class="text-xs text-slate-500">Sections</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Labels parts of the song like <code>[Intro x2]</code>, <code>[Verse 1]</code>, or <code>[Chorus]</code>.
            Section titles stay attached to the lines underneath so they never get orphaned at the bottom of a column.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter code="[Chorus x2]" />
          </div>
        </div>

        {/* @chord_sequence: */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
              @chord_sequence: &lt;Chords...&gt;
            </span>
            <span class="text-xs text-slate-500">Chords</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Shows a row of chords with no lyrics underneath — great for intros, interludes, and solos.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter code="@chord_sequence: E   A   C#m   A - B" />
          </div>
        </div>

        {/* @column_break */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-900/50">
              @column_break
            </span>
            <span class="text-xs text-slate-500">Columns</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Moves everything below it to the top of the next column on the current page.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter
              code={'I know that Your love is for{A}e---{B}ver\n\n@column_break\n\n[Chorus x2]'}
            />
          </div>
        </div>

        {/* @page_break */}
        <div class="p-4 rounded-xl border border-rose-300 dark:border-rose-900/70 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-900/50">
              @page_break
            </span>
            <span class="text-xs font-semibold text-rose-600 dark:text-rose-400">Manual New Page</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Starts a new printed page. <strong>Pages do not split automatically</strong> when a song runs long — add{' '}
            <code class="font-mono">@page_break</code> wherever you want a second page or another song to begin.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter
              code={'I will raise my hands and wors{A}hip, wo{B}rship You\n\n@page_break\n\n@title: Mighty to Save'}
            />
          </div>
        </div>

        {/* {Chord} */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-900/50">
              &#123;&lt;Chord&gt;&#125;
            </span>
            <span class="text-xs text-slate-500">Optional Inline Style</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            If you prefer placing chords on the same line as lyrics instead of above them, switch to{' '}
            <strong>Embedded</strong> style and wrap chords in curly braces to lock each chord above the next letter.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter code="{E}I {Esus4}know You’ve given all I need" />
          </div>
        </div>

        {/* @empty_line */}
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <span class="font-mono text-sm font-bold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-900/50">
              @empty_line
            </span>
            <span class="text-xs text-slate-500">Spacing</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 mb-2">
            Adds visible vertical space on the printed sheet. Ordinary blank lines in the editor are ignored when
            printing, so use <code class="font-mono">@empty_line</code> wherever you want a gap — in both Monospace and
            Embedded styles.
          </p>
          <div class="bg-slate-100 dark:bg-slate-950 p-2.5 rounded-lg font-mono text-xs whitespace-pre-wrap">
            <TemplateSyntaxHighlighter
              code={'[Intro]\n@chord_sequence: G   C   G   D7\n\n@empty_line\n\n[Verse 1]'}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
