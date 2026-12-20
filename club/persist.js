'use strict';
// Club session persistence: Postgres when DATABASE_URL is set, else a JSON file, else memory.
const fs = require('fs'), path = require('path');
const FILE = process.env.CLUB_STATE_PATH || path.join(__dirname, '..', 'data', 'club-state.json');

function memoryStore() {
  let mem = null;
  return {
    kind: 'memory',
    async load() { return mem; },
    async save(state) { mem = state; },
  };
}

function fileStore() {
  return {
    kind: 'file',
    async load() {
      try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { return null; }
    },
    async save(state) {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(state));
      fs.renameSync(tmp, FILE);
    },
  };
}

async function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, ssl: url.includes('localhost') ? false : { rejectUnauthorized: false } });
  await pool.query('CREATE TABLE IF NOT EXISTS club_state (id TEXT PRIMARY KEY, json JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  return {
    kind: 'postgres',
    async load() {
      const r = await pool.query('SELECT json FROM club_state WHERE id=$1', ['club']);
      return r.rows[0] ? r.rows[0].json : null;
    },
    async save(state) {
      await pool.query('INSERT INTO club_state (id, json, updated_at) VALUES ($1,$2,now()) ON CONFLICT (id) DO UPDATE SET json=$2, updated_at=now()', ['club', state]);
    },
  };
}

async function openStore() {
  if (process.env.DATABASE_URL) {
    try { return await pgStore(process.env.DATABASE_URL); }
    catch (e) { console.error('club postgres unavailable, falling back:', e.message); }
  }
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.accessSync(path.dirname(FILE), fs.constants.W_OK);
    return fileStore();
  } catch (e) {
    console.error('club file store unavailable, using memory:', e.message);
    return memoryStore();
  }
}

module.exports = { openStore, FILE };
