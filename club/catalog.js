'use strict';
// Karaokee catalog: 4 studio multi-tracks, 500 Top North American songs, Billboard Year-End Hot 100 (1970-2026), Billboard Hot 100 ranks 101-300 (1972-2026), then synth demos.
const fs = require('fs'), path = require('path');
const { mediaUrl } = require('../media-base');

const LIBRARY_JSON = path.join(__dirname, 'data', 'karaokee-catalog-top300-1972-2026.json');
const DRIVE_JSON = LIBRARY_JSON;
const SONGS_DIR = path.join(__dirname, '..', 'public', 'club', 'songs');
const DEFAULT_DRIVE_FOLDER_ID = '1bDYLrU2vQ7sBy1zT284Uu1xCdUb_fak9';

const STUDIO_SONGS = [
  { id: 'south-of-the-water', title: 'South of the Water', artist: 'Actions', genre: 'Power Pop / Rock', decade: '2010s', key: 'B', bpm: 135, duration: 190.72 },
  { id: 'milk-cow-blues', title: 'Milk Cow Blues', artist: 'Angela Thomas Wade', genre: 'Country / Blues', decade: '2010s', key: 'D', bpm: 100, duration: 211.12 },
  { id: 'im-alright', title: "I'm Alright", artist: 'Angels in Amplifiers', genre: 'Acoustic Rock / Singer-Songwriter', decade: '2010s', key: 'Dm', bpm: 96, duration: 179.62 },
  { id: 'over-the-top', title: 'Over the Top', artist: 'Secretariat', genre: 'Americana / Roots Rock', decade: '2010s', key: 'D', bpm: 142, duration: 239.12 },
];

function studioSongs() {
  return STUDIO_SONGS.map(s => ({
    id: s.id,
    title: s.title,
    artist: s.artist,
    genre: s.genre,
    decade: s.decade,
    key: s.key,
    bpm: s.bpm,
    duration: s.duration,
    duet: false,
    stems: true,
    source: 'studio',
    crowdPleaser: true,
    instrumental: mediaUrl('/club/songs/' + s.id + '/instrumental.mp3'),
    guide: mediaUrl('/club/songs/' + s.id + '/vocals.mp3'),
    lrc: mediaUrl('/club/songs/' + s.id + '/lyrics.lrc'),
  }));
}

function studioFile(songId, file) {
  if (!/^[\w-]+$/.test(songId) || !/^(instrumental|vocals)\.mp3$|^lyrics\.lrc$/.test(file)) return null;
  const p = path.join(SONGS_DIR, songId, file);
  return fs.existsSync(p) ? p : null;
}

function librarySource(s) {
  if (s && s.source === 'billboard') return 'billboard';
  return 'drive-catalog';
}

function parseDriveLibrary(rawText) {
  const raw = JSON.parse(rawText);
  const songs = (raw.songs || []).map(s => {
    const source = librarySource(s);
    const song = {
      id: String(s.id),
      rank: s.rank,
      title: s.title,
      artist: s.artist,
      decade: s.decade,
      genre: s.genre,
      duet: !!s.duet,
      crowdPleaser: !!s.crowdPleaser,
      key: s.key,
      bpm: s.bpm,
      duration: s.durationSec || s.duration || null,
      youtubeQuery: s.youtubeQuery || ((s.title || '') + ' ' + (s.artist || '') + ' karaoke lyrics'),
      youtubeId: s.youtubeId || undefined,
      driveFileId: s.driveFileId || undefined,
      source,
      stems: false,
      top500: source === 'drive-catalog' || !!s.top500,
    };
    if (s.chartYear != null) song.chartYear = s.chartYear;
    if (s.chartRank != null) song.chartRank = s.chartRank;
    if (Array.isArray(s.chartYears) && s.chartYears.length) song.chartYears = s.chartYears;
    if (s.chartTier) song.chartTier = s.chartTier;
    return song;
  });
  return {
    driveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID || raw.driveFolderId || DEFAULT_DRIVE_FOLDER_ID,
    driveFolderUrl: raw.driveFolderUrl || ('https://drive.google.com/drive/folders/' + (raw.driveFolderId || DEFAULT_DRIVE_FOLDER_ID)),
    sheetId: raw.sheetId,
    sheetUrl: raw.sheetUrl,
    catalogFileId: raw.catalogFileId,
    catalogFileUrl: raw.catalogFileUrl,
    title: raw.title,
    billboardYears: raw.billboardYears,
    top500Count: raw.top500Count,
    billboardAddedCount: raw.billboardAddedCount,
    top300Years: raw.top300Years,
    top300AddedCount: raw.top300AddedCount,
    count: songs.length,
    songs,
  };
}

function loadDriveLibrary() {
  return parseDriveLibrary(fs.readFileSync(LIBRARY_JSON, 'utf8'));
}

async function loadDriveLibraryAsync() {
  const delay = Math.max(0, Number(process.env.CLUB_CATALOG_DELAY_MS) || 0);
  if (delay) await new Promise(resolve => setTimeout(resolve, delay));
  await new Promise(resolve => setImmediate(resolve));
  const rawText = await fs.promises.readFile(LIBRARY_JSON, 'utf8');
  await new Promise(resolve => setImmediate(resolve));
  return parseDriveLibrary(rawText);
}

function filterSongs(songs, query) {
  const q = query || {};
  const needle = String(q.q || '').trim().toLowerCase();
  const genre = String(q.genre || '').trim().toLowerCase();
  const decade = String(q.decade || '').trim().toLowerCase();
  const source = String(q.source || '').trim().toLowerCase();
  const duet = q.duet;
  const crowd = q.crowd;
  return (songs || []).filter(s => {
    if (needle) {
      const hay = [s.title, s.artist, s.genre, s.decade, s.source, s.id, s.chartYear, s.chartRank].join(' ').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    if (genre && String(s.genre || '').toLowerCase() !== genre) return false;
    if (decade && String(s.decade || '').toLowerCase() !== decade) return false;
    if (source) {
      const src = String(s.source || '').toLowerCase();
      if (source === 'studio' && src !== 'studio') return false;
      if ((source === 'drive-catalog' || source === 'top500' || source === 'top-500') && src !== 'drive-catalog') return false;
      if ((source === 'billboard' || source === 'billboard-top-100' || source === 'billboard-top-300' || source === 'top300' || source === 'hot100') && src !== 'billboard') return false;
      if ((source === 'drive' || source === 'drive-file') && src !== 'drive' && src !== 'drive-file') return false;
      if ((source === 'demo' || source === 'synth') && src !== 'demo') return false;
      if (!['studio', 'drive-catalog', 'top500', 'top-500', 'billboard', 'billboard-top-100', 'billboard-top-300', 'top300', 'hot100', 'drive', 'drive-file', 'demo', 'synth'].includes(source) && src !== source) return false;
    }
    if (duet === '1' || duet === 'true' || duet === true) { if (!s.duet) return false; }
    if (crowd === '1' || crowd === 'true' || crowd === true) { if (!s.crowdPleaser) return false; }
    return true;
  });
}

function sourceBadge(song) {
  const src = song && song.source;
  if (src === 'studio') return 'Studio Multi-Track';
  if (src === 'drive' || src === 'drive-file') return 'Google Drive';
  if (src === 'drive-catalog') return 'Top 500';
  if (src === 'billboard') return 'Billboard';
  if (src === 'demo') return 'Synth Demo';
  if (src === 'youtube') return 'YouTube';
  if (src === 'import' || src === 'separated') return 'Local Upload';
  return src || 'Song';
}

module.exports = {
  STUDIO_SONGS, studioSongs, studioFile, loadDriveLibrary, loadDriveLibraryAsync, filterSongs, sourceBadge,
  DRIVE_JSON, LIBRARY_JSON, SONGS_DIR, DEFAULT_DRIVE_FOLDER_ID,
};
