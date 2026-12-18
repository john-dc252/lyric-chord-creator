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
      class="m-auto rounded-xl w-[96vw] max-w-5xl max-h-[94dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 backdrop:bg-slate-950/60"
    >
      <div class="p-4 sm:p-6 space-y-4">
        <header class="flex items-center justify-between">
          <h2 class="font-bold text-lg">{title}</h2>
          <button class={secondary} disabled={busy()} onClick={close}>
            Close
          </button>
        </header>
        <Show when={draft().source} keyed>
          {(s) => (
            <p class="text-sm">
              Based on {s.name} by @{s.username} · revision {s.revision}
            </p>
          )}
        </Show>
        <fieldset disabled={busy()} class="space-y-3 min-w-0 text-sm">
          <label class="block">
            Template name
            <input
              class={input}
              value={draft().name}
              onInput={(e) => change({ name: e.currentTarget.value })}
            />
          </label>
          <label class="block">
            Description (optional)
            <textarea
              class={input}
              value={draft().description}
              onInput={(e) => change({ description: e.currentTarget.value })}
            />
          </label>
          <details open>
            <summary class="cursor-pointer mb-2">Preview</summary>
            <div class="guide-sheet-container scrollable flex flex-col gap-4 max-h-[45dvh] p-3 bg-slate-200 dark:bg-slate-950">
              <ChordGuidePages template={draft().content} />
            </div>
          </details>
          <Guidelines />
          <Show
            when={!expired()}
            fallback={
              <button
                class={primary}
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
              <form onSubmit={publish} class="space-y-3">
                <label class="block">
                  <input required type="checkbox" /> I have permission to share this work. Anyone
                  can download and adapt it.
                </label>
                <button
                  class={primary}
                  disabled={busy() || !draft().name.trim() || !draft().content.trim()}
                >
                  {busy() ? 'Publishing…' : 'Publish to Public Library'}{' '}
                </button>
              </form>
            </UsernameSettings>
          </Show>
        </fieldset>
        <p role="status">{message()}</p>
      </div>
      <Show when={signIn()}>
        <AuthModal onClose={() => setSignIn(false)} />
      </Show>
    </dialog>
  );
}
