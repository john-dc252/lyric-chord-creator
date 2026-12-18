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
    <div
      role="status"
      class="flex flex-col items-center gap-6 px-3 py-12 text-center sm:gap-8 sm:py-20"
    >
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
              <div class="flex max-w-md flex-col gap-2">
                <h2 class="text-lg font-semibold leading-snug sm:text-xl">
                  {!isOnline()
                    ? "You're offline."
                    : props.error === 429
                      ? 'Too many requests.'
                      : 'We couldn’t reach the Public Library.'}
                </h2>
                <p class="text-sm leading-6 text-slate-600 dark:text-slate-400">
                  {!isOnline()
                    ? 'Connect to explore the Public Library.'
                    : props.error === 429
                      ? 'Please try again in a minute.'
                      : 'Please try again in a moment.'}
                </p>
              </div>
              <div class="flex w-full max-w-xs flex-col justify-center gap-3 sm:flex-row sm:gap-4">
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
  let dialog!: HTMLDialogElement;
  return (
    <>
      <button
        type="button"
        class={link + ' inline-flex items-center gap-1.5 py-2'}
        aria-haspopup="dialog"
        onClick={() => dialog.showModal()}
      >
        <span class="i-lucide-book-open w-4 h-4" aria-hidden="true" />
        Sharing guidelines
      </button>
      <dialog
        ref={(el) => {
          dialog = el;
        }}
        aria-label="Sharing guidelines and copyright"
        class="m-auto w-[92vw] max-w-md max-h-[90dvh] rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xl backdrop:bg-slate-950/60"
      >
        <div class="flex flex-col gap-4 p-5 sm:p-6">
          <h2 class="text-lg font-bold">Sharing guidelines and copyright</h2>
          <ul class="flex flex-col gap-3 list-disc pl-5 text-sm leading-6 text-slate-600 dark:text-slate-300">
            <li>
              Share only work you own or have permission to distribute and adapt. Credit the
              original creators.
            </li>
            <li>
              Others can download, adapt and republish your work with attribution. Their copies can
              remain available after you delete yours.
            </li>
            <li>Keep personal information and spam out of the library.</li>
          </ul>
          <p class="border-t border-slate-200 dark:border-slate-700 pt-4 text-sm leading-6">
            To request copyright removal, select <strong>Report</strong> on the publication.
            Identify the work and explain your claim.{' '}
            <Show when={contact}>
              <a class={link} href={'mailto:' + contact}>
                Contact the review team
              </a>
            </Show>
          </p>
          <div class="flex justify-end">
            <button type="button" class={secondary} onClick={() => dialog.close()}>
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
