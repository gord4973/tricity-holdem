// Drive stream auth, HTML quota rejection, bounded-range fallback, and proxy cache headers.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const express = require('express');
const Drive = require('../jukebox/drive');

const FILE_ID = 'abcdefghijk12345';
const AUDIO = Buffer.from('ID3fake-mp3-bytes-for-jukebox-stream-tests');
const QUOTA_HTML = '<!DOCTYPE html><html><head><title>Google Drive - Quota exceeded</title></head><body>Quota exceeded</body></html>';

function saveEnv(names) {
  const prev = {};
  for (const name of names) prev[name] = process.env[name];
  return prev;
}

function restoreEnv(prev) {
  for (const [name, value] of Object.entries(prev)) {
    if (value == null) delete process.env[name];
    else process.env[name] = value;
  }
}

const AUTH_ENV = [
  'GOOGLE_DRIVE_API_KEY',
  'GOOGLE_DRIVE_ACCESS_TOKEN',
  'GOOGLE_SERVICE_ACCOUNT_JSON',
  'GOOGLE_DRIVE_SERVICE_ACCOUNT',
  'GOOGLE_DRIVE_CLIENT_ID',
  'GOOGLE_DRIVE_CLIENT_SECRET',
  'GOOGLE_DRIVE_REFRESH_TOKEN',
];

function htmlResponse(status = 200) {
  return new Response(QUOTA_HTML, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function audioResponse(body, { status = 200, range } = {}) {
  const headers = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': String(body.length) };
  if (range) headers['Content-Range'] = range;
  return new Response(body, { status, headers });
}

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('hasAuth recognizes service account, refresh token, and access token env vars', () => {
  const prev = saveEnv(AUTH_ENV);
  try {
    for (const name of AUTH_ENV) delete process.env[name];
    Drive.resetAuthCache();
    assert.equal(Drive.hasAuth(), false);
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{"client_email":"a@b","private_key":"x"}';
    assert.equal(Drive.hasAuth(), true);
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    process.env.GOOGLE_DRIVE_REFRESH_TOKEN = 'refresh';
    process.env.GOOGLE_DRIVE_CLIENT_ID = 'client';
    process.env.GOOGLE_DRIVE_CLIENT_SECRET = 'secret';
    assert.equal(Drive.hasAuth(), true);
    delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
    delete process.env.GOOGLE_DRIVE_CLIENT_ID;
    delete process.env.GOOGLE_DRIVE_CLIENT_SECRET;
    process.env.GOOGLE_DRIVE_ACCESS_TOKEN = 'token';
    assert.equal(Drive.hasAuth(), true);
  } finally {
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('authenticated Drive API downloads send a Bearer header and skip public links', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  const calls = [];
  process.env.GOOGLE_DRIVE_ACCESS_TOKEN = 'live-access-token';
  delete process.env.GOOGLE_DRIVE_API_KEY;
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT;
  delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  Drive.resetAuthCache();
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    return audioResponse(AUDIO);
  };
  try {
    const res = await Drive.driveFetch(FILE_ID);
    assert.equal(Drive.isPlayableDriveResponse(res), true);
    assert.equal(await res.text(), AUDIO.toString());
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /googleapis\.com\/drive\/v3\/files\/abcdefghijk12345/);
    assert.equal(calls[0].headers.Authorization, 'Bearer live-access-token');
    assert.equal(calls.some(call => /drive\.google\.com\/uc|drive\.usercontent/.test(call.url)), false);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('OAuth refresh token credentials obtain a Bearer token for Drive media', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  process.env.GOOGLE_DRIVE_CLIENT_ID = 'client-id';
  process.env.GOOGLE_DRIVE_CLIENT_SECRET = 'client-secret';
  process.env.GOOGLE_DRIVE_REFRESH_TOKEN = 'refresh-token';
  delete process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_DRIVE_API_KEY;
  Drive.resetAuthCache();
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, headers: opts.headers || {}, body: String(opts.body || '') });
    if (u.includes('oauth2.googleapis.com/token')) {
      assert.match(String(opts.body || ''), /grant_type=refresh_token/);
      assert.match(String(opts.body || ''), /refresh_token=refresh-token/);
      return new Response(JSON.stringify({ access_token: 'refreshed-access', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return audioResponse(AUDIO);
  };
  try {
    const headers = await Drive.authHeaders();
    assert.equal(headers.Authorization, 'Bearer refreshed-access');
    const res = await Drive.driveFetch(FILE_ID, 'bytes=0-15');
    assert.equal(res.status, 200);
    const media = calls.find(call => call.url.includes('/drive/v3/files/'));
    assert.ok(media);
    assert.equal(media.headers.Authorization, 'Bearer refreshed-access');
    assert.equal(calls.some(call => String(call.url).includes('drive.google.com/uc')), false);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('service account JSON is exchanged for a Drive Bearer token', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'jukebox@example.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  delete process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  delete process.env.GOOGLE_DRIVE_API_KEY;
  Drive.resetAuthCache();
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) {
      assert.match(String(opts.body || ''), /jwt-bearer/);
      return new Response(JSON.stringify({ access_token: 'sa-access', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    assert.equal((opts.headers || {}).Authorization, 'Bearer sa-access');
    return audioResponse(AUDIO);
  };
  try {
    const res = await Drive.driveFetch(FILE_ID);
    assert.equal(Drive.isPlayableDriveResponse(res), true);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('listChildrenApi with service account and API key sends Bearer without ?key=', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'jukebox@example.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  process.env.GOOGLE_DRIVE_API_KEY = 'other-project-key';
  delete process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  delete process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT;
  Drive.resetAuthCache();
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, headers: opts.headers || {} });
    if (u.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'sa-access', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({
      files: [{ id: 'abcdefghijk12345', name: 'Track One.mp3', mimeType: 'audio/mpeg', size: '12' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const files = await Drive.listChildrenApi('folder123456');
    assert.equal(files.length, 1);
    assert.equal(files[0].name, 'Track One.mp3');
    const listed = calls.find(call => call.url.includes('googleapis.com/drive/v3/files'));
    assert.ok(listed, 'listChildrenApi should call the Drive files endpoint');
    assert.equal(listed.headers.Authorization, 'Bearer sa-access');
    assert.equal(/[?&]key=/.test(listed.url), false);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('listChildrenApi with only GOOGLE_DRIVE_API_KEY attaches ?key= and no Bearer header', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  process.env.GOOGLE_DRIVE_API_KEY = 'public-folder-key';
  delete process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT;
  delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  delete process.env.GOOGLE_DRIVE_CLIENT_ID;
  delete process.env.GOOGLE_DRIVE_CLIENT_SECRET;
  Drive.resetAuthCache();
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    return new Response(JSON.stringify({
      files: [{ id: 'abcdefghijk12345', name: 'Track One.mp3', mimeType: 'audio/mpeg', size: '12' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const files = await Drive.listChildrenApi('folder123456');
    assert.equal(files.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers.Authorization, undefined);
    assert.match(calls[0].url, /[?&]key=public-folder-key(?:&|$)/);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('authenticated Drive media requests skip ?key= and API-key fallback stays unauthenticated', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  process.env.GOOGLE_DRIVE_ACCESS_TOKEN = 'live-access-token';
  process.env.GOOGLE_DRIVE_API_KEY = 'other-project-key';
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT;
  delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  Drive.resetAuthCache();
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, headers: opts.headers || {} });
    if (u.includes('googleapis.com/drive/v3/files/') && !/[?&]key=/.test(u)) {
      return jsonError(403, 'auth media unavailable');
    }
    return audioResponse(AUDIO);
  };
  try {
    const res = await Drive.driveFetch(FILE_ID);
    assert.equal(Drive.isPlayableDriveResponse(res), true);
    const authCall = calls.find(call => call.url.includes('googleapis.com/drive/v3/files/') && !/[?&]key=/.test(call.url));
    const keyCall = calls.find(call => call.url.includes('googleapis.com/drive/v3/files/') && /[?&]key=/.test(call.url));
    assert.ok(authCall, 'authenticated media request should be attempted first');
    assert.equal(authCall.headers.Authorization, 'Bearer live-access-token');
    assert.ok(keyCall, 'API-key media fallback should still run');
    assert.match(keyCall.url, /[?&]key=other-project-key(?:&|$)/);
    assert.equal(keyCall.headers.Authorization, undefined);
    assert.equal(calls.some(call => /[?&]key=/.test(call.url) && call.headers.Authorization), false);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('Drive HTML quota pages are rejected instead of treated as audio', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  delete process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_DRIVE_API_KEY;
  Drive.resetAuthCache();
  global.fetch = async () => htmlResponse(200);
  try {
    const res = await Drive.driveFetch(FILE_ID);
    assert.equal(res.status, 503);
    assert.equal(Drive.isHtmlMediaResponse(res), false);
    assert.equal(Drive.isPlayableDriveResponse(res), false);
    const body = await res.json();
    assert.equal(body.ok, 0);
    assert.match(body.error, /HTML error page/i);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('unbounded Drive quota HTML falls back to bounded audio ranges', async () => {
  const prev = saveEnv(AUTH_ENV);
  const prevFetch = global.fetch;
  process.env.GOOGLE_DRIVE_API_KEY = 'test-key';
  delete process.env.GOOGLE_DRIVE_ACCESS_TOKEN;
  Drive.resetAuthCache();
  const file = Buffer.alloc(3000, 7);
  global.fetch = async (url, opts = {}) => {
    const range = (opts.headers && opts.headers.Range) || '';
    if (!range || /^bytes=\d+-$/i.test(range)) return htmlResponse(200);
    const m = String(range).match(/^bytes=(\d+)-(\d+)$/i);
    assert.ok(m, 'bounded fallback should request a closed range');
    const start = Number(m[1]);
    const end = Number(m[2]);
    if ((end - start + 1) > 1024) return htmlResponse(200);
    const slice = file.subarray(start, Math.min(file.length, end + 1));
    return audioResponse(slice, { status: 206, range: 'bytes ' + start + '-' + (start + slice.length - 1) + '/' + file.length });
  };
  try {
    const res = await Drive.driveFetch(FILE_ID);
    assert.equal(Drive.isPlayableDriveResponse(res), true);
    assert.equal(res.status, 200);
    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(body.length, file.length);
    assert.equal(body.equals(file), true);
  } finally {
    global.fetch = prevFetch;
    restoreEnv(prev);
    Drive.resetAuthCache();
  }
});

test('stream proxy rejects HTML Drive pages with no-store and does not leak credentials', async () => {
  const prevFetchDrive = Drive.driveFetch;
  Drive.driveFetch = async () => htmlResponse(200);
  const app = express();
  const srv = http.createServer(app);
  const io = require('socket.io')(srv);
  const PORT = 5600 + Math.floor(Math.random() * 80);
  process.env.JUKEBOX_STATE_PATH = '/tmp/jukebox-stream-state-' + PORT + '.json';
  process.env.JUKEBOX_LIBRARY_PATH = '/tmp/jukebox-stream-lib-' + PORT + '.json';
  process.env.JUKEBOX_PLAYLISTS_PATH = '/tmp/jukebox-stream-pl-' + PORT + '.json';
  const warnings = [];
  const prevWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.map(String).join(' ')); };
  const attach = require('../jukebox/server');
  const juke = attach({ app, io, pwOk: () => false });
  await new Promise(resolve => srv.listen(PORT, '127.0.0.1', resolve));
  try {
    await juke.boot();
    await juke.ready;
    const r = await fetch('http://127.0.0.1:' + PORT + '/api/jukebox/stream/' + FILE_ID);
    assert.equal(r.status, 503);
    assert.match(String(r.headers.get('cache-control') || ''), /no-store/);
    assert.equal(/text\/html/i.test(r.headers.get('content-type') || ''), false);
    const body = await r.json();
    assert.equal(body.ok, 0);
    const logged = warnings.join('\n');
    assert.match(logged, /jukebox drive stream rejected non-audio response/);
    assert.equal(/GOOGLE_DRIVE_API_KEY|Bearer |private_key|client-secret|refresh-token/i.test(logged), false);
  } finally {
    console.warn = prevWarn;
    Drive.driveFetch = prevFetchDrive;
    io.close();
    await new Promise(resolve => srv.close(resolve));
  }
});

test('jukebox client source skips failed tracks and avoids preload=auto', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const page = fs.readFileSync(path.join(__dirname, '../public/jukebox/index.html'), 'utf8');
  const client = fs.readFileSync(path.join(__dirname, '../public/jukebox/jukebox.js'), 'utf8');
  const player = fs.readFileSync(path.join(__dirname, '../public/jukebox/player.js'), 'utf8');
  assert.ok(page.includes('preload="none"'));
  assert.equal(page.includes('preload="auto"'), false);
  assert.ok(client.includes("sock.emit('failed'"));
  assert.ok(client.includes('MAX_CONSECUTIVE_PLAY_FAILURES'));
  assert.ok(client.includes('Playback paused after several songs failed to load.'));
  assert.ok(player.includes('onError'));
  assert.ok(player.includes("el.preload = 'none'"));
});
