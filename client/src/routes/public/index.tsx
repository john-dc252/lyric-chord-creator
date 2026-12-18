import { PublishPicker } from '../../components/PublishPicker';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { useLocation, useNavigate } from '@solidjs/router';
import { Title } from '@solidjs/meta';
import {
  LibrarySearch,
  LibraryPages,
  PAGE_SIZE,
  cardClass,
} from '../../components/LibraryControls';
import {
  Byline,
  Guidelines,
  PublicStatus,
  wrapper,
  link,
  secondary,
} from '../../components/PublicCommon';
import {
  publicEnabled,
  usePublicRead,
  publicLink,
  type Catalog,
} from '../../lib/public-library-store';

export default function PublicLibrary() {
  return (
    <Show when={publicEnabled} fallback="Public Library is disabled.">
      <CatalogBrowser />
    </Show>
  );
}
function CatalogBrowser() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = createMemo(() => new URLSearchParams(location.search), { name: 'catalog_params' });
  const [query, setQuery] = createSignal(() => params().get('q') ?? '', { name: 'catalog_query' });
  const [field, setField] = createSignal(() => params().get('field') || 'all', {
    name: 'catalog_field',
  });
  function change(values: Record<string, string>) {
    const next = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries({ page: '1', ...values })) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    navigate('/public?' + next.toString());
  }
  const { data, error, retry } = usePublicRead<Catalog>(() => {
    const next = new URLSearchParams(location.search);
    next.set('pageSize', String(PAGE_SIZE));
    return 'templates?' + next.toString();
  });
  return (
    <main class={wrapper}>
      <Title>Public Library - Lyric-Chord Creator</Title>
      <div class="mx-auto flex max-w-6xl flex-col gap-5 sm:gap-6">
        <header class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h1 class="font-bold text-xl flex gap-2 items-center">
              <span class="i-lucide-globe text-sky-600" />
              Public Library
            </h1>
            <p class="text-sm text-slate-500 mt-1">
              Find chord sheets by song, artist, lyrics or @username.
            </p>
          </div>
          <div class="flex max-w-full flex-wrap items-center gap-x-4 gap-y-2">
            <Guidelines />
            <PublishPicker />
          </div>
        </header>
        <div class="flex flex-col gap-3">
          <LibrarySearch
            public
            query={query()}
            field={field()}
            onQuery={setQuery}
            onField={setField}
            onSubmit={(e) => {
              e.preventDefault();
              change({ q: query().trim(), field: field() });
            }}
          />
          <div class="flex gap-2 flex-wrap items-center empty:hidden">
            <Show when={params().has('contributorId')}>
              <button class={secondary} onClick={() => change({ contributorId: '' })}>
                {data()?.username ? '@' + data()?.username : 'Contributor'} × Remove filter
              </button>
            </Show>
            <Show when={params().get('q')}>
              <button class={link} onClick={() => change({ q: '' })}>
                Clear Search
              </button>
            </Show>
          </div>
        </div>
        <Show when={data()} keyed fallback={<PublicStatus error={error()} retry={retry} />}>
          {(result) => (
            <>
              <p class="text-sm text-slate-500">
                {result.total} {result.total === 1 ? 'template' : 'templates'}
              </p>
              <Show
                when={result.items.length}
                fallback={
                  <div class="py-8 text-center">
                    {result.total ? (
                      <button class={secondary} onClick={() => change({ page: '1' })}>
                        Return to first page
                      </button>
                    ) : params().get('q') || params().has('contributorId') ? (
                      'No templates found. Try another title, artist, lyric or contributor.'
                    ) : (
                      'No public templates yet. Choose a saved template and select Publish to Public Library.'
                    )}
                  </div>
                }
              >
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <For each={result.items}>
                    {(item) => (
                      <article class={cardClass}>
                        <div class="p-5 space-y-2 break-words">
                          <h2 class="text-lg font-bold">
                            <a href={publicLink(item.id)} class="hover:underline">
                              {item.name}
                            </a>
                          </h2>
                          <Byline item={item} />
                          <p class="text-sm line-clamp-3">{item.description}</p>
                          <For each={item.songs.slice(0, 4)}>
                            {(song) => (
                              <div class="text-xs text-slate-600 dark:text-slate-300">
                                <span class="i-lucide-music text-sky-500 mr-1" />
                                {song.title}
                                {song.artist ? ' · ' + song.artist : ''}
                              </div>
                            )}
                          </For>
                          <Show when={item.songs.length > 4}>+ {item.songs.length - 4} more</Show>
                        </div>
                        <div class="px-5 pb-4 mt-auto">
                          <a class={secondary} href={publicLink(item.id)}>
                            Preview
                          </a>
                        </div>
                      </article>
                    )}
                  </For>
                </div>
                <LibraryPages
                  page={result.page}
                  total={Math.ceil(result.total / result.pageSize)}
                  onPage={(p) => change({ page: String(p) })}
                />
              </Show>
            </>
          )}
        </Show>
      </div>
    </main>
  );
}
