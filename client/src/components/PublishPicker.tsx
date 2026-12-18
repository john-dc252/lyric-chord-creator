import { createSignal, For, Show } from 'solid-js';
import {
  savedTemplates,
  getTemplateLibraryId,
  LOCAL_LIBRARY_ID,
  type SavedTemplate,
} from '../lib/templates-store';
import { cloudLibraries } from '../lib/cloud-libraries-store';
import { currentUser } from '../lib/auth-store';
import { primary, link, input } from './PublicCommon';
import AuthModal from './AuthModal';
import PublicationEditor from './PublicationEditor';

export function PublishSaved(props: { item: SavedTemplate; onClose: () => void }) {
  return (
    <Show when={currentUser()} fallback={<AuthModal onClose={props.onClose} />}>
      <PublicationEditor
        draftKey={`saved-${props.item.id}-${props.item.updatedAt}`}
        initial={{
          name: props.item.name,
          content: props.item.content,
          description: '',
          source: props.item.publicSource,
        }}
        onClose={props.onClose}
      />
    </Show>
  );
}

export function PublishPicker() {
  const [open, setOpen] = createSignal(false, { name: 'publish_picker_open' });
  const [item, setItem] = createSignal<SavedTemplate | null>(null, { name: 'publish_selection' });
  function library(t: SavedTemplate) {
    const id = getTemplateLibraryId(t);
    if (id === LOCAL_LIBRARY_ID) return 'Local Library';
    return currentUser() && cloudLibraries().find((l) => l.id === id)?.name;
  }
  return (
    <div class="max-w-full">
      <button
        class={primary}
        aria-expanded={open() ? 'true' : 'false'}
        onClick={() => setOpen((v) => !v)}
      >
        Publish a Template
      </button>
      <Show when={open()}>
        <Show when={currentUser()} fallback={<AuthModal onClose={() => setOpen(false)} />}>
          <label class="mt-3 block text-sm">
            Choose a private template
            <select
              class={input}
              onChange={(e) => {
                const selected = savedTemplates().find((t) => t.id === e.currentTarget.value);
                if (selected) {
                  setItem(selected);
                  setOpen(false);
                }
              }}
            >
              <option value="">Select a template…</option>
              <For each={savedTemplates()}>
                {(t) => (
                  <Show when={library(t)}>
                    <option value={t.id}>
                      {library(t)} · {t.name}
                    </option>
                  </Show>
                )}
              </For>
            </select>
          </label>
          <a class={link} href="#/">
            Create a template in the editor
          </a>
        </Show>
      </Show>
      <Show when={item()} keyed>
        {(selected) => <PublishSaved item={selected} onClose={() => setItem(null)} />}
      </Show>
    </div>
  );
}
