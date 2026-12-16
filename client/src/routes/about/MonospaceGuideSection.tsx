import { TemplateSyntaxHighlighter } from '../../components/TemplateSyntaxHighlighter';
import { monospaceToTemplate } from '../../lib/template-processor';

const MONOSPACE_SOURCE_SAMPLE = `@title: Amazing Grace
@artist: John Newton

[Intro]
@chord_sequence: G   C   G   D7

@empty_line

[Verse 1]
 G                 C         G
Amazing grace, how sweet the sound

That saved a wretch like me

G                    C      G
I once was lost, but now am found`;

interface MonospaceGuideSectionProps {
  ref?: (el: HTMLElement) => void;
}

export function MonospaceGuideSection(props: MonospaceGuideSectionProps) {
  return (
    <section
      ref={props.ref}
      id="monospace-guide"
      class="mb-10 border-b border-slate-200 dark:border-slate-800 pb-10 scroll-mt-8"
    >
      <h2 class="text-2xl font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
        <span class="i-lucide-wand-sparkles w-5 h-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
        <span>Writing Styles: Chords Above Lyrics vs. Inline Chords</span>
      </h2>
      <p class="text-sm text-slate-600 dark:text-slate-400 mb-6">
        Write songs the familiar way with chords spaced above lyrics (<strong>Monospace</strong> style), or use inline{' '}
        <code class="font-mono text-xs">&#123;Chord&#125;</code> tags (<strong>Embedded</strong> style) as an optional
        alternative. You can switch between both anytime.
      </p>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div class="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-1">
            1. Switch Anytime
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Use the style dropdown in the editor toolbar to switch between <strong>Monospace</strong> and{' '}
            <strong>Embedded</strong>. Your song converts automatically between the two styles.
          </p>
        </div>

        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div class="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-1">
            2. Quick-Convert Pasted Songs
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            If you&apos;re using <strong>Embedded</strong> style and paste a standard chords-above-lyrics sheet, click the
            wand button (
            <span class="i-lucide-wand-sparkles w-3 h-3 inline-block align-text-bottom text-sky-600 dark:text-sky-400" aria-hidden="true" />
            ,{' '}
            <kbd class="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px]">
              Win/Cmd+Shift+T
            </kbd>
            ) to convert the whole song or just your selected lines.
          </p>
        </div>

        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
          <div class="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-1">
            3. Pairs, Plain Lyrics &amp; Blank Lines
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Two lines stacked together pair as chords over lyrics. A single line with a blank line above and below it
            renders as plain lyrics with no chords. Ordinary blank lines don&apos;t add space on the sheet — use{' '}
            <code class="font-mono text-[11px]">@empty_line</code> for visible gaps.
          </p>
        </div>
      </div>

      {/* Prerequisite Callout */}
      <div class="mb-6 p-4 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-slate-700 dark:text-slate-300">
        <div class="flex items-start gap-2.5 mb-3">
          <span
            class="i-lucide-alert-triangle w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div class="space-y-1">
            <div class="font-bold text-amber-900 dark:text-amber-300">
              Tip for Chords-Above-Lyrics (Monospace) Sheets
            </div>
            <p class="leading-relaxed">
              Two lines stacked together are always paired as chords over lyrics, while a single line sandwiched by
              blank lines renders as plain lyrics with no chords. Label titles, section headings, and instrumental lines
              with{' '}
              <code class="px-1 py-0.5 rounded bg-indigo-100/80 dark:bg-indigo-950 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                [Section]
              </code>{' '}
              or{' '}
              <code class="px-1 py-0.5 rounded bg-amber-100/80 dark:bg-amber-950 font-mono font-bold text-amber-800 dark:text-amber-300">
                @tags
              </code>{' '}
              so they aren&apos;t mistaken for lyrics:
            </p>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* 1. Titles & Artists */}
          <div class="p-3 rounded-lg border border-amber-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs flex flex-col justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
                <span class="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
                  @title:
                </span>
                <span class="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
                  @artist:
                </span>
              </div>
              <p class="text-[11px] text-slate-600 dark:text-slate-400 leading-normal">
                Prefix song title and artist lines instead of leaving them as plain text at the top.
              </p>
            </div>
            <div class="bg-slate-100 dark:bg-slate-950 p-2 rounded font-mono text-[11px] whitespace-pre-wrap">
              <TemplateSyntaxHighlighter code={'@title: Amazing Grace\n@artist: John Newton'} />
            </div>
          </div>

          {/* 2. Section Headings */}
          <div class="p-3 rounded-lg border border-amber-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs flex flex-col justify-between gap-2">
            <div>
              <div class="flex items-center gap-1.5 mb-1.5">
                <span class="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-900/50">
                  [&lt;Section Name&gt;]
                </span>
              </div>
              <p class="text-[11px] text-slate-600 dark:text-slate-400 leading-normal">
                Wrap bare section labels like <code class="font-mono">Verse 1</code> or{' '}
                <code class="font-mono">Chorus:</code> in square brackets.
              </p>
            </div>
            <div class="bg-slate-100 dark:bg-slate-950 p-2 rounded font-mono text-[11px] whitespace-pre-wrap">
              <TemplateSyntaxHighlighter code={'[Intro]\n[Verse 1]'} />
            </div>
          </div>

          {/* 3. Instrumental Chord Lines */}
          <div class="p-3 rounded-lg border border-amber-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs flex flex-col justify-between gap-2">
            <div>
              <div class="flex items-center gap-1.5 mb-1.5">
                <span class="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50">
                  @chord_sequence:
                </span>
              </div>
              <p class="text-[11px] text-slate-600 dark:text-slate-400 leading-normal">
                Prefix standalone chord progressions that have no lyric line underneath (intros, solos, turnarounds).
              </p>
            </div>
            <div class="bg-slate-100 dark:bg-slate-950 p-2 rounded font-mono text-[11px] whitespace-pre-wrap">
              <TemplateSyntaxHighlighter code="@chord_sequence: G   C   G   D7" />
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div class="p-4 bg-slate-50 dark:bg-slate-900 font-mono text-xs">
          <div class="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 mb-2 select-none">
            Monospace Style (Chord Line Above Lyric Line)
          </div>
          <pre class="whitespace-pre-wrap leading-relaxed select-text font-mono text-slate-800 dark:text-slate-200">
            <TemplateSyntaxHighlighter code={MONOSPACE_SOURCE_SAMPLE} templateStyle="monospace" />
          </pre>
        </div>

        <div class="p-4 bg-white dark:bg-slate-950 font-mono text-xs">
          <div class="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 mb-2 select-none">
            Embedded Style (Inline &#123;Chord&#125; Syntax)
          </div>
          <pre class="whitespace-pre-wrap leading-relaxed select-text font-mono">
            <TemplateSyntaxHighlighter code={monospaceToTemplate(MONOSPACE_SOURCE_SAMPLE)} />
          </pre>
        </div>
      </div>
    </section>
  );
}
