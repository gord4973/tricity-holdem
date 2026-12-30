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

  function catalogTrackCount(lib) {
    if (!lib) return 0;
    if (Array.isArray(lib.tracks)) return lib.tracks.length;
    const n = Number(lib.tracks);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }

  function catalogAlbumCount(lib) {
    if (!lib) return 0;
    if (Array.isArray(lib.albums)) return lib.albums.length;
    const n = Number(lib.albums);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }

  function libraryIsReady(lib) {
    return !!(lib && Array.isArray(lib.tracks) && lib.tracks.length);
  }

  function scanChangedFlag(info) {
    if (!info || info.changed == null || info.changed === '') return null;
    return info.changed === true || info.changed === 1 || info.changed === '1';
  }

  function catalogCountsDiffer(current, info) {
    if (!info) return false;
    if (info.tracks != null && catalogTrackCount(info) !== catalogTrackCount(current)) return true;
    if (info.albums != null && catalogAlbumCount(info) !== catalogAlbumCount(current)) return true;
    if (info.mode && current && current.mode && info.mode !== current.mode) return true;
    if (info.demo != null && current && current.demo != null && !!info.demo !== !!current.demo) return true;
    return false;
  }

  function shouldReloadLibrary(current, info, opts) {
    const o = opts || {};
    if (o.reconnect) return true;
    if (!libraryIsReady(current)) return true;
    if (info && (info.scanning || info.started)) return false;
    if (o.fromLibraryEvent && catalogTrackCount(info) === 0 && !(Number(info.scanCount) > 0)) return false;
    if (catalogCountsDiffer(current, info)) return true;
    if (o.fromLibraryEvent) return false;
    const changed = scanChangedFlag(info);
    if (changed === false) return false;
    if (changed === true) return true;
    if (info && (info.error || info.ok === 0 || info.ok === false)) return false;
    return false;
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
    libraryIsReady,
    shouldReloadLibrary,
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
