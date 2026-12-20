import {onSettled} from 'solid-js';

export default function TestVersionModal() {
  let dialog!: HTMLDialogElement;

  onSettled(() => dialog.showModal());

  return (
    <dialog
      ref={(el) => (dialog = el)}
      id="test-version-modal"
      aria-labelledby="test-version-title"
      aria-describedby="test-version-description"
      class="m-auto w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4 modal-content"
    >
      <h2 id="test-version-title" class="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
        <span class="i-lucide-alert-triangle w-5 h-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        For testing only
      </h2>
      <p id="test-version-description" class="text-sm text-slate-600 dark:text-slate-300">
        This is a test version of Lyric-Chord Creator. Keep a backup of any work you want to save.
      </p>
      <div class="flex justify-end">
        <button
          type="button"
          class="rounded-lg bg-sky-700 hover:bg-sky-800 px-4 py-2 text-sm font-semibold text-white"
          onClick={() => dialog.close()}
        >
          I understand
        </button>
      </div>
    </dialog>
  );
}
