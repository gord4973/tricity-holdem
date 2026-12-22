'use strict';
(function (root) {
  const CACHE_KEY = 'tricityJukeboxDriveLibrary';

  function trackCount(lib) {
    return lib && Array.isArray(lib.tracks) ? lib.tracks.length : 0;
  }

  function isDriveLibrary(lib) {
    return !!(lib && !lib.demo && trackCount(lib));
  }

  function driveConfiguredStatus(lib) {
    return !!(lib && (lib.driveConfigured || lib.hasKey || lib.hasAuth));
  }

  function shouldIgnoreLibraryPayload(current, incoming) {
    if (!incoming || typeof incoming !== 'object') return true;
    if (isDriveLibrary(current) && incoming.demo) return true;
    return false;
  }

  function shouldShowDriveSearchOverlay(current, incoming) {
    if (isDriveLibrary(current) || isDriveLibrary(incoming)) return false;
    const src = incoming || current;
    if (!src) return false;
    return driveConfiguredStatus(src) && !trackCount(src);
  }

  function readCachedDriveLibrary(storage) {
    try {
      const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!store) return null;
      const parsed = JSON.parse(store.getItem(CACHE_KEY) || 'null');
      return isDriveLibrary(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function writeCachedDriveLibrary(lib, storage) {
    if (!isDriveLibrary(lib)) return false;
    try {
      const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!store) return false;
      store.setItem(CACHE_KEY, JSON.stringify({
        ok: 1,
        demo: false,
        mode: 'drive',
        driveConfigured: true,
        albums: lib.albums || [],
        tracks: lib.tracks || [],
        folderId: lib.folderId || '',
        hasKey: !!lib.hasKey,
        hasAuth: !!lib.hasAuth,
        scanning: false,
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  const api = {
    CACHE_KEY,
    isDriveLibrary,
    driveConfiguredStatus,
    shouldIgnoreLibraryPayload,
    shouldShowDriveSearchOverlay,
    readCachedDriveLibrary,
    writeCachedDriveLibrary,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.JukeboxLibrarySync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
