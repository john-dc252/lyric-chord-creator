import { Show } from 'solid-js';
import { isOnline } from '../lib/auth-store';
import { contributorLink, type Summary } from '../lib/public-library-store';

export const primary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold px-4 py-2 disabled:opacity-50';
export const secondary =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50';
export const input =
  'block w-full mt-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm px-3 py-2';
export const wrapper =
  'h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-3 sm:p-5 lg:p-8';
export const link = 'text-sm text-sky-700 dark:text-sky-400 hover:underline';
export function Byline(props: { item: Summary }) {
  return (
    <a class={link} href={contributorLink(props.item.contributorId)}>
      Published by @{props.item.username}
    </a>
  );
}
export function PublicStatus(props: { error: number | null; retry: () => void; detail?: boolean }) {
  return (
    <div role="status" class="text-center py-10 space-y-4">
      <Show when={props.error} fallback="Loading…">
        <Show
          when={props.detail && props.error === 404}
          fallback={
            <>
              <svg
                viewBox="0 0 160 96"
                class="mx-auto w-40 text-sky-500"
                fill="none"
                stroke="currentColor"
                stroke-width="4"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <circle cx="80" cy="48" r="46" fill="currentColor" opacity=".08" stroke="none" />
                <path d="M48 68a18 18 0 0 1 0-36Q62 2 94 20M106 32q28 0 25 22-2 14-20 14H76M49 83l67-72" />
              </svg>
              <p>
                {!isOnline()
                  ? "You're offline. Connect to explore the Public Library."
                  : props.error === 429
                    ? 'Too many requests. Please try again in a minute.'
                    : 'We couldn’t reach the Public Library. Please try again in a moment.'}
              </p>
              <div class="flex gap-3 flex-wrap justify-center">
                <button class={primary} onClick={props.retry}>
                  Try Again
                </button>
                <a class={secondary} href="#/gallery">
                  Open Local Library
                </a>
              </div>
            </>
          }
        >
          <p>This template is no longer available.</p>
          <a class={link} href="#/public">
            Browse Public Library
          </a>
        </Show>
      </Show>
    </div>
  );
}
export function Guidelines() {
  const contact = import.meta.env.VITE_PUBLIC_TAKEDOWN_EMAIL;
  return (
    <details class="text-sm text-slate-600 dark:text-slate-300">
      <summary class="cursor-pointer">Sharing guidelines and copyright</summary>
      <p class="mt-2">
        Share only work you own or have permission to distribute and adapt. Credit the original
        creators. Publishing allows others to download, adapt and republish versions with
        attribution. Copies can survive deletion. Keep personal information and spam out of the
        library.
      </p>
      <p>
        For copyright removal, use Report on the publication and include the work and your claim.{' '}
        <Show when={contact}>
          <a class={link} href={'mailto:' + contact}>
            Contact the review team
          </a>
        </Show>
      </p>
    </details>
  );
}
