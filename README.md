# Tricity Hold'em

Multiplayer **play-money** No-Limit Texas Hold'em for Tricity Mitsubishi events. No real money, no buy-in.

- Host screen (TV/projector): `/host/holdem` (the old `/host` link redirects there) — sign in with the host PIN (Render env var `HOST_PIN`), pick blind-level length and optional turn timer, show the join URL / PIN / QR code, then deal.
- Players (phones): `/play` or `/play/j/<PIN>` (the old `/` and `/j/<PIN>` links redirect there) — enter the PIN and a nickname.
- Up to 20 players, 120 chips each per game. Blinds 1/2, 2/4, 5/10, 10/20, 20/40, 50/100, 100/200, 200/400, 500/1000…; levels rise on a timer (default 10 min) or via the host's "Next blind level" button and apply from the next hand.
- Server-authoritative engine (`engine.js`) with crypto shuffle, side pots, split pots, heads-up rules, min-raise / incomplete all-in rules.

```
npm install
npm test                      # engine unit tests
node server.js                # http://localhost:3460
PWF=data/host_password.txt node test/e2e.js http://localhost:3460   # multi-client end-to-end run
```
Games live in memory only; a server restart (Render free plan sleep/redeploy) ends any table in progress.

## Buy-in tracker (optional)
The app only tracks buy-ins. It never moves or checks money.
- Host: tick **Buy-in** on the create screen, or use the lobby **Edit** button. Enter an amount in CAD (default $5) and your e-Transfer email.
- Players see the amount and the email (with a Copy button) after they join. They send an Interac e-Transfer from their bank app, then tap **I've sent it**. The status goes to Pending, and they can undo it.
- The host taps **Confirm** (or Undo) or ✕ to remove a player. **Start stays locked until every player is confirmed or removed.**
- Pot = amount × confirmed players. Final standings show "Pot: $X — pay to <winner>". Play again keeps the settings and resets every player to Not paid.
- The email is only sent to the host screen and to players who have joined this game.
- Test: `node test/buyin.js <url>`

## Computer players
- In the lobby, the host taps **+ Easy**, **+ Medium** or **+ Hard** to add a computer player (up to 5 per game; they count toward the 20 seats). Remove one with ✕.
- Names start with the skill letter: E for Easy (Eddie, Ella…), M for Medium (Max, Mia…), H for Hard (Hank, Holly…). Names never repeat. A 🤖 badge shows the level on the TV and on phones.
- Easy is loose and passive and makes mistakes. Medium plays by hand strength, draws and pot odds. Hard uses position-aware preflop ranges, Monte Carlo equity, pot odds, value bets, semi-bluffs, bluffs and push/fold when short-stacked.
- Bots get only their own cards plus public table info, act through the same legal-action rules, take about 1–3 s per move, and stop on Pause or End game.
- Buy-in: bots never pay and never collect. The pot goes to the best-placed **human** (chips, then who was knocked out last). If a bot wins, the line says so.
- Tests: `node --test test/bots.test.js` (engine sim incl. Hard vs Easy), `node test/sim.js 200` (win-rate table), `node test/bots.js <url>` (browser), `node test/botserver.js <url>` (fast server run: start the server with BOT_MS=20 SHOWDOWN_MS=150 FOLDWIN_MS=100).

## Seat recovery
- The phone stores its seat token. It re-sends it on every reconnect, on wake-up (visibility, pageshow, online, focus) and in a heartbeat every 10 s (`seat:check`).
- If an action comes back with "Not in a game" (code `rebind`), the phone rejoins with its token and retries the action once. If no answer comes, it reconnects and retries once.
- If that still fails, the phone shows a **Rejoin my seat** screen: enter the PIN and your name. This only works while that seat is away, unless the host has allowed it. If another screen takes the seat, the old screen shows **Use this screen** instead of a dead error.
- Host: tap any player's seat, then **Let <name> rejoin**. This shows a one-time QR code and link (valid 15 min) and allows a name rejoin for 15 min.
- An away player keeps their seat and chips. Their turns are auto-checked or folded after the turn timer, or after 30 s when the timer is off. After 2 missed turns in a row it's 5 s.
- Test: `node test/recover.js <url>` (fast local server: `BOT_MS=300 AWAY_MS=4000 AWAY_FAST_MS=1000`).

## Tricity Craps (`/craps`)
Multiplayer play-money craps on the same server (socket namespace `/craps`, same host PIN).
- Player phones: `/craps` or `/craps/j/<PIN>` · Host (TV/iPad): `/host/craps` (the old `/craps/host` link redirects there) · Home-screen icons: `/craps/icons`
- Up to 20 seats (people + computer players: Beginner, Regular, Pro, High Roller). People can join mid-game.
- Bets: Pass/Don't Pass, Come/Don't Come, odds (2x, 3-4-5x, 5x, 10x), Place 4-10, Field (2 pays double, 12 triple), Hardways, Any 7, Any Craps, 2, 3, 11, 12, Horn. Place/Hard/Come odds are off on the come-out.
- Host toggles: buy-in tracking, odds stats (house edge, point odds, roll history, hot/cold, dice chart), tips. Players can also switch tips on their own phone.
- The server picks the dice (crypto RNG); every screen replays the same physical throw (three.js + cannon-es), relabelled to land on the server's numbers.
- Code: `craps/engine.js` (rules + payouts), `craps/bots.js`, `craps/server.js`, `public/craps/*`. Sounds: `public/craps/sfx/CREDITS.md` (CC0 + synthesized).
- Tests: `node --test test/craps-engine.test.js` (payouts + house-edge simulation, `CRAPS_SIM_ROLLS`), `node test/craps-e2e.js <url>` (needs `TEST_HOOKS=1`), `node test/craps-load.js <url>` (20 seats; run the server with `CRAPS_ROLL_MS=600 CRAPS_REVEAL_MS=150 CRAPS_BOT_MS=50 TEST_HOOKS=1`), `node test/craps-landscape.js <url>`.
- Icons: `node tools/make-craps-icons.js`.

## TriCity Club (`/club`)
Luxury nightclub host and guest platform. Casino and Hold'em routes are unchanged. A dedicated Render service `tricity-club` sets `APP_MODE=club` so `/` opens the club entrance; without that variable the club lives at `/club` and `/` still redirects to `/casino`.
- Entrance: `/club` (or `/` in club mode). Host door `/host/club`, guest door `/club/play`.
- Host lobby (host PIN): Karaokee `/host/karaoke`, host-only DeckCraft Pro DJ mixer `/host/dj`, and the ZenPoint-style jukebox `/jukebox` or `/host/jukebox`. Guests can add songs from `/jukebox/remote`. The kiosk uses a MusicCenter layout: 2×6 album-cover tiles, ZenPoint 2×8 golden-amber bars for Artists, Songs, Genres, and Years (decades then individual years), 3D page flips, A–Z jump bar, 3-panel album/artist details, a split Playlist view with create/save/load/edit, split search with an on-screen keyboard, slanted now-playing strip, and a 12-button dock. Saved playlists persist to `data/jukebox-playlists.json` (or memory if the disk is not writable) and the browser caches them so a Render restart can restore the last saved lists.
- Karaokee library: 4 studio multi-track songs (`/club/songs/<id>/instrumental.mp3` + `vocals.mp3` + `lyrics.lrc`), 500 Top North American karaoke titles with YouTube backing tracks, and the original synth demos. Host and guest browsers search by title/artist and filter Studio Tracks, Top 500, genre, Duets, Crowd-Pleasers, and Drive Files.
- Google Drive folder `Karaokee songs` (`GOOGLE_DRIVE_FOLDER_ID`, default `1bDYLrU2vQ7sBy1zT284Uu1xCdUb_fak9`). Host **Sync Drive Folder** lists shared `.mp3` / `.m4a` / `.mp4` / stem packs and streams them through `/api/club/drive-media/:fileId`. If the folder is private, share it as Anyone with the link can view, or use Local Upload.
- `/api/club/youtube-search?q=` resolves an embeddable karaoke video with `YOUTUBE_API_KEY` when set, otherwise a cached YouTube search fallback.
- DeckCraft Pro source lives in `deckcraft-pro/`. Rebuild with `npm run build:dj`. The production bundle is committed at `public/host-dj/` so Render (`npm install --omit=dev` + `node server.js`) can serve `/host/dj`, `/host/dj/worklets/*`, and `/host/dj/manual/*` with no extra deploy-time build tools.
- Guests: `/club/play` or `/k/<PIN>`. Stage lyrics: `/stage`. Guest song requests wait for host approval on `/host/karaoke`. Players get in-app Mic ON / Mic OFF controls after they join.
- Optional env: `HOST_PIN`, `CLOUDFLARE_APP_ID`, `CLOUDFLARE_APP_TOKEN`, `REPLICATE_API_TOKEN`, `YOUTUBE_API_KEY`, `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_DRIVE_API_KEY`, `JUKEBOX_DRIVE_FOLDER_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_SERVICE_ACCOUNT`, `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `GOOGLE_DRIVE_ACCESS_TOKEN`, `MEDIA_BASE_URL`. `DATABASE_URL` is optional and not required on the free plan.
- Heavy club/game media (Gorilla clips, karaoke studio tracks, craps/roulette voice and sfx, Madness art/photos/sfx, training PDFs, finder photos, DeckCraft manual images/videos) is loaded from Supabase Storage. `MEDIA_BASE_URL` defaults to `https://jlyeinkoqfswvzxlrqaj.supabase.co/storage/v1/object/public/app-media/tricity-club`. HTML, CSS, JS, fonts, and lightweight manifests stay on Render. Remaining Render static files use cacheable `Cache-Control` headers; HTML entrypoints stay `no-store`.
- Jukebox music streams from Google Drive folder `Jukebox Music` (`JUKEBOX_DRIVE_FOLDER_ID`, default `12eNUjYXaRVde8MI0l-nAP_8Awv_s6m_E`). Karaoke keeps its own `GOOGLE_DRIVE_FOLDER_ID`. Share the jukebox folder as Anyone with the link can view and set `GOOGLE_DRIVE_API_KEY`. Authenticated Drive API downloads are preferred over anonymous public links: set `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_DRIVE_SERVICE_ACCOUNT`, or OAuth2 refresh credentials `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, and `GOOGLE_DRIVE_REFRESH_TOKEN`. `GOOGLE_DRIVE_ACCESS_TOKEN` is also accepted. Share a private folder with the service account email when using a service account. Audio is proxied at `/api/jukebox/stream/:fileId` with HTTP Range support. The proxy rejects Google Drive HTML quota/error pages and does not cache those failures. Until Drive tracks appear, `/jukebox` runs a labeled demo catalog. Opening `/jukebox` or `/host/jukebox` starts a background Drive scan (no host PIN) and refreshes the library on connected screens without interrupting playback. Settings → Rescan Google Drive still forces a PIN-protected scan.
- The `tricity-club` Render service uses `plan: free`. Session, queue, scores, and singer key memory persist to `data/club-state.json`, or to memory if the disk is not writable. Postgres is used only when `DATABASE_URL` is already set.
- Karaokee scoring is off until the host turns on **Scoring**. Points use the same 10–100 band and leaderboard order as Tricity Casino Team Quiz. Pitch score and 1–5 star crowd votes combine into one award after each song. The host studio, stage display, and guest phones show the live top 5, and **End night** shows the podium and full standings.
