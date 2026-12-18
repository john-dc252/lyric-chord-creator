import { cleanup, render, fireEvent } from '@solidjs/testing-library';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SEED_DEFAULT_TEMPLATE } from '../lib/db';
import { flush } from 'solid-js';
import TemplateEditor from './TemplateEditor';
import {
  activePrivateTemplate,
  createNewTemplate,
  loadPublicIntoEditor,
  saveTemplate,
  setSavedTemplatesList,
} from '../lib/templates-store';
import { setCurrentUser, setIsOnline } from '../lib/auth-store';
import { PublishPicker, PublishSaved } from './PublishPicker';

beforeEach(() => {
  createNewTemplate();
  setSavedTemplatesList([]);
  flush();
  // jsdom does not implement the native dialog methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  createNewTemplate();
  setSavedTemplatesList([]);
  setIsOnline(true);
  setCurrentUser(null);
  flush();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

it('publishes a saved version with a rendered preview and no draft controls', () => {
  setCurrentUser({ id: 'user', displayName: 'Test', email: 'test@example.com' });
  flush();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ username: 'juan' })));
  const item = {
    ...SEED_DEFAULT_TEMPLATE,
    content: '@title: Saved song\n{C}Hello',
    publicSource: { id: 'source', name: 'Original', username: 'juan', revision: 2 },
  };
  sessionStorage.setItem('public-draft:private-' + item.id, JSON.stringify({ content: 'old' }));
  const view = render(() => <PublishSaved item={item} onClose={() => {}} />);
  expect(view.getByRole('heading', { name: 'Publish to Public Library' })).toBeInTheDocument();
  expect(view.getByText(/Based on Original by @juan/)).toBeInTheDocument();
  expect(view.container.querySelector('.page .title')).toHaveTextContent('Saved song');
  expect(view.container.querySelector('.cm-editor')).toBeNull();
  expect(view.queryByText('Save privately')).toBeNull();
  expect(view.queryByText('Discard draft')).toBeNull();
});

it('prompts guests before selecting a template in the catalog', () => {
  const view = render(() => <PublishPicker />);
  fireEvent.click(view.getByText('Publish a Template'));
  flush();
  expect(view.getByRole('dialog', { name: 'Sign In' })).toBeInTheDocument();
  expect(view.queryByRole('combobox')).toBeNull();
});

it('prompts guests before showing a private template for publication', () => {
  const view = render(() => <PublishSaved item={SEED_DEFAULT_TEMPLATE} onClose={() => {}} />);
  expect(view.getByRole('dialog', { name: 'Sign In' })).toBeInTheDocument();
  expect(view.queryByText('Preview')).toBeNull();
});

it('disables Publish for blank or offline drafts and prompts online guests to sign in', () => {
  const view = render(() => <TemplateEditor value="  " onInput={() => {}} />);
  expect(view.getByRole('button', { name: 'Publish' })).toBeDisabled();
  view.unmount();
  setIsOnline(false);
  flush();
  const editor = render(() => <TemplateEditor value="Song" onInput={() => {}} />);
  const button = editor.getByRole('button', { name: 'Publish' });
  expect(button).toBeDisabled();
  expect(button.title).toMatch(/internet/);
  setIsOnline(true);
  flush();
  fireEvent.click(button);
  flush();
  expect(editor.getByRole('dialog', { name: 'Sign In' })).toBeInTheDocument();
  expect(editor.queryByText('Preview')).toBeNull();
});

it.each(['local', 'cloud-id'])(
  'previews the live editor buffer without changing the %s file',
  (library) => {
    setCurrentUser({ id: 'user', displayName: 'Test', email: 'test@example.com' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ username: 'juan' })));
    saveTemplate('Saved name', '@title: Original', undefined, library);
    flush();
    const view = render(() => <TemplateEditor value="@title: Edited" onInput={() => {}} />);
    fireEvent.click(view.getByText('Publish'));
    flush();
    expect(view.getByLabelText('Template name')).toHaveValue('Saved name');
    expect(view.container.querySelector('dialog .page .title')).toHaveTextContent('Edited');
    expect(activePrivateTemplate()?.content).toBe('@title: Original');
  },
);

it('publishes an unsaved version with source credit and hides Publish for owner edits', async () => {
  const source = {
    id: 'original',
    revision: 7,
    username: 'juan',
    name: 'Original',
    description: '',
    content: 'First',
    canManage: true,
    contributorId: 'author',
    songs: [],
    parentId: null,
    source: null,
  };
  setCurrentUser({ id: 'user', displayName: 'Test', email: 'test@example.com' });
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ username: 'user' }))
    .mockResolvedValueOnce(Response.json({ error: 'Try again' }, { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  loadPublicIntoEditor(source, 'edit');
  flush();
  const owner = render(() => <TemplateEditor value="First" onInput={() => {}} />);
  expect(owner.queryByText('Publish')).toBeNull();
  owner.unmount();
  loadPublicIntoEditor(source, 'version');
  flush();
  const version = render(() => <TemplateEditor value="My arrangement" onInput={() => {}} />);
  fireEvent.click(version.getByText('Publish'));
  flush();
  expect(version.getByText(/Based on Original by @juan/)).toBeInTheDocument();
  fireEvent.click(await version.findByRole('checkbox', { name: /I have permission/ }));
  fireEvent.click(version.getByRole('button', { name: 'Publish to Public Library' }));
  await version.findByText('Try again');
  expect(fetcher.mock.calls[1][0]).toBe('/api/public/templates');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
    content: 'My arrangement',
    parentId: source.id,
    sourceRevision: 7,
  });
  expect(activePrivateTemplate()).toBeNull();
});
