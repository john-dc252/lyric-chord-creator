import { createSignal, Show, untrack, onSettled } from 'solid-js';
import { ApiError } from '../lib/api-client';
import { publicApi, publicLink, type Source } from '../lib/public-library-store';
import { ChordGuidePages } from '../lib/template-processor';
import { UsernameSettings } from './UsernameSettings';
import { Guidelines, input, primary, secondary } from './PublicCommon';
import AuthModal from './AuthModal';

interface Draft {
  name: string;
  content: string;
  description: string;
  source?: Source;
  requestId?: string;
}
export default function PublicationEditor(props: {
  initial: Draft;
  draftKey?: string;
  onClose: () => void;
}) {
  const draftKey = untrack(() => props.draftKey);
  const key = 'public-draft:' + (draftKey ?? 'editor');
  const initial = untrack(() => props.initial);
  const title = 'Publish to Public Library';
  function restore(): Draft {
    try {
      const cached = sessionStorage.getItem(key);
      if (cached) {
        const saved = JSON.parse(cached);
        // A single editor slot can represent different files and unsaved revisions.
        if (
          !draftKey &&
          (saved.content !== initial.content ||
            saved.originalName !== initial.name ||
            saved.source?.id !== initial.source?.id ||
            saved.source?.revision !== initial.source?.revision)
        ) {
          return { ...initial, requestId: crypto.randomUUID() };
        }
        const { name, description, requestId } = saved;
        return { ...initial, name, description, requestId };
      }
    } catch {}
    return { ...initial, requestId: crypto.randomUUID() };
  }
  const [draft, setDraft] = createSignal<Draft>(restore(), { name: 'publication_snapshot' });
  const [signIn, setSignIn] = createSignal(false, { name: 'publish_login' });
  const [busy, setBusy] = createSignal(false, { name: 'publish_busy' });
  const [message, setMessage] = createSignal('', { name: 'publish_status' });
  const [expired, setExpired] = createSignal(false, { name: 'publish_expired' });
  let dialog!: HTMLDialogElement;
  onSettled(() => {
    dialog.showModal();
    return () => dialog.close();
  });
  function persist(value: Draft) {
    try {
      const { name, description, requestId } = value;
      const snapshot = {
        name,
        description,
        requestId,
        ...(!draftKey && {
          originalName: initial.name,
          content: initial.content,
          source: initial.source,
        }),
      };
      sessionStorage.setItem(key, JSON.stringify(snapshot));
    } catch {
      setMessage('Draft storage unavailable. Changes will be lost if you leave.');
    }
  }
  function change(patch: Partial<Draft>) {
    const next = { ...draft(), ...patch, requestId: crypto.randomUUID() };
    setDraft(next);
    persist(next);
  }
  function close() {
    props.onClose();
  }
  async function publish(e: Event) {
    e.preventDefault();
    const d = draft();
    const body = {
      name: d.name,
      description: d.description,
      content: d.content,
      requestId: d.requestId,
      parentId: d.source?.id,
      sourceRevision: d.source?.revision,
    };
    const submit = (allowDuplicate: boolean) =>
      publicApi<{ id: string }>('templates', 'POST', { ...body, allowDuplicate });
    setBusy(true);
    setMessage('');
    persist(d);
    try {
      const result = await submit(false).catch((err) => {
        if (err instanceof ApiError && err.status === 412 && confirm(err.message))
          return submit(true);
        throw err;
      });
      sessionStorage.removeItem(key);
      props.onClose();
      window.location.hash = publicLink(result.id);
    } catch (err) {
      if (err instanceof ApiError) {
        setExpired(err.status === 401);
      }
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      aria-label={title}
      ref={(el) => {
        dialog = el;
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy()) close();
      }}
      class="m-auto rounded-2xl shadow-2xl w-[95vw] max-w-6xl max-h-[94dvh] overflow-y-auto bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 backdrop:bg-slate-950/60"
    >
      <div>
        <header class="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-4 sm:px-8 sm:py-5">
          <h2 class="font-bold text-lg sm:text-xl">{title}</h2>
          <button class={secondary} disabled={busy()} onClick={close}>
            Close
          </button>
        </header>
        <fieldset disabled={busy()} class="publication-layout min-w-0 grid gap-6 p-5 sm:p-8 sm:gap-8 text-sm">
          <div class="min-w-0 space-y-5">
            <Show when={draft().source} keyed>
              {(s) => (
                <p class="text-slate-600 dark:text-slate-400 break-words">
                  Based on {s.name} by @{s.username} · revision {s.revision}
                </p>
              )}
            </Show>
            <label class="block font-medium">
              Template name
              <input
                class={input + ' mt-2 font-normal'}
                value={draft().name}
                onInput={(e) => change({ name: e.currentTarget.value })}
              />
            </label>
            <label class="block font-medium">
              Description (optional)
              <textarea
                rows={4}
                class={input + ' mt-2 font-normal'}
                value={draft().description}
                onInput={(e) => change({ description: e.currentTarget.value })}
              />
            </label>
          </div>
          <details open class="min-w-0">
            <summary class="cursor-pointer font-semibold mb-3">Preview</summary>
            <div class="guide-sheet-container scrollable flex flex-col gap-4 rounded-xl max-h-[45dvh] p-3 bg-slate-200 dark:bg-slate-950">
              <ChordGuidePages template={draft().content} />
            </div>
          </details>
          <div class="min-w-0 border-t border-slate-200 dark:border-slate-700 pt-4 space-y-3">
            <Guidelines />
            <Show
              when={!expired()}
              fallback={
                <button
                  class={primary + ' w-full min-h-11'}
                  onClick={() => {
                    persist(draft());
                    setSignIn(true);
                  }}
                >
                  Sign in to publish
                </button>
              }
            >
              <UsernameSettings
                publishing
                onExpired={() => {
                  persist(draft());
                  setSignIn(true);
                }}
              >
                <form onSubmit={publish} class="pt-3 space-y-6">
                  <label class="flex items-start gap-3 leading-6 cursor-pointer">
                    <input required type="checkbox" class="mt-1 w-4 h-4 shrink-0 accent-sky-600" />
                    <span>
                      I have permission to share this work. Anyone can download and adapt it.
                    </span>
                  </label>
                  <button
                    class={primary + ' w-full min-h-11'}
                    disabled={busy() || !draft().name.trim() || !draft().content.trim()}
                  >
                    {busy() ? 'Publishing…' : 'Publish to Public Library'}{' '}
                  </button>
                </form>
              </UsernameSettings>
            </Show>
            <p role="status" class="empty:hidden">{message()}</p>
          </div>
        </fieldset>
      </div>
      <Show when={signIn()}>
        <AuthModal onClose={() => setSignIn(false)} />
      </Show>
    </dialog>
  );
}
