import { describe, expect, it, vi, afterEach } from 'vitest';
import { createSignal, flush } from 'solid-js';
import { render, cleanup } from '@solidjs/testing-library';
import { captureArtifact, expectNoDiagnostics } from '@solidjs/diagnostics';
import { usePublicRead } from './public-library-store';
import { PublicStatus } from '../components/PublicCommon';
import fixture from './public-search.fixture.txt?raw';
import {
  activeTemplateId,
  saveTemplate,
  searchTemplates,
  setSavedTemplatesList,
} from './templates-store';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe('Public library', () => {
  it('matches the PostgreSQL fixture and saves a version without switching editors', () => {
    setSavedTemplatesList([]);
    const original = saveTemplate('Original', 'draft').template!;
    flush();
    const publicSource = { id: 'abc', name: 'Version', revision: 1, username: 'artist' };
    const copy = saveTemplate('Copy', fixture, undefined, 'local', {
      preserveEditor: true,
      publicSource,
    }).template!;
    flush();
    expect(activeTemplateId()).toBe(original.id);
    expect(copy.id).not.toBe(original.id);
    expect(copy.remoteFileId).toBeUndefined();
    expect(saveTemplate('Copy', fixture, copy.id).template?.publicSource).toEqual(publicSource);
    expect(searchTemplates([copy], 'amazing', 'lyrics')).toHaveLength(1);
    expect(searchTemplates([copy], 'second', 'title')).toHaveLength(1);
    expect(searchTemplates([copy], '100%_', 'artist')).toHaveLength(1);
  });
  it('retries the same query and ignores a superseded page', async () => {
    let resolve!: (value: Response) => void;
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((r) => {
            resolve = r;
          }),
      )
      .mockResolvedValue(Response.json({ page: 2 }));
    vi.stubGlobal('fetch', fetcher);
    const { artifact } = await captureArtifact(
      async () => {
        const [page, setPage] = createSignal(1, { name: 'test_page' });
        const view = render(() => {
          const request = usePublicRead<{ page: number }>(() => 'templates?q=music&page=' + page());
          return (
            <>
              <PublicStatus error={request.error()} retry={request.retry} />
              <output>{request.data()?.page}</output>
            </>
          );
        });
        await view.findByText('Try Again');
        view.getByText('Try Again').click();
        flush();
        expect(fetcher.mock.calls[0][0]).toBe(fetcher.mock.calls[1][0]);
        setPage(2);
        flush();
        await view.findByText('2');
        resolve(Response.json({ page: 1 }));
        await new Promise((r) => setTimeout(r, 5));
        flush();
        expect(view.getByText('2')).toBeInTheDocument();
        expect(fetcher).toHaveBeenCalledTimes(3);
        view.unmount();
      },
      { scenario: 'public-search-page-retry' },
    );
    expectNoDiagnostics(artifact);
  });
});
