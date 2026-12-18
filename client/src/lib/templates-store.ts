import { createMemo, createSignal } from 'solid-js';
import { closePublicDocument, openPublicDocument, publicBuffer, publicDocument } from './public-editor';
import type { Publication } from './public-library-store';
import { DEFAULT_TEMPLATE, extractSongArtist, extractSongTitle, extractSongsMetadata } from './template-processor';
import {
  dbGetAllTemplates,
  dbPutTemplate,
  dbDeleteTemplate,
  dbResetToSeed,
  LOCAL_LIBRARY_ID,
  normalizeTemplateRecord,
  type SavedTemplate,
  type SyncStatus,
  SEED_DEFAULT_TEMPLATE,
} from './db';

export type { SavedTemplate, SyncStatus };
export { LOCAL_LIBRARY_ID };

export type SearchField = 'all' | 'name' | 'title' | 'artist' | 'lyrics';

const STORAGE_KEY_ACTIVE_ID = 'scgt_active_template_id';
const STORAGE_KEY_TEMPLATE_CONTENT = 'scgt_current_template';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tpl_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

let currentTemplatesList: SavedTemplate[] = [SEED_DEFAULT_TEMPLATE];

// Global reactive signals
export const [savedTemplates, setSavedTemplates] = createSignal<SavedTemplate[]>(
  currentTemplatesList,
  { name: 'saved_templates_signal' },
);

export const [activeTemplateId, setActiveTemplateIdSignal] = createSignal<string | null>(
  null,
  { name: 'active_template_id_signal' },
);

const [draftLibraryId, setDraftLibraryId] = createSignal<string>(LOCAL_LIBRARY_ID, {
  name: 'active_library_id_signal',
});

export const activePrivateTemplate = createMemo(() => {
  const id = activeTemplateId();
  return id ? savedTemplates().find(t => t.id === id) ?? null : null;
}, { name: 'active_private_template' });

export const PUBLIC_LIBRARY_ID = 'public';

export function activeLibraryId() {
  if (publicDocument()?.mode === 'edit') return PUBLIC_LIBRARY_ID;
  const item = activePrivateTemplate();
  return item ? getTemplateLibraryId(item) : draftLibraryId();
}

export const activeFile = createMemo(() => {
  const doc = publicDocument();
  if (doc) return doc.mode === 'edit' ? {name: doc.source.name, content: doc.content} : null;
  return activePrivateTemplate();
}, { name: 'editor_active_file' });

export function editorIsDirty(content: string) {
  const file = activeFile();
  return file ? !!publicDocument()?.changes || content !== file.content : content.trim().length > 0;
}

export function editorBuffer() {
  const draft = publicBuffer();
  if (draft !== undefined) return draft;
  try { return localStorage.getItem(STORAGE_KEY_TEMPLATE_CONTENT) ?? DEFAULT_TEMPLATE; }
  catch { return DEFAULT_TEMPLATE; }
}

export function confirmEditorReplacement() {
  const content = editorBuffer();
  if (!activeFile() && !publicDocument() && content === DEFAULT_TEMPLATE) return true;
  return !editorIsDirty(content) || window.confirm('Replace the current editor contents? Unsaved changes will be lost.');
}

export function loadPublicIntoEditor(item: Publication, mode: 'edit' | 'version') {
  if (!confirmEditorReplacement() || !openPublicDocument(item, mode)) return false;
  setActiveTemplateIdSignal(null);
  setDraftLibraryId(LOCAL_LIBRARY_ID);
  setEditorExternalUpdate(null);
  return true;
}

/**
 * Signal incremented when an external action (e.g. "Load Remote Changes" in conflict modal)
 * replaces the active editor's content in-place.
 */
export const [editorExternalUpdate, setEditorExternalUpdate] = createSignal<{
  seq: number;
  content: string;
} | null>(null, { name: 'editor_external_update' });

let externalUpdateSeq = 0;

export function pushExternalEditorContent(content: string): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEMPLATE_CONTENT, content);
    } catch {}
  }
  externalUpdateSeq += 1;
  setEditorExternalUpdate({ seq: externalUpdateSeq, content });
}

export function getTemplateLibraryId(template: Pick<SavedTemplate, 'libraryId'>): string {
  return template.libraryId || LOCAL_LIBRARY_ID;
}

export const localTemplates = createMemo(
  () => savedTemplates().filter((t) => getTemplateLibraryId(t) === LOCAL_LIBRARY_ID),
  { name: 'local_templates_memo' },
);

export function getTemplatesForLibrary(libraryId: string): SavedTemplate[] {
  return savedTemplates().filter((t) => getTemplateLibraryId(t) === libraryId);
}

// Asynchronously load and initialize from IndexedDB on startup
if (typeof window !== 'undefined') {
  try {
    const savedActiveId = localStorage.getItem(STORAGE_KEY_ACTIVE_ID);
    if (savedActiveId && publicBuffer() === undefined) {
      setActiveTemplateIdSignal(savedActiveId);
    }
  } catch {}

  dbGetAllTemplates()
    .then((templates) => {
      if (templates && templates.length > 0) {
        currentTemplatesList = templates.map(normalizeTemplateRecord);
        setSavedTemplates([...currentTemplatesList]);
      }
    })
    .catch((err) => {
      console.error('Error loading templates from IndexedDB:', err);
    });
}

function updateState(templates: SavedTemplate[]): void {
  currentTemplatesList = templates.map(normalizeTemplateRecord);
  setSavedTemplates([...currentTemplatesList]);
}

export function setSavedTemplatesList(templates: SavedTemplate[]): void {
  updateState(templates);
  if (typeof window !== 'undefined') {
    for (const tpl of currentTemplatesList) {
      dbPutTemplate(tpl).catch((e) => console.error('Failed to save to IndexedDB:', e));
    }
  }
}

export function getSavedTemplatesList(): SavedTemplate[] {
  return currentTemplatesList;
}

export function setActiveTemplateId(id: string | null): void {
  closePublicDocument();
  setEditorExternalUpdate(null);
  setActiveTemplateIdSignal(id);
  if (!id) setDraftLibraryId(LOCAL_LIBRARY_ID);
  if (typeof window !== 'undefined') {
    try {
      if (id) {
        localStorage.setItem(STORAGE_KEY_ACTIVE_ID, id);
      } else {
        localStorage.removeItem(STORAGE_KEY_ACTIVE_ID);
      }
    } catch (e) {
      console.error('Failed to update active template ID:', e);
    }
  }
}

/**
 * Checks if a template name is unique within a specific library (case-insensitive).
 */
export function isTemplateNameUnique(
  name: string,
  excludeId?: string,
  libraryId: string = LOCAL_LIBRARY_ID,
): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return !currentTemplatesList.some(
    (t) =>
      getTemplateLibraryId(t) === libraryId &&
      t.name.trim().toLowerCase() === normalized &&
      t.id !== excludeId,
  );
}

export interface SaveTemplateResult {
  success: boolean;
  template?: SavedTemplate;
  error?: string;
}

/**
 * Saves a new template or updates an existing one in IndexedDB with per-library unique name validation.
 */
export function saveTemplate(
  name: string,
  content: string,
  existingId?: string,
  targetLibraryId?: string,
  options?: { preserveEditor?: boolean; publicSource?: SavedTemplate['publicSource'] },
): SaveTemplateResult {
  const trimmedName = name.trim();
  if (!trimmedName) {
    return { success: false, error: 'Template name cannot be empty.' };
  }

  const currentList = currentTemplatesList;
  const existingItem = existingId ? currentList.find((t) => t.id === existingId) : undefined;
  const libraryId =
    targetLibraryId ?? (existingItem ? getTemplateLibraryId(existingItem) : LOCAL_LIBRARY_ID);

  if (!isTemplateNameUnique(trimmedName, existingId, libraryId)) {
    return {
      success: false,
      error: `A template named "${trimmedName}" already exists. Please choose a unique name.`,
    };
  }

  const now = Date.now();
  const title = extractSongTitle(content);
  const artist = extractSongArtist(content);
  const isCloud = libraryId !== LOCAL_LIBRARY_ID;

  let updatedList: SavedTemplate[];
  let savedItem: SavedTemplate;

  if (existingId) {
    const existingIndex = currentList.findIndex((t) => t.id === existingId);
    if (existingIndex >= 0) {
      const prev = currentList[existingIndex];
      const movingLibrary = getTemplateLibraryId(prev) !== libraryId;
      savedItem = {
        ...prev,
        libraryId,
        name: trimmedName,
        content,
        title,
        artist,
        updatedAt: now,
        remoteFileId: movingLibrary ? undefined : prev.remoteFileId,
        remoteEtag: movingLibrary ? undefined : prev.remoteEtag,
        syncStatus: isCloud ? 'pending_push' : 'local_only',
      };
      updatedList = [
        ...currentList.slice(0, existingIndex),
        savedItem,
        ...currentList.slice(existingIndex + 1),
      ];
    } else {
      savedItem = {
        id: existingId,
        libraryId,
        name: trimmedName,
        content,
        title,
        artist,
        createdAt: now,
        updatedAt: now,
        syncStatus: isCloud ? 'pending_push' : 'local_only',
      };
      updatedList = [savedItem, ...currentList];
    }
  } else {
    savedItem = {
      id: generateId(),
      publicSource: options?.publicSource,
      libraryId,
      name: trimmedName,
      content,
      title,
      artist,
      createdAt: now,
      updatedAt: now,
      syncStatus: isCloud ? 'pending_push' : 'local_only',
    };
    updatedList = [savedItem, ...currentList];
  }

  updateState(updatedList);
  if (!options?.preserveEditor) {
    setActiveTemplateId(savedItem.id);
    setDraftLibraryId(libraryId);
    try { localStorage.setItem(STORAGE_KEY_TEMPLATE_CONTENT, content); } catch {}
  }

  dbPutTemplate(savedItem).catch((e) => console.error('Failed to put template to IndexedDB:', e));

  return { success: true, template: savedItem };
}

/**
 * Patches sync metadata (remoteFileId, remoteEtag, syncStatus, content, updatedAt) on a cached template.
 */
export function patchTemplateRecord(
  id: string,
  patch: Partial<SavedTemplate>,
): SavedTemplate | null {
  const idx = currentTemplatesList.findIndex((t) => t.id === id);
  if (idx < 0) return null;
  const next: SavedTemplate = normalizeTemplateRecord({
    ...currentTemplatesList[idx],
    ...patch,
    title: patch.content !== undefined ? extractSongTitle(patch.content) : currentTemplatesList[idx].title,
    artist: patch.content !== undefined ? extractSongArtist(patch.content) : currentTemplatesList[idx].artist,
  });
  const updatedList = [
    ...currentTemplatesList.slice(0, idx),
    next,
    ...currentTemplatesList.slice(idx + 1),
  ];
  updateState(updatedList);
  dbPutTemplate(next).catch((e) => console.error('Failed to patch template in IndexedDB:', e));
  return next;
}

/**
 * Inserts or updates a remote cloud template record in IndexedDB and reactive state.
 */
export function upsertCloudTemplateRecord(template: SavedTemplate): SavedTemplate {
  const normalized = normalizeTemplateRecord(template);
  const idx = currentTemplatesList.findIndex((t) => t.id === normalized.id);
  const updatedList =
    idx >= 0
      ? [
          ...currentTemplatesList.slice(0, idx),
          normalized,
          ...currentTemplatesList.slice(idx + 1),
        ]
      : [normalized, ...currentTemplatesList];
  updateState(updatedList);
  dbPutTemplate(normalized).catch((e) => console.error('Failed to upsert cloud template:', e));
  return normalized;
}

/**
 * Removes all locally cached templates belonging to a removed cloud library.
 */
export function removeTemplatesForLibrary(libraryId: string): void {
  const toDelete = currentTemplatesList.filter((t) => getTemplateLibraryId(t) === libraryId);
  const remaining = currentTemplatesList.filter((t) => getTemplateLibraryId(t) !== libraryId);
  if (toDelete.length === 0) return;

  updateState(remaining);
  if (toDelete.some((t) => t.id === activeTemplateId())) {
    setActiveTemplateId(null);
  }
  for (const tpl of toDelete) {
    dbDeleteTemplate(tpl.id).catch((e) => console.error('Failed to delete cached cloud template:', e));
  }
}

/**
 * Deletes a template by ID from IndexedDB.
 */
export function deleteTemplate(id: string): boolean {
  const currentList = currentTemplatesList;
  const filtered = currentList.filter((t) => t.id !== id);
  if (filtered.length !== currentList.length) {
    updateState(filtered);
    if (activeTemplateId() === id) {
      setActiveTemplateId(null);
    }
    dbDeleteTemplate(id).catch((e) => console.error('Failed to delete template from IndexedDB:', e));
    return true;
  }
  return false;
}

/**
 * Duplicates a template within the same library with an automatically generated unique copy name.
 */
export function duplicateTemplate(id: string): SavedTemplate | null {
  const template = currentTemplatesList.find((t) => t.id === id);
  if (!template) return null;
  const libId = getTemplateLibraryId(template);

  let copyName = `${template.name} (Copy)`;
  let counter = 2;
  while (!isTemplateNameUnique(copyName, undefined, libId)) {
    copyName = `${template.name} (Copy ${counter})`;
    counter++;
  }

  const result = saveTemplate(copyName, template.content, undefined, libId, { publicSource: template.publicSource, preserveEditor: true });
  return result.success && result.template ? result.template : null;
}

/**
 * Renames a template ensuring the new name is unique within its library.
 */
export function renameTemplate(id: string, newName: string): SaveTemplateResult {
  const template = currentTemplatesList.find((t) => t.id === id);
  if (!template) {
    return { success: false, error: 'Template not found.' };
  }
  return saveTemplate(newName, template.content, id, getTemplateLibraryId(template), { preserveEditor: true });
}

/**
 * Extracts pure lyric words from a template by removing chord bracketings and directives.
 */
export function extractLyricsText(content: string): string {
  return content
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim();
      return !trimmed.startsWith('@') && !trimmed.startsWith('[');
    })
    .join(' ')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Performs search across saved templates based on specified field.
 */
export function searchTemplates(
  templates: SavedTemplate[],
  query: string,
  field: SearchField = 'all',
): SavedTemplate[] {
  const q = query.trim().toLowerCase();
  if (!q) return templates;

  return templates.filter((template) => {
    const songs = extractSongsMetadata(template.content);
    const titles = songs.map((s) => s.title.toLowerCase());
    const artists = songs.map((s) => (s.artist || '').toLowerCase());

    const nameMatch = template.name.toLowerCase().includes(q);
    const titleMatch =
      template.title.toLowerCase().includes(q) || titles.some((t) => t.includes(q));
    const artistMatch =
      (template.artist || '').toLowerCase().includes(q) ||
      artists.some((a) => a.includes(q));
    const lyricsMatch =
      extractLyricsText(template.content).toLowerCase().includes(q) ||
      template.content.toLowerCase().includes(q);

    switch (field) {
      case 'name':
        return nameMatch;
      case 'title':
        return titleMatch;
      case 'artist':
        return artistMatch;
      case 'lyrics':
        return lyricsMatch;
      case 'all':
      default:
        return nameMatch || titleMatch || artistMatch || lyricsMatch;
    }
  });
}

/**
 * Exports template as a downloadable .lcct.txt file.
 */
export function exportTemplateAsFile(name: string, content: string): void {
  const sanitized = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const filename = `${sanitized || 'lyric-chord-template'}.lcct.txt`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Loads a saved template into the active editor state.
 */
export function loadTemplateIntoEditor(template: SavedTemplate): void {
  setActiveTemplateId(template.id);
  setDraftLibraryId(getTemplateLibraryId(template));
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEMPLATE_CONTENT, template.content);
    } catch (e) {
      console.error('Failed to set current template:', e);
    }
  }
}

/**
 * Clears the active template selection and resets the editor content to empty.
 */
export function createNewTemplate(targetLibraryId: string = LOCAL_LIBRARY_ID): void {
  setActiveTemplateId(null);
  setDraftLibraryId(targetLibraryId);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_TEMPLATE_CONTENT, '');
    } catch (e) {
      console.error('Failed to reset current template:', e);
    }
  }
}

/**
 * Restores the initial default sample template in Local Library.
 */
export function resetToSeedTemplates(): void {
  const cloudOnly = currentTemplatesList.filter(
    (t) => getTemplateLibraryId(t) !== LOCAL_LIBRARY_ID,
  );
  updateState([SEED_DEFAULT_TEMPLATE, ...cloudOnly]);
  if (typeof window !== 'undefined') {
    dbResetToSeed().catch((e) => console.error('Failed to reset IndexedDB seed:', e));
  }
}
