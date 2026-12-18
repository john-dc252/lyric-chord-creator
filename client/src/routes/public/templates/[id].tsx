import { useParams } from '@solidjs/router';
import { createSignal, Show } from 'solid-js';
import { Title } from '@solidjs/meta';
import { currentUser } from '../../../lib/auth-store';
import { exportTemplateAsFile } from '../../../lib/templates-store';
import { ChordGuidePages } from '../../../lib/template-processor';
import {
  publicApi,
  publicEnabled,
  publicLink,
  usePublicRead,
  type Publication,
} from '../../../lib/public-library-store';
import {
  Byline,
  Guidelines,
  PublicStatus,
  primary,
  secondary,
  wrapper,
  link,
} from '../../../components/PublicCommon';
import PublicationEditor from '../../../components/PublicationEditor';
import AuthModal from '../../../components/AuthModal';
import SaveTemplateModal from '../../../components/SaveTemplateModal';

export default function PublicPreview() {
  return (
    <Show when={publicEnabled} fallback="Public Library is disabled.">
      <Preview />
    </Show>
  );
}
function Preview() {
  const params = useParams<{ id: string }>();
  const { data, error, retry } = usePublicRead<Publication>(
    () => 'templates/' + encodeURIComponent(params.id),
  );
  return (
    <main class={wrapper}>
      <div class="max-w-5xl mx-auto space-y-4">
        <header class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <a href="#/public" class={link}>
            ← Public Library
          </a>
          <Guidelines />
        </header>
        <Show when={data()} keyed fallback={<PublicStatus detail error={error()} retry={retry} />}>
          {(item) => <Sheet item={item} reload={retry} />}
        </Show>
      </div>
    </main>
  );
}
function Sheet(props: { item: Publication; reload: () => void }) {
  const [mode, setMode] = createSignal<'version' | 'edit' | 'save' | 'login' | null>(null, {
    name: 'public_sheet_action',
  });
  const [message, setMessage] = createSignal('', { name: 'public_sheet_feedback' });
  const [busy, setBusy] = createSignal(false, { name: 'public_sheet_busy' });
  async function act(remove: boolean) {
    const t = props.item;
    if (
      remove &&
      !confirm('Delete this publication? Independent versions and downloaded copies will remain.')
    )
      return;
    const reason = remove ? '' : prompt('Why are you reporting this publication?');
    if (!remove && !reason?.trim()) return;
    setBusy(true);
    try {
      await publicApi(
        'templates/' + t.id + (remove ? '' : '/reports'),
        remove ? 'DELETE' : 'POST',
        remove
          ? { revision: t.revision }
          : { reason, details: prompt('Additional details (optional)') },
      );
      if (remove) window.location.hash = '#/public';
      else setMessage('Report submitted for review.');
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Title>{props.item.name} - Public Library</Title>
      <div class="break-words">
        <h1 class="text-xl font-bold">{props.item.name}</h1>
        <Byline item={props.item} />
        <p class="mt-2">{props.item.description}</p>
        <Show when={props.item.source} keyed>
          {(source) => (
            <p class="text-sm mt-2">
              Based on{' '}
              <Show
                when={props.item.parentId}
                keyed
                fallback={source.name + ' (source unavailable)'}
              >
                {(id) => (
                  <a class={link} href={publicLink(id)}>
                    {source.name}
                  </a>
                )}
              </Show>{' '}
              by @{source.username} at revision {source.revision}
            </p>
          )}
        </Show>
      </div>
      <div class="flex flex-wrap gap-2">
        <button class={primary} onClick={() => setMode('version')}>
          Create My Version
        </button>
        <button class={secondary} onClick={() => setMode('save')}>
          Save a Copy
        </button>
        <button
          class={secondary}
          onClick={() => exportTemplateAsFile(props.item.name, props.item.content)}
        >
          Download
        </button>
        <Show when={props.item.canManage && currentUser()}>
          <button class={secondary} onClick={() => setMode('edit')}>
            Edit publication
          </button>
          <button class={secondary} disabled={busy()} onClick={() => act(true)}>
            Delete publication
          </button>
        </Show>
        <button
          class={secondary}
          disabled={busy()}
          onClick={() => (currentUser() ? act(false) : setMode('login'))}
        >
          Report
        </button>
      </div>
      <p role="status">{message()}</p>
      <div class="guide-sheet-container flex flex-col gap-4 font-mono overflow-auto p-4 bg-slate-200 dark:bg-slate-900 rounded-xl">
        <ChordGuidePages template={props.item.content} />
      </div>
      <Show when={mode() === 'login'}>
        <AuthModal onClose={() => setMode(null)} />
      </Show>
      <Show when={mode() === 'save'}>
        <SaveTemplateModal
          preserveEditor
          content={props.item.content}
          initialName={props.item.name}
          onSaveSuccess={(t) => setMessage('Saved “' + t.name + '” privately.')}
          onClose={() => setMode(null)}
        />
      </Show>
      <Show when={mode() === 'edit' || mode() === 'version'}>
        <PublicationEditor
          draftKey={mode() + '-' + props.item.id}
          initial={{
            name: props.item.name,
            content: props.item.content,
            description: props.item.description,
            ...(mode() === 'edit'
              ? { edit: { id: props.item.id, revision: props.item.revision } }
              : {
                  source: {
                    id: props.item.id,
                    revision: props.item.revision,
                    name: props.item.name,
                    username: props.item.username,
                  },
                }),
          }}
          onClose={() => setMode(null)}
          onUpdated={props.reload}
        />
      </Show>
    </>
  );
}
