import { createSignal } from 'solid-js';
import { publicApi, publicEnabled, type Publication } from './public-library-store';

// Keep the public target, revision and working copy together, scoped to this tab.
const key = 'scgt_public_editor';
type PublicDocument = {
  mode: 'edit' | 'version';
  source: Pick<Publication, 'id' | 'revision' | 'name' | 'username'>;
  content: string;
  description: string;
  changes?: { name: string; description: string };
};

function restore(): { document: PublicDocument; buffer: string } | null {
  if (!publicEnabled || typeof window === 'undefined') return null;
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

const restored = restore();
let buffer = restored?.buffer;
const [publicDocument, setPublicDocument] = createSignal<PublicDocument | null>(
  restored?.document ?? null,
  { name: 'public_editor_document' },
);
const [savingPublication, setSavingPublication] = createSignal(false, {
  name: 'public_editor_saving',
});

export { publicDocument, savingPublication };

export function publicBuffer() {
  return buffer;
}

function persist(document: PublicDocument, content: string) {
  buffer = content;
  try {
    sessionStorage.setItem(key, JSON.stringify({ document, buffer }));
  } catch {
    // Keep the live buffer usable when storage is full or disabled.
    try {
      sessionStorage.removeItem(key);
    } catch {}
  }
}

export function persistPublicBuffer(content: string) {
  const doc = publicDocument();
  if (doc) persist(doc, content);
}

export function closePublicDocument() {
  buffer = undefined;
  setPublicDocument(null);
  try {
    sessionStorage.removeItem(key);
  } catch {}
}

export function openPublicDocument(item: Publication, mode: PublicDocument['mode']) {
  if (mode === 'edit' && !item.canManage) return false;
  const { id, revision, name, username, content, description } = item;
  const doc = { mode, source: { id, revision, name, username }, content, description };
  persist(doc, content);
  setPublicDocument(doc);
  return true;
}

export function changePublicationDetails(
  patch: Partial<Pick<Publication, 'name' | 'description'>>,
) {
  const doc = publicDocument();
  if (doc?.mode !== 'edit' || savingPublication()) return;
  const details = { name: doc.source.name, description: doc.description, ...doc.changes, ...patch };
  const changed = details.name !== doc.source.name || details.description !== doc.description;
  const updated = { ...doc, changes: changed ? details : undefined };
  persist(updated, buffer ?? doc.content);
  setPublicDocument(updated);
}

export async function savePublication(content: string) {
  const doc = publicDocument();
  if (doc?.mode !== 'edit' || savingPublication()) return false;
  const { id, revision } = doc.source;
  const name = (doc.changes?.name ?? doc.source.name).trim();
  const description = (doc.changes?.description ?? doc.description).trim();
  setSavingPublication(true);
  try {
    await publicApi('templates/' + id, 'PATCH', {
      name,
      description,
      content,
      revision,
    });
    // A Save As or a different file may have replaced the target during the request.
    if (publicDocument() !== doc) return false;
    const updated = {
      ...doc,
      changes: undefined,
      content,
      description,
      source: { ...doc.source, name, revision: revision + 1 },
    };
    persist(updated, buffer ?? content);
    setPublicDocument(updated);
    return true;
  } finally {
    setSavingPublication(false);
  }
}
