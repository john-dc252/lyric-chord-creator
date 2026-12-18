import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { captureArtifact } from '@solidjs/diagnostics';
import '@solidjs/diagnostics/vitest';
import Header from './Header';
import TemplateEditor from './TemplateEditor';
import { publicDocument, persistPublicBuffer, savePublication } from '../lib/public-editor';
import {
  activeTemplateId,
  editorBuffer,
  editorIsDirty,
  loadPublicIntoEditor,
  setSavedTemplatesList,
  saveTemplate,
  createNewTemplate,
  activePrivateTemplate,
} from '../lib/templates-store';
import { setCloudLibraries } from '../lib/cloud-libraries-store';
import type { Publication } from '../lib/public-library-store';

const item: Publication = {
  id: 'song',
  name: 'Band chart',
  username: 'juan',
  contributorId: 'author',
  description: 'In C',
  content: '@title: Original',
  songs: [],
  revision: 3,
  source: null,
  parentId: null,
  canManage: true,
};
function reset() {
  cleanup();
  setSavedTemplatesList([]);
  setCloudLibraries([]);
  createNewTemplate();
  flush();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}
beforeEach(reset);
afterEach(reset);

it('routes Save and Ctrl+S to the owner publication with successive revisions', async () => {
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ id: item.id }));
  vi.stubGlobal('fetch', fetcher);
  expect(loadPublicIntoEditor(item, 'edit')).toBe(true);
  flush();
  expect(activeTemplateId()).toBeNull();
  expect(editorBuffer()).toBe(item.content);
  const content = '@title: Changed';
  persistPublicBuffer(content);
  const view = render(() => (
    <>
      <Header template={content} />
      <TemplateEditor value={content} onInput={() => {}} />
    </>
  ));
  flush();
  expect(view.getByText('Public Library')).toBeInTheDocument();
  fireEvent.input(view.getByLabelText('Description'), { target: { value: 'New key' } });
  flush();
  fireEvent.click(view.getByText('Save'));
  await waitFor(() => expect(publicDocument()?.source.revision).toBe(4));
  expect(editorIsDirty(content)).toBe(false);
  const cm = view.container.querySelector('.cm-content')!;
  fireEvent.keyDown(cm, { key: 's', code: 'KeyS', ctrlKey: true });
  await waitFor(() => expect(publicDocument()?.source.revision).toBe(5));
  expect(fetcher).toHaveBeenCalledTimes(2);
  for (const [index, [url, init]] of fetcher.mock.calls.entries()) {
    expect(url).toBe('/api/public/templates/song');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({
      content,
      name: item.name,
      description: 'New key',
      revision: 3 + index,
    });
  }
});

it('creates an attributed private copy from a version without changing its original', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(loadPublicIntoEditor({ ...item, canManage: false }, 'version')).toBe(true);
  flush();
  const view = render(() => (
    <>
      <Header template={item.content} />
      <TemplateEditor value={item.content} onInput={() => {}} />
    </>
  ));
  flush();
  expect(view.getByText('New version')).toBeInTheDocument();
  fireEvent.click(view.getByText('Save'));
  flush();
  const form = view.container.querySelector('form')!;
  expect(form).toBeTruthy();
  fireEvent.submit(form);
  flush();
  expect(publicDocument()).toBeNull();
  expect(activePrivateTemplate()?.publicSource).toEqual({
    id: item.id,
    name: item.name,
    revision: 3,
    username: item.username,
  });
  expect(activeTemplateId()).not.toBe(item.id);
  expect(view.getByText('Local Library')).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps unsaved work when replacing is cancelled and retains a stale public draft on conflict', async () => {
  saveTemplate('Local', 'initial');
  flush();
  localStorage.setItem('scgt_current_template', 'working');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  expect(loadPublicIntoEditor(item, 'edit')).toBe(false);
  expect(editorBuffer()).toBe('working');
  confirm.mockReturnValue(true);
  expect(loadPublicIntoEditor(item, 'edit')).toBe(true);
  flush();
  persistPublicBuffer('changed');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ error: 'Stale' }, { status: 409 })),
  );
  await expect(savePublication('changed')).rejects.toMatchObject({ status: 409 });
  expect(editorBuffer()).toBe('changed');
  expect(publicDocument()?.source.revision).toBe(3);
  expect(editorIsDirty('changed')).toBe(true);
});

it('shows the mounted library name and tracks destination changes', async () => {
  setCloudLibraries([
    {
      id: 'band',
      name: 'Band Charts',
      provider: 'google_drive',
      storageConnectionId: 'test',
      accountEmail: 'test@example.org',
      remoteFolderId: 'folder',
      createdAt: 1,
    },
  ]);
  flush();
  const { artifact } = await captureArtifact(
    () => {
      const view = render(() => <Header template="sheet" />);
      saveTemplate('Cloud sheet', 'sheet', undefined, 'band');
      flush();
      expect(view.getByText('Band Charts')).toBeInTheDocument();
      expect(view.getByText('Cloud sheet')).toBeInTheDocument();
      view.unmount();
    },
    { scenario: 'editor-library-label' },
  );
  expect(artifact.diagnostics.filter((d) => d.kind !== 'perf')).toEqual([]);
});
