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

  function scanCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function formatScanCount(value) {
    return scanCount(value).toLocaleString('en-US');
  }

  function scanProgressParts(progress) {
    const src = progress && typeof progress === 'object' ? progress : {};
    return {
      folders: scanCount(src.folders),
      files: scanCount(src.files),
      queued: scanCount(src.queued),
    };
  }

  function formatScanProgress(progress) {
    const { folders, files, queued } = scanProgressParts(progress);
    if (!(folders > 0 || files > 0)) return 'Connecting to Google Drive…';
    if (queued === 0) {
      if (folders > 0 && files > 0) return formatScanCount(folders) + ' folders · ' + formatScanCount(files) + ' files';
      return 'Finishing up…';
    }
    return formatScanCount(folders) + ' folders · ' + formatScanCount(files) + ' files found · ' + formatScanCount(queued) + ' left';
  }

  function scanProgressPercent(progress, scanning) {
    if (!scanning) return 100;
    const { folders, queued } = scanProgressParts(progress);
    if (!(folders > 0 || queued > 0)) return 4;
    const total = folders + queued;
    const raw = total ? (folders / total) * 100 : 4;
    return Math.max(4, Math.min(96, raw));
  }

  function scanBadgeLabel(info) {
    const progress = info && info.progress;
    const { folders } = scanProgressParts(progress);
    if (folders > 0) return 'Checking Drive… ' + formatScanCount(folders) + ' folders';
    return 'Checking Drive…';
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
    formatScanCount,
    formatScanProgress,
    scanProgressPercent,
    scanBadgeLabel,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.JukeboxLibrarySync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
