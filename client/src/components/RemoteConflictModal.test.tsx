import { describe, it, expect, beforeEach, vi } from 'vitest';
import { flush } from 'solid-js';
import { render, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { captureArtifact } from '@solidjs/diagnostics';
import '@solidjs/diagnostics/vitest';
import RemoteConflictModal from './RemoteConflictModal';
import {
  activeRemoteConflict,
  dismissRemoteConflict,
  setActiveRemoteConflict,
} from '../lib/cloud-libraries-store';
import {
  activeTemplateId,
  editorExternalUpdate,
  isTemplateNameUnique,
  LOCAL_LIBRARY_ID,
  saveTemplate,
  setSavedTemplatesList,
} from '../lib/templates-store';

describe('Multi-library uniqueness & RemoteConflictModal', () => {
  beforeEach(() => {
    setSavedTemplatesList([]);
    dismissRemoteConflict();
    vi.restoreAllMocks();
  });

  it('scopes template name uniqueness per libraryId', () => {
    const localRes = saveTemplate('Amazing Grace', '@title: Amazing Grace\nLocal', undefined, LOCAL_LIBRARY_ID);
    expect(localRes.success).toBe(true);
    expect(isTemplateNameUnique('Amazing Grace', undefined, LOCAL_LIBRARY_ID)).toBe(false);
    expect(isTemplateNameUnique('Amazing Grace', undefined, 'cloud-lib-1')).toBe(true);

    const cloudRes = saveTemplate('Amazing Grace', '@title: Amazing Grace\nCloud', undefined, 'cloud-lib-1');
    expect(cloudRes.success).toBe(true);
    expect(cloudRes.template?.syncStatus).toBe('pending_push');
    expect(isTemplateNameUnique('Amazing Grace', undefined, 'cloud-lib-1')).toBe(false);
  });

  it('displays data loss warning and both local and remote changed states, and loads remote changes cleanly', async () => {
    const cloudSave = saveTemplate(
      'Amazing Grace',
      '@title: Amazing Grace\nLocal unsaved line',
      undefined,
      'cloud-lib-1',
    );
    expect(cloudSave.success).toBe(true);
    flush();
    const tpl = cloudSave.template!;
    expect(activeTemplateId()).toBe(tpl.id);

    const { artifact } = await captureArtifact(async () => {
      const { unmount } = render(() => <RemoteConflictModal />);

      setActiveRemoteConflict({
        templateId: tpl.id,
        libraryId: 'cloud-lib-1',
        libraryName: 'Band Charts',
        templateName: tpl.name,
        remoteFileId: 'remote-123',
        localContent: '@title: Amazing Grace\nLocal unsaved line',
        localUpdatedAt: Date.now(),
        remoteContent: '@title: Amazing Grace\nRemote updated line from Drive',
        remoteEtag: 'rev-2',
        remoteUpdatedAt: Date.now(),
        loadingRemote: false,
        source: 'save',
      });

      expect(await screen.findByText(/Warning: Potential Permanent Data Loss/i)).toBeInTheDocument();
      expect(screen.getByText(/Your Local Session/i)).toBeInTheDocument();
      expect(screen.getByText(/Remote Cloud Version/i)).toBeInTheDocument();
      expect(screen.getByText(/Local unsaved line/i)).toBeInTheDocument();
      expect(screen.getByText(/Remote updated line from Drive/i)).toBeInTheDocument();

      const loadBtn = screen.getByRole('button', { name: /Load Remote Changes/i });
      fireEvent.click(loadBtn);

      await waitFor(() => {
        expect(activeRemoteConflict()).toBeNull();
      });

      expect(editorExternalUpdate()?.content).toContain('Remote updated line from Drive');
      unmount();
    });

    expect(artifact.diagnostics.filter((d) => d.kind !== 'perf')).toEqual([]);
    expect(artifact).toHaveNoWaste();
  });
});
