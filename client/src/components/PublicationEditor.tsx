import { createSignal, Show, untrack, onSettled } from 'solid-js';
import { ApiError } from '../lib/api-client';
import { currentUser } from '../lib/auth-store';
import { publicApi, publicLink, type Source } from '../lib/public-library-store';
import { ChordGuidePages } from '../lib/template-processor';
import { UsernameSettings } from './UsernameSettings';
import { Guidelines, input, primary, secondary } from './PublicCommon';
import AuthModal from './AuthModal';
import SaveTemplateModal from './SaveTemplateModal';
import TemplateEditor from './TemplateEditor';

interface Draft {
  name: string;
  content: string;
  description: string;
  source?: Source;
  edit?: { id: string; revision: number };
  requestId?: string;
}
export default function PublicationEditor(props: {
  initial: Draft;
  draftKey: string;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const key = 'public-draft:' + untrack(() => props.draftKey);
  const initial = untrack(() => props.initial);
  let restored = false;
  function restore(): Draft {
    try {
      const cached = sessionStorage.getItem(key);
      if (cached) {
        restored = true;
        return JSON.parse(cached);
      }
    } catch {}
    return { ...initial, requestId: crypto.randomUUID() };
  }
  const [draft, setDraft] = createSignal<Draft>(restore(), { name: 'publication_snapshot' });
  const [saving, setSaving] = createSignal(false, { name: 'public_save_private' });
  const [signIn, setSignIn] = createSignal(false, { name: 'publish_login' });
  const [busy, setBusy] = createSignal(false, { name: 'publish_busy' });
  const [message, setMessage] = createSignal('', { name: 'publish_status' });
  const [conflict, setConflict] = createSignal(false, { name: 'publish_conflict' });
  const [expired, setExpired] = createSignal(false, { name: 'publish_expired' });
  let dialog!: HTMLDialogElement;
  onSettled(() => {
    dialog.showModal();
    return () => dialog.close();
  });
  function persist(value: Draft) {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      setMessage('Draft storage unavailable. Save privately before leaving.');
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
  function discard() {
    if (!confirm('Discard this draft and reload the original?')) return;
    sessionStorage.removeItem(key);
    props.onClose();
    props.onUpdated?.();
  }
  async function publish(e: Event) {
    e.preventDefault();
    const d = draft();
    const body = {
      name: d.name,
      description: d.description,
      content: d.content,
      ...(d.edit
        ? { revision: d.edit.revision }
        : { requestId: d.requestId, parentId: d.source?.id, sourceRevision: d.source?.revision }),
    };
    const submit = (allowDuplicate: boolean) =>
      publicApi<{ id: string }>(
        d.edit ? 'templates/' + d.edit.id : 'templates',
        d.edit ? 'PATCH' : 'POST',
        { ...body, allowDuplicate },
      );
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
      if (d.edit) props.onUpdated?.();
      else window.location.hash = publicLink(result.id);
    } catch (err) {
      if (err instanceof ApiError) {
        setConflict(err.status === 409);
        setExpired(err.status === 401);
      }
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      aria-label="Public Library publication editor"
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
          <h2 class="font-bold text-lg">
            {draft().edit
              ? 'Edit publication'
              : draft().source
                ? 'Create My Version'
                : 'Publish to Public Library'}
          </h2>
          <button class={secondary} disabled={busy()} onClick={close}>
            Close
          </button>
        </header>
        <Show when={restored}>
          <p class="text-sm" role="status">
            Resumed your draft from this tab. Discard it to start from the latest saved template.
          </p>
        </Show>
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
          <div class="h-80">
            <TemplateEditor
              value={draft().content}
              onInput={(content) => change({ content })}
              onSaveDraft={() => setSaving(true)}
            />
          </div>
          <details open>
            <summary class="cursor-pointer mb-2">Preview</summary>
            <div class="guide-sheet-container flex flex-col gap-4 max-h-72 overflow-auto p-3 bg-slate-200 dark:bg-slate-950">
              <ChordGuidePages template={draft().content} />
            </div>
          </details>
          <div class="flex flex-wrap gap-2">
            <button class={secondary} onClick={() => setSaving(true)}>
              Save privately
            </button>
            <button class={secondary} onClick={discard}>
              {conflict() ? 'Reload latest' : 'Discard draft'}
            </button>
          </div>
          <Guidelines />
          <Show
            when={currentUser() && !expired()}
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
                  {busy()
                    ? 'Publishing…'
                    : draft().edit
                      ? 'Update publication'
                      : 'Publish to Public Library'}
                </button>
              </form>
            </UsernameSettings>
          </Show>
        </fieldset>
        <p role="status">{message()}</p>
      </div>
      <Show when={saving()}>
        <SaveTemplateModal
          preserveEditor
          initialName={draft().name}
          publicSource={draft().source}
          content={draft().content}
          onSaveSuccess={(t) => setMessage('Saved “' + t.name + '” privately.')}
          onClose={() => setSaving(false)}
        />
      </Show>
      <Show when={signIn()}>
        <AuthModal onClose={() => setSignIn(false)} />
      </Show>
    </dialog>
  );
}
