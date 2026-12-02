#!/usr/bin/env node
// Keeps the portfolio's prototypes in step with the apps' working folders.
// Copies anything that changed, then re-captures that app's card thumbnail.
//   node tools/sync.mjs              sync now (prints what it did)
//   node tools/sync.mjs --background return at once, sync in a detached process (used by the Claude Code hook)
//   node tools/sync.mjs --thumbs     force every thumbnail to be re-captured
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS = path.join(os.homedir(), 'Documents');
const TOOLS = path.join(ROOT, 'tools');
const LOG = path.join(TOOLS, 'sync.log');
const LOCK = path.join(TOOLS, '.sync.lock');
const STATE = path.join(TOOLS, '.sync-state.json');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Source paths are relative to ~/Documents, destinations to the portfolio root.
// Apps that run on Vercel are not copied: the portfolio loads them (and their shots) from the live site.
const APPS = [
  { key: 'calendar', copy: [['calendar-prototype/index.html', 'prototypes/calendar/index.html']],
    page: 'prototypes/calendar/index.html', prep: "localStorage.setItem('calproto.hint','1')" },
  { key: 'workplace', copy: [['workplace-dashboard/index.html', 'prototypes/workplace/index.html']],
    page: 'prototypes/workplace/index.html' },
  { key: 'teaminbox', copy: [
      ['portfolio/public/prototypes/teaminbox-screens', 'prototypes/teaminbox'],
      ['portfolio/public/prototypes/teaminbox', 'prototypes/teaminbox-views'],
      ['portfolio/public/prototypes/teaminbox-upload', 'prototypes/teaminbox-uploads']],
    image: 'prototypes/teaminbox/s/vertical-1.webp' },
  { key: 'ulaa', copy: [], // built directly inside the portfolio
    watch: ['prototypes/ulaa-browser'], page: 'prototypes/ulaa-browser/index.html' },
  { key: 'om', build: { dir: 'om-builder', cmd: ['python3', 'build.py'], inputs: ['app.js', 'styles.css', 'index.html', 'assets', 'build.py'], output: 'om-builder.html' },
    copy: [['om-builder/om-builder.html', 'prototypes/om/index.html']], page: 'prototypes/om/index.html' },
  { key: 'pals', copy: [['animal-pals/prototype', 'prototypes/zoorassic-park']] }, // mobile.html frames zoorassic-park.vercel.app; shots from the app's tools/shots.mjs
  { key: 'farmerfriend', copy: [['All pets/farmer-friend/prototype', 'prototypes/farmer-friend'], ['All pets/farmer-friend/prototype/web.jpg', 'assets/thumbs/web-farmerfriend.jpg']] }, // FarmerFriend (Crops, Organic, Water, Drying; replaced the Water Manager and Solar Dry House cards; livestock moved back to Farm Manager on 2026-11-30). mobile.html frames farmerfriend.vercel.app; shots from the app's tools/shots.mjs; iphone/ from FarmerFriend-iOS/screenshots
  { key: 'farm', copy: [['All pets/farm-manager/prototype/mobile.html', 'prototypes/farm/mobile.html'], ['All pets/farm-manager/prototype/iphone.html', 'prototypes/farm/iphone.html'], ['All pets/farm-manager/prototype/screens.html', 'prototypes/farm/screens.html'], ['All pets/farm-manager/prototype/case-study.html', 'prototypes/farm/case-study.html'], ['All pets/farm-manager/prototype/shots', 'prototypes/farm/shots'], ['All pets/farm-manager/prototype/iphone', 'prototypes/farm/iphone'], ['All pets/farm-manager/prototype/shots/web-today.jpg', 'assets/thumbs/web-farm.jpg']] }, // Farm Manager (Expo app, standalone again since 2026-11-30). Not prototype/app (the Expo demo build): the Web app tab frames farm-manager-lemon.vercel.app
  { key: 'kaadu', copy: [['kaadu/prototype', 'prototypes/kaadu']] }, // mobile.html frames kaadu-plants.vercel.app; shots from the app's tools/shots.mjs
  { key: 'udambu', copy: [['All pets/udambu/prototype', 'prototypes/udambu'], ['All pets/udambu/prototype/web.jpg', 'assets/thumbs/web-udambu.jpg']] }, // Udambu: Explore (plain JS) + Lab (React/R3F, at /lab/). mobile.html frames udambu.vercel.app; shots + web.jpg from the app's tools/shots.mjs; iphone/ from Udambu-iOS/screenshots
  { key: 'kalvi', copy: [['kalvi/prototype', 'prototypes/kalvi']] }, // mobile.html frames kalvi-learn.vercel.app; shots from the app's tools/shots.mjs
  { key: 'stickybar', copy: [['StickyBar/prototype', 'prototypes/stickybar']] }, // native desktop app: screens page + shots only; DMG/EXE/ZIP live on GitHub Releases
  { key: 'mactalk', copy: [['MacTalk/prototype', 'prototypes/mactalk'], ['MacTalk/prototype/shots/desktop.jpg', 'assets/thumbs/web-mactalk.jpg']] }, // native macOS app (~/Documents/MacTalk): screens pages + shots only (tools/make-shots.sh from docs/screens); DMG lives on GitHub Releases
  { key: 'sipbuddy', copy: [['SipBuddy/prototype', 'prototypes/sipbuddy'], ['SipBuddy/prototype/shots/desktop.jpg', 'assets/thumbs/web-sipbuddy.jpg'], ['All pets/sipbuddy-web/prototype', 'prototypes/sipbuddy-web']] }, // native macOS app (~/Documents/SipBuddy): screens page + shots (tools/make-shots.sh), DMG on GitHub Releases; web/Android/iPhone (~/Documents/All pets/sipbuddy-web): mobile.html frames sipbuddy-seven.vercel.app, iphone.html + iphone/ Simulator shots, card shots from the app's tools/shots.mjs
  { key: 'timemachine', copy: [['All pets/time-machine-earth/prototype', 'prototypes/time-machine-earth'], ['All pets/time-machine-earth/shots-desktop/web.jpg', 'assets/thumbs/web-timemachine.jpg']] }, // Time Machine Earth (React/Vite/MapLibre, not Kolam). mobile.html frames time-machine-earth.vercel.app; shots + iphone/ Simulator shots from the app (tools/shots.mjs; iPhone via the TimeMachineEarth-iOS shell)
  { key: 'screenbreak', copy: [['All pets/screen-break/prototype/mobile.html', 'prototypes/screen-break/mobile.html'], ['All pets/screen-break/prototype/iphone.html', 'prototypes/screen-break/iphone.html'], ['All pets/screen-break/prototype/shots', 'prototypes/screen-break/shots'], ['All pets/screen-break/prototype/iphone', 'prototypes/screen-break/iphone'], ['All pets/screen-break/prototype/shots/web.jpg', 'assets/thumbs/web-screenbreak.jpg']] }, // Screen Break (React/Vite/Electron, own look). mobile.html frames screen-break-nine.vercel.app; DMG + APK on GitHub Releases; iphone/ from the ScreenBreak-iOS repo's screenshots/
  { key: 'daybook', copy: [['All pets/personal-ai-dashboard/prototype/mobile.html', 'prototypes/daybook/mobile.html'], ['All pets/personal-ai-dashboard/prototype/iphone.html', 'prototypes/daybook/iphone.html'], ['All pets/personal-ai-dashboard/prototype/shots', 'prototypes/daybook/shots'], ['All pets/personal-ai-dashboard/prototype/iphone', 'prototypes/daybook/iphone'], ['All pets/personal-ai-dashboard/prototype/shots/web.jpg', 'assets/thumbs/web-daybook.jpg']] }, // Daybook (Next.js + Prisma, own look). mobile.html frames daybook-livid-one.vercel.app (demo mode, no database); shots from the app's tools/; iphone/ from the Daybook-iOS repo's screenshots/
  { key: 'clipboard', copy: [['ClipboardHistory/prototype', 'prototypes/clipboard-history']] }, // native macOS app: screens page + shots only (tools/make-shots.sh); DMG lives on GitHub Releases
  { key: 'tycoon', copy: [['All pets/portfolio/tycoon-table/prototype', 'prototypes/tycoon-table']] }, // mobile.html frames tycoon-table.vercel.app; shots from the app's tools/shots.mjs (desktop thumb: tools/web-tycoon.jpg -> assets/thumbs)
  { key: 'keyboard', copy: [['All pets/Practice/kids-keyboard-adventure/prototype/mobile.html', 'prototypes/kids-keyboard/mobile.html']] }, // frames kids-keyboard-adventure.vercel.app; card shots copied by hand from prototype/shots (desktop thumb: tools/web-keyboard.jpg)
  { key: 'kidzzone', copy: [['All pets/kidz-zone/prototype/mobile.html', 'prototypes/kidz-zone/mobile.html'], ['All pets/kidz-zone/prototype/iphone.html', 'prototypes/kidz-zone/iphone.html'], ['All pets/kidz-zone/prototype/shots', 'prototypes/kidz-zone/shots'], ['All pets/kidz-zone/prototype/iphone', 'prototypes/kidz-zone/iphone'], ['All pets/kidz-zone/prototype/web.jpg', 'assets/thumbs/web-kidzzone.jpg']] }, // KidZ Zone (eight kids' apps in one; replaced the Word Wonders, Word Garden, Puzzle Quest, Brain Gym, Map Explorer, Money Master, Virtual Pet Universe and My Supermarket cards). mobile.html frames kidz-zone-mu.vercel.app; shots from the app's tools/shots.mjs; iphone/ from the KidzZone-iOS repo's screenshots/
  { key: 'retroarcade', copy: [['Practice/retro-arcade-studio/prototype', 'prototypes/retro-arcade']] }, // Retro Arcade Studio (native Godot 4.7 Android game, ~/Documents/Practice/retro-arcade-studio): games.html + framework.html + shots/ only (shots from the app's tools/portfolio-shots.py, which converts the test runner's --screens renders); APK lives on GitHub Releases
  { key: 'liveaquarium', copy: [['LiveAquarium/prototype', 'prototypes/liveaquarium'], ['LiveAquarium/prototype/shots/web-reef.jpg', 'assets/thumbs/web-liveaquarium.jpg']] }, // Live Aquarium (Android live wallpaper + web/iPhone, ~/Documents/LiveAquarium): screens page + shots; APK on GitHub Releases; live demo on GitHub Pages
  { key: 'chronoscreen', copy: [['ClockScreenSaver/prototype', 'prototypes/chronoscreen'], ['ClockScreenSaver/prototype/shots/app-styles.jpg', 'assets/thumbs/web-chronoscreen.jpg']] }, // ChronoScreen (Electron + React desktop screensaver, ~/Documents/ClockScreenSaver): screens page + shots only (tools/shots.mjs, headless); DMGs live on GitHub Releases
  { key: 'invito', copy: [['Practice/wedding-invitation/prototype', 'prototypes/invito'], ['Practice/wedding-invitation/prototype/web.jpg', 'assets/thumbs/web-invito.jpg']] }, // Invito (single-file wedding invitation maker, ~/Documents/Practice/wedding-invitation, Vercel project invito-wedding, deployed from that folder; no repo, no APK). mobile.html frames invito-wedding-pearl.vercel.app; shots + web.jpg from the app's tools/shots.mjs (captured from the live site)
  { key: 'whatif', copy: [], watch: ['prototypes/what-if'] }, // What if? (Next.js monorepo, ~/Documents/Practice/what-if, repo tgopinath/what-if, Vercel what-if-ashen-seven, git-connected). The app repo is left untouched, so mobile.html + shots/ + web.jpg live only here (shots: headless Chrome of the live site at 390x844 @1.54x and 1440x900); web.jpg is also assets/thumbs/web-whatif.jpg. APK on GitHub Releases
  { key: 'unknot', copy: [['Practice/unknot/prototype/mobile.html', 'prototypes/unknot/mobile.html'], ['Practice/unknot/prototype/shots', 'prototypes/unknot/shots'], ['Practice/unknot/prototype/web.jpg', 'prototypes/unknot/web.jpg'], ['Practice/unknot/prototype/web.jpg', 'assets/thumbs/web-unknot.jpg']] }, // Unknot (single-file arrow puzzle PWA, ~/Documents/Practice/unknot, repo tgopinath/unknot, Vercel unknot-sandy, git-connected). mobile.html frames the live site; shots + web.jpg from the app's tools/shots.mjs (playwright-core + Chrome, live site). APK (Capacitor shell, ~/Documents/android-wrappers/unknot) on GitHub Releases
  { key: 'fivecards', copy: [['Practice/five-cards-scorekeeper/prototype/mobile.html', 'prototypes/five-cards/mobile.html'], ['Practice/five-cards-scorekeeper/prototype/shots', 'prototypes/five-cards/shots'], ['Practice/five-cards-scorekeeper/prototype/web.jpg', 'prototypes/five-cards/web.jpg'], ['Practice/five-cards-scorekeeper/prototype/web.jpg', 'assets/thumbs/web-fivecards.jpg']] }, // 5 Cards Scorekeeper (Vite + React + TS PWA with its own notebook look, ~/Documents/Practice/five-cards-scorekeeper, repo tgopinath/five-cards-scorekeeper, Vercel five-cards-scorekeeper, git-connected). mobile.html frames five-cards-scorekeeper.vercel.app; shots + web.jpg from the app's tools/shots.mjs (headless Chrome click-through of the live site)
  { key: 'boost', copy: [['Practice/boost/prototype/mobile.html', 'prototypes/boost/mobile.html'], ['Practice/boost/prototype/shots', 'prototypes/boost/shots'], ['Practice/boost/prototype/web.jpg', 'prototypes/boost/web.jpg'], ['Practice/boost/prototype/web.jpg', 'assets/thumbs/web-boost.jpg']] }, // BOOST (pass-left party card game, plain HTML/CSS/ES modules, own look, not Kolam; ~/Documents/Practice/boost, repo tgopinath/boost, Vercel boost-card-game, git-connected). mobile.html frames the live site; shots + web.jpg from the app's tools/shots.mjs (playwright-core + Chrome, live site). APK (Capacitor shell, ~/Documents/Practice/android-wrappers/boost) on GitHub Releases
  { key: 'universe2048', copy: [['Practice/2048-universe/prototype/mobile.html', 'prototypes/2048-universe/mobile.html'], ['Practice/2048-universe/prototype/shots', 'prototypes/2048-universe/shots'], ['Practice/2048-universe/prototype/web.jpg', 'prototypes/2048-universe/web.jpg'], ['Practice/2048-universe/prototype/web.jpg', 'assets/thumbs/web-universe2048.jpg']] }, // 2048 Universe (Next.js 15 static export + Capacitor 8 Android/iOS, own neon look, not Kolam; ~/Documents/Practice/2048-universe, repo tgopinath/2048-universe, Vercel 2048-universe, git-connected). mobile.html frames 2048-universe.vercel.app; shots + web.jpg from the app's tools/shots.mjs (playwright-core + Chrome, live site). APK is the app's own bundled Capacitor build (offline) on GitHub Releases
  { key: 'ridgerush', copy: [['Practice/ridge-rush/prototype/mobile.html', 'prototypes/ridge-rush/mobile.html'], ['Practice/ridge-rush/prototype/shots', 'prototypes/ridge-rush/shots'], ['Practice/ridge-rush/prototype/web.jpg', 'prototypes/ridge-rush/web.jpg'], ['Practice/ridge-rush/prototype/web.jpg', 'assets/thumbs/web-ridgerush.jpg']] }, // Hill Ride, formerly Ridge Rush (Phaser 3 + Matter.js + React hill-climb game, ~/Documents/Practice/ridge-rush monorepo, repo tgopinath/ridge-rush, Vercel ridge-rush-seven, git-connected via root vercel.json). mobile.html is a landscape phone frame around the live site; shots + web.jpg from the app's tools/shots.mjs (playwright-core + Chrome, live site). APK (Capacitor shell, landscape + immersive, ~/Documents/Practice/android-wrappers/ridge-rush with .keep-native) on GitHub Releases
  { key: 'zuis', copy: [['zuis-v2/prototype.html', 'prototypes/zuis/index.html']],
    page: 'prototypes/zuis/index.html', seed: 'zuis-v2/dist-export/zuis-guidelines.html' },
];

const args = new Set(process.argv.slice(2));
const log = (...m) => { const line = `[${new Date().toLocaleString()}] ${m.join(' ')}`; console.log(line); fs.appendFileSync(LOG, line + '\n'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (args.has('--background')) {
  const out = fs.openSync(LOG, 'a');
  spawn(process.execPath, [import.meta.filename, ...[...args].filter((a) => a !== '--background')], { detached: true, stdio: ['ignore', out, out] }).unref();
  process.exit(0);
}

// One sync at a time; a stale lock from a crashed run is ignored after 10 minutes.
try {
  const st = fs.statSync(LOCK);
  if (Date.now() - st.mtimeMs < 600_000) process.exit(0);
} catch {}
fs.writeFileSync(LOCK, String(process.pid));
process.on('exit', () => { try { fs.unlinkSync(LOCK); } catch {} });

const walk = (p) => { // newest mtime under a file or folder
  const st = fs.statSync(p, { throwIfNoEntry: false });
  if (!st) return 0;
  if (!st.isDirectory()) return st.mtimeMs;
  return fs.readdirSync(p).reduce((m, n) => (n.startsWith('.') ? m : Math.max(m, walk(path.join(p, n)))), st.mtimeMs);
};

function copyChanged(src, dst) { // returns number of files copied
  const st = fs.statSync(src, { throwIfNoEntry: false });
  if (!st) { log(`missing source ${src}`); return 0; }
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    return fs.readdirSync(src).filter((n) => !n.startsWith('.')).reduce((c, n) => c + copyChanged(path.join(src, n), path.join(dst, n)), 0);
  }
  const d = fs.statSync(dst, { throwIfNoEntry: false });
  if (d && d.size === st.size && d.mtimeMs >= st.mtimeMs) return 0;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  fs.utimesSync(dst, st.atime, st.mtime);
  return 1;
}

const state = (() => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } })();
const stale = [];

for (const app of APPS) {
  if (app.build) {
    const dir = path.join(DOCS, app.build.dir);
    const newest = Math.max(...app.build.inputs.map((i) => walk(path.join(dir, i))));
    if (newest > walk(path.join(dir, app.build.output))) {
      try { execFileSync(app.build.cmd[0], app.build.cmd.slice(1), { cwd: dir, stdio: 'pipe' }); log(`${app.key}: rebuilt ${app.build.output}`); }
      catch (e) { log(`${app.key}: build failed — ${String(e.stderr || e.message).trim().split('\n').pop()}`); }
    }
  }
  const copied = app.copy.reduce((c, [s, d]) => c + copyChanged(path.join(DOCS, s), path.join(ROOT, d)), 0);
  if (copied) log(`${app.key}: copied ${copied} file(s)`);
  const dests = [...app.copy.map(([, d]) => d), ...(app.watch || [])];
  const newest = Math.max(...dests.map((d) => walk(path.join(ROOT, d))));
  if (args.has('--thumbs') || !state[app.key] || newest > state[app.key]) stale.push([app, newest]);
}

if (stale.length) {
  log(`refreshing thumbnails: ${stale.map(([a]) => a.key).join(', ')}`);
  await captureThumbs(stale.map(([a]) => a));
  for (const [app, newest] of stale) state[app.key] = newest;
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
} else if (!args.has('--background')) {
  log('everything already up to date');
}

// the WebP copies the home page's srcsets point at (assets/r/) follow their originals
try { const out = String(execFileSync('python3', [path.join(TOOLS, 'resp.py')], { cwd: ROOT, stdio: 'pipe' })).trim(); if (!/^0 /.test(out)) log(out); }
catch (e) { log(`webp copies failed — ${String(e.stderr || e.message).trim().split('\n').pop()}`); }

async function captureThumbs(apps) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-thumbs-'));
  const toJpg = (src, key) => execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '--resampleWidth', '760', src, '--out', path.join(ROOT, 'assets/thumbs', `${key}.jpg`)], { stdio: 'pipe' });
  for (const a of apps.filter((a) => a.image)) toJpg(path.join(ROOT, a.image), a.key);
  const pages = apps.filter((a) => a.page);
  if (!pages.length || !fs.existsSync(CHROME)) return;

  const port = 5300 + Math.floor(Math.random() * 400), dbg = port + 1000;
  const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${dbg}`, `--user-data-dir=${tmp}/profile`, 'about:blank'], { stdio: 'ignore' });
  try {
    let ws;
    for (let i = 0; i < 60 && !ws; i++) {
      try { const p = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((t) => t.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch {}
      if (!ws) await sleep(250);
    }
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pending = {};
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; } };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = (expression) => send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    for (const a of pages) {
      try {
        await send('Page.navigate', { url: `http://127.0.0.1:${port}/${a.page}` }); await sleep(3000);
        if (a.prep) { await evaluate(a.prep); await send('Page.reload'); await sleep(3000); }
        if (a.seed) await seedZuis(a, tmp, evaluate);
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        const png = path.join(tmp, `${a.key}.png`);
        fs.writeFileSync(png, Buffer.from(shot.result.data, 'base64'));
        toJpg(png, a.key);
        log(`${a.key}: thumbnail updated`);
      } catch (e) { log(`${a.key}: thumbnail failed — ${e.message}`); }
    }
    ws.close();
  } finally {
    // Chrome keeps writing its profile for a moment after it is told to quit.
    const exited = new Promise((r) => chrome.once('exit', r));
    chrome.kill(); server.kill();
    await Promise.race([exited, sleep(5000)]);
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

// ZUIS opens to an empty library, so load the guidelines deck into it before the screenshot.
async function seedZuis(a, tmp, evaluate) {
  const pdf = path.join(tmp, 'seed.pdf');
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${tmp}/pdf-profile`, '--virtual-time-budget=5000', `--print-to-pdf=${pdf}`, 'file://' + path.join(DOCS, a.seed)], { stdio: 'pipe' });
  const b64 = fs.readFileSync(pdf).toString('base64');
  await evaluate(`(async()=>{const b=Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0));
    const f=new File([b],'Design Unification.pdf',{type:'application/pdf'});
    S.upload=S.upload??{collection:null};stageFiles([f]);await new Promise(r=>setTimeout(r,1200));
    [...document.querySelectorAll('.modal button,[role=dialog] button')].find(x=>x.textContent.trim()==='Add')?.click();
    await new Promise(r=>setTimeout(r,10000));})()`);
}
