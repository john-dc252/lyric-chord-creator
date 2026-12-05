import type { GooglePickerTokenResponse } from './api-client';

interface GooglePickerDocument {
  id: string;
  name: string;
  mimeType?: string;
}

interface GooglePickerResponse {
  action: string;
  docs?: GooglePickerDocument[];
}

interface GapiWindow extends Window {
  gapi?: {
    load: (api: string, opts: { callback: () => void; onerror?: () => void }) => void;
  };
  google?: {
    picker?: {
      ViewId: { FOLDERS: string; DOCS: string };
      Action: { PICKED: string; CANCEL: string };
      Feature: { MULTISELECT_ENABLED: string };
      DocsView: new (viewId?: string) => {
        setIncludeFolders: (v: boolean) => unknown;
        setSelectFolderEnabled: (v: boolean) => unknown;
        setMimeTypes: (m: string) => unknown;
        setParent: (folderId: string) => unknown;
      };
      PickerBuilder: new () => {
        addView: (view: unknown) => unknown;
        enableFeature: (feature: string) => unknown;
        setOAuthToken: (token: string) => unknown;
        setDeveloperKey: (key: string) => unknown;
        setAppId: (appId: string) => unknown;
        setTitle: (title: string) => unknown;
        setCallback: (cb: (data: GooglePickerResponse) => void) => unknown;
        build: () => { setVisible: (visible: boolean) => void };
      };
    };
  };
}

let pickerLoadPromise: Promise<void> | null = null;

function loadGooglePickerApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker is only available in a browser.'));
  }

  const w = window as GapiWindow;
  if (w.google?.picker) {
    return Promise.resolve();
  }

  if (pickerLoadPromise) {
    return pickerLoadPromise;
  }

  pickerLoadPromise = new Promise<void>((resolve, reject) => {
    const finishLoad = () => {
      if (!w.gapi) {
        reject(new Error('Google API script loaded without window.gapi'));
        return;
      }
      w.gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => reject(new Error('Failed to initialize Google Picker module')),
      });
    };

    if (w.gapi) {
      finishLoad();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = finishLoad;
    script.onerror = () => {
      pickerLoadPromise = null;
      reject(new Error('Failed to load https://apis.google.com/js/api.js'));
    };
    document.head.appendChild(script);
  });

  return pickerLoadPromise;
}

export interface PickedDriveFolder {
  id: string;
  name: string;
}

/**
 * Opens Google Picker in folder selection mode under the non-sensitive `drive.file` scope.
 */
export async function pickGoogleDriveFolder(
  tokenInfo: GooglePickerTokenResponse,
): Promise<PickedDriveFolder | null> {
  await loadGooglePickerApi();
  const pickerNs = (window as GapiWindow).google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker API is unavailable.');
  }

  return new Promise<PickedDriveFolder | null>((resolve) => {
    const view = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS);
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(true);
    view.setMimeTypes('application/vnd.google-apps.folder');

    const builder = new pickerNs.PickerBuilder();
    builder.addView(view);
    builder.setOAuthToken(tokenInfo.accessToken);
    if (tokenInfo.apiKey) {
      builder.setDeveloperKey(tokenInfo.apiKey);
    }
    if (tokenInfo.appId) {
      builder.setAppId(tokenInfo.appId);
    }
    builder.setTitle('Select a Google Drive Folder for Cloud Library');
    builder.setCallback((data) => {
      if (data.action === pickerNs.Action.PICKED && data.docs?.[0]) {
        resolve({ id: data.docs[0].id, name: data.docs[0].name });
      } else if (data.action === pickerNs.Action.CANCEL) {
        resolve(null);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}

/**
 * Opens Google Picker inside a folder so the user can grant `drive.file` access
 * to externally uploaded `.lcct.txt` / `.txt` files.
 */
export async function pickGoogleDriveExistingFiles(
  tokenInfo: GooglePickerTokenResponse,
  folderId: string,
): Promise<PickedDriveFolder[]> {
  await loadGooglePickerApi();
  const pickerNs = (window as GapiWindow).google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker API is unavailable.');
  }

  return new Promise<PickedDriveFolder[]>((resolve) => {
    const view = new pickerNs.DocsView(pickerNs.ViewId.DOCS);
    view.setParent(folderId);
    view.setMimeTypes('text/plain');

    const builder = new pickerNs.PickerBuilder();
    builder.addView(view);
    builder.enableFeature(pickerNs.Feature.MULTISELECT_ENABLED);
    builder.setOAuthToken(tokenInfo.accessToken);
    if (tokenInfo.apiKey) {
      builder.setDeveloperKey(tokenInfo.apiKey);
    }
    if (tokenInfo.appId) {
      builder.setAppId(tokenInfo.appId);
    }
    builder.setTitle('Select Existing Template Files to Link');
    builder.setCallback((data) => {
      if (data.action === pickerNs.Action.PICKED && data.docs) {
        resolve(data.docs.map((d) => ({ id: d.id, name: d.name })));
      } else if (data.action === pickerNs.Action.CANCEL) {
        resolve([]);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}
