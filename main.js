const { app, BrowserWindow, ipcMain, dialog, screen, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// 시험용 실행 (2026-12-12 사용자: 고칠 때 띄우는 시험 창이 주 모니터에 떠서 작업을 방해함) — 환경 변수 USAGI_HIDE=1이면
// 화면 밖(보이지 않는 자리)에 포커스를 뺏지 않고 띄움, 작업 표시줄에도 안 나옴. 보통 실행엔 아무 영향 없음
const HIDE = process.env.USAGI_HIDE === '1';
if (HIDE) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');   // 화면 밖이어도 그리기·타이머가 멈추지 않게

const SND = path.join(__dirname, 'assets', 'sounds');
const AUDIO = /\.(mp3|wav|ogg|m4a)$/i;
let win, dragStart = null;
let pinned = true;                                   // 항상 위에 고정 (2026-12-10 사용자: 📌 버튼으로 켜고 끄기)
function setTop() { if (win) win.setAlwaysOnTop(pinned, 'screen-saver'); }
ipcMain.on('set-pin', (e, on) => { pinned = !!on; setTop(); });

function listSounds() {
  try {
    return fs.readdirSync(SND).filter(f => AUDIO.test(f))
      .sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  } catch { return []; }
}
function clampToScreen(b) {
  if (HIDE) return { x: -30000, y: -30000, width: b.width, height: b.height };
  const wa = screen.getDisplayMatching(b).workArea;
  return {
    x: Math.round(Math.min(Math.max(b.x, wa.x), wa.x + wa.width - b.width)),
    y: Math.round(Math.min(Math.max(b.y, wa.y), wa.y + wa.height - b.height)),
    width: b.width, height: b.height
  };
}
function create() {
  win = new BrowserWindow({
    width: 460, height: 240, transparent: true, frame: false,
    ...(HIDE ? { x: -30000, y: -30000, show: false, skipTaskbar: true, focusable: false } : {}),
    alwaysOnTop: true, resizable: false, hasShadow: false,
    // 작업 표시줄·Alt+Tab 아이콘 = 누워 있는 우사기 (2026-12-11 사용자). 파일이 없으면(업데이트로 main.js만 받은 컴퓨터) 기본 아이콘
    ...(fs.existsSync(path.join(__dirname, 'icon.ico')) ? { icon: path.join(__dirname, 'icon.ico') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), ...(HIDE ? { backgroundThrottling: false } : {}) }
  });
  if (HIDE) { win.showInactive(); win.webContents.setAudioMuted(true); }   // 시험용은 소리도 안 나게 (2026-12-12 사용자)
  setTop();
  win.loadFile('index.html');
  // 파일·링크를 창에 끌어다 놓으면 화면이 그 파일로 바뀌던 것 막기 (2026-12-12 출시 전 점검 1번). 같은 화면 새로고침은 그대로
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));   // 새 창도 안 열림
  win.on('close', e => { if (!quitBacked) { e.preventDefault(); app.quit(); } });   // Alt+F4 등으로 닫아도 끌 때 백업을 거치게
}

let tallY = null;   // 화면보다 길게 늘렸을 때(기록 이미지 찍기) 원래 위치 기억 → 줄어들면 제자리로
ipcMain.on('resize', (e, w, h) => {
  if (!win) return;
  const b = win.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  let y = b.y;
  if (h > wa.height) { if (tallY === null) tallY = b.y; }
  else if (tallY !== null) { y = tallY; tallY = null; }
  win.setBounds(clampToScreen({ x: b.x, y, width: w, height: h }));
});
ipcMain.on('drag-start', () => { if (win) dragStart = win.getBounds(); });
ipcMain.on('drag-move', (e, dx, dy) => {
  if (!win || !dragStart) return;
  win.setBounds(clampToScreen({ x: dragStart.x + dx, y: dragStart.y + dy,
    width: dragStart.width, height: dragStart.height }));
});
ipcMain.on('quit', () => app.quit());
ipcMain.handle('sounds', () => listSounds());
const GIF = path.join(__dirname, 'assets', 'gifs');
function listGifs() {
  try {
    return fs.readdirSync(GIF).filter(f => /\.gif$/i.test(f))
      .sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  } catch { return []; }
}
ipcMain.handle('gifs', () => listGifs());
ipcMain.handle('gif', (e, name) => fs.readFileSync(path.join(GIF, path.basename(name))));
ipcMain.handle('delete-sound', (e, name) => {
  try { fs.unlinkSync(path.join(SND, path.basename(name))); } catch {}
  return listSounds();
});
// 효과음 자르기 (2026-12-09 사용자): 원본을 읽어 주고, 자른 소리는 새 wav 파일로 저장(원본은 그대로)
ipcMain.handle('sound-bytes', (e, name) => fs.readFileSync(path.join(SND, path.basename(name))));
ipcMain.handle('save-sound', (e, base, data) => {
  fs.mkdirSync(SND, { recursive: true });
  base = String(base).replace(/[\\/:*?"<>|]/g, '').trim() || '효과음';
  let name = base + ' (자름).wav', n = 2;
  while (fs.existsSync(path.join(SND, name))) name = base + ' (자름' + (n++) + ').wav';
  fs.writeFileSync(path.join(SND, name), Buffer.from(data));
  return { list: listSounds(), name };
});
ipcMain.handle('delete-gif', (e, name) => {
  if (listGifs().length > 1) { try { fs.unlinkSync(path.join(GIF, path.basename(name))); } catch {} }
  return listGifs();
});
ipcMain.handle('add-gif', async () => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'GIF', extensions: ['gif'] }]
  });
  setTop();
  if (!r.canceled) {
    fs.mkdirSync(GIF, { recursive: true });
    for (const f of r.filePaths) fs.copyFileSync(f, path.join(GIF, path.basename(f)));
  }
  return listGifs();
});
ipcMain.handle('add-sound', async () => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '오디오', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }]
  });
  setTop();
  if (!r.canceled) {
    fs.mkdirSync(SND, { recursive: true });
    for (const f of r.filePaths) fs.copyFileSync(f, path.join(SND, path.basename(f)));
  }
  return listSounds();
});


// 백업: 렌더러가 만든 JSON(localStorage 전부)을 파일로. 자동 백업은 문서\우사기 일일계획표 백업 (최근 30개)
const defBakDir = () => path.join(app.getPath('documents'), '우사기 일일계획표 백업');
function bakDir(dir) {                 // 사용자가 고른 폴더 (없거나 못 만들면 기본 폴더)
  if (dir) { try { fs.mkdirSync(dir, { recursive: true }); return dir; } catch {} }
  fs.mkdirSync(defBakDir(), { recursive: true }); return defBakDir();
}
ipcMain.handle('backup-save', async (e, json, name, dir) => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(bakDir(dir), path.basename(name)),
    filters: [{ name: '백업 파일', extensions: ['json'] }]
  });
  setTop();
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, json, 'utf-8');
  return r.filePath;
});
// 자동 백업("우사기 백업 ….json")은 일주일 지나면 지움, 그래도 가장 최근 3개는 남김 (2026-12-10 사용자). 직접 저장한 백업은 안 건드림
const WEEK = 7 * 24 * 3600e3;
function pruneAuto(dir) {
  try {
    const list = fs.readdirSync(dir).filter(x => /^우사기 백업 .*\.json$/.test(x))
      .map(x => { const f = path.join(dir, x); try { return { f, t: fs.statSync(f).mtimeMs }; } catch { return null; } })
      .filter(Boolean).sort((a, b) => b.t - a.t);
    for (const x of list.slice(3)) if (Date.now() - x.t > WEEK) { try { fs.unlinkSync(x.f); } catch {} }
  } catch {}
}
// 끌 때 자동 백업 (2026-12-10 사용자): 창에서 지금 내용을 받아 "우사기 백업 <시각> 종료.json"으로
let quitBacked = false;
async function quitBackup() {
  if (quitBacked || !win || win.isDestroyed()) return;
  quitBacked = true;
  try {
    const [json, want] = await Promise.race([
      win.webContents.executeJavaScript('[backupJSON(), bakDirPref()]'),
      new Promise((_, no) => setTimeout(() => no(new Error('시간 초과')), 3000))]);
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    const name = `우사기 백업 ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())} 종료.json`;
    const dir = bakDir(want);
    fs.writeFileSync(path.join(dir, name), json, 'utf-8');
    pruneAuto(dir);
  } catch (e) { console.error('끌 때 백업 실패', e); }
}
ipcMain.handle('backup-auto', (e, json, name, want) => {
  const dir = bakDir(want);
  const f = path.join(dir, path.basename(name));
  fs.writeFileSync(f, json, 'utf-8');
  pruneAuto(dir);
  return f;
});
ipcMain.handle('backup-load', async (e, dir) => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, {
    defaultPath: bakDir(dir),
    properties: ['openFile'], filters: [{ name: '백업 파일', extensions: ['json', 'txt'] }, { name: '모든 파일', extensions: ['*'] }]   // 2026-12-10: .txt로 이름을 바꿔 옮겨도 불러오게
  });
  setTop();
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf-8');
});
// ☁ 드롭박스 백업 찾기 (2026-12-10 사용자): 드롭박스 앱의 info.json에서 폴더를 읽고, 그 안(2단계 아래까지)의 "우사기 … 백업 ….json"을 최신순으로
function dropboxDirs() {
  const out = [];
  for (const base of [process.env.LOCALAPPDATA, process.env.APPDATA]) {
    if (!base) continue;
    try { const j = JSON.parse(fs.readFileSync(path.join(base, 'Dropbox', 'info.json'), 'utf-8'));
      for (const v of Object.values(j)) if (v && v.path && !out.includes(v.path)) out.push(v.path); } catch {}
  }
  const h = path.join(app.getPath('home'), 'Dropbox');
  if (!out.length && fs.existsSync(h)) out.push(h);
  return out;
}
function scanBak(dir, depth, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const f = path.join(dir, e.name);
    if (e.isFile() && /^우사기.*백업.*\.json$/i.test(e.name)) { try { const st = fs.statSync(f); out.push({ path: f, name: e.name, mtime: st.mtimeMs, size: st.size }); } catch {} }
    else if (e.isDirectory() && depth > 0 && !e.name.startsWith('.')) scanBak(f, depth - 1, out);
  }
}
ipcMain.handle('dropbox-has', () => dropboxDirs().length > 0);   // 드롭박스를 쓰는 컴퓨터인지 (2026-12-12 사용자: 드롭박스 칸은 쓰는 사람만)
// 2026-12-10 사용자: 찾을 폴더를 직접 지정 (dir). 안 정했으면 드롭박스 폴더
const watchRoots = dir => (dir && fs.existsSync(dir)) ? [dir] : dir ? [] : dropboxDirs();
ipcMain.handle('dropbox-find', (e, dir) => {
  const roots = watchRoots(dir), files = [];
  roots.forEach(r => scanBak(r, 2, files));
  files.sort((a, b) => b.mtime - a.mtime);
  return { roots, files: files.slice(0, 30) };
});
ipcMain.handle('dropbox-read', (e, f, dir) => {     // 지정한 폴더(또는 드롭박스) 안 파일만 읽음
  const rp = path.resolve(String(f));
  if (!watchRoots(dir).some(r => rp.toLowerCase().startsWith(path.resolve(r).toLowerCase() + path.sep))) throw new Error('드롭박스 폴더 밖');
  return fs.readFileSync(rp, 'utf-8');
});
// ☁ 할 일 드롭박스로 맞추기 (2026-12-11 사용자): 드롭박스(또는 지정 폴더)\우사기 일일계획표 동기화\todo-sync.json 을 여러 컴퓨터가 같이 씀.
// 합치기는 화면 쪽(index.html tsync)에서. 드롭박스가 만든 충돌 사본(todo-sync (… 충돌 …).json 등)도 같이 읽어서 합친 뒤 지움.
const TS_FILE = 'todo-sync.json', TS_RE = /^todo-sync.*\.json$/i;
function tsFolder(dir) { const r = watchRoots(dir)[0]; if (!r) return null; const f = path.join(r, '우사기 일일계획표 동기화'); try { fs.mkdirSync(f, { recursive: true }); } catch {} return f; }
ipcMain.handle('tsync-read', (e, dir) => {
  const f = tsFolder(dir); if (!f) return null;
  const files = [];
  try { for (const n of fs.readdirSync(f)) if (TS_RE.test(n)) { try { files.push({ name: n, text: fs.readFileSync(path.join(f, n), 'utf-8') }); } catch {} } } catch {}
  return { folder: f, files };
});
ipcMain.handle('tsync-write', (e, dir, text, remove) => {
  const f = tsFolder(dir); if (!f) return false;
  const tmp = path.join(f, '.todo-sync.tmp');
  fs.writeFileSync(tmp, text, 'utf-8'); fs.renameSync(tmp, path.join(f, TS_FILE));
  for (const n of (remove || [])) if (TS_RE.test(n) && n !== TS_FILE) { try { fs.unlinkSync(path.join(f, n)); } catch {} }
  return true;
});
let tsWatcher = null;
ipcMain.handle('tsync-watch', (e, dir, on) => {
  try { tsWatcher && tsWatcher.close(); } catch {} tsWatcher = null;
  if (!on) return null;
  const f = tsFolder(dir); if (!f) return null;
  try { tsWatcher = fs.watch(f, (_ev, n) => { if (n && TS_RE.test(n) && win && !win.isDestroyed()) win.webContents.send('tsync-changed'); }); } catch {}
  return f;
});
ipcMain.handle('backup-dir', (e, dir) => shell.openPath(bakDir(dir)));
ipcMain.handle('backup-where', (e, dir) => bakDir(dir));     // 실제로 쓰일 폴더 경로
ipcMain.handle('backup-pick-dir', async (e, dir) => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, { defaultPath: bakDir(dir), properties: ['openDirectory', 'createDirectory'] });
  setTop();
  return (r.canceled || !r.filePaths[0]) ? null : r.filePaths[0];
});

// 📆 구글 캘린더로 보내기 (2026-12-10 사용자: 폰에서도 일정 보기). 우사기 → 구글 한 방향.
// 사용자가 만든 OAuth "데스크톱 앱" 클라이언트 파일을 골라 두고, 브라우저로 로그인(127.0.0.1 되돌아오기 + PKCE).
// 토큰은 userData\google.json (localStorage가 아니라서 백업 파일·드롭박스엔 안 들어감).
// "우사기 일일계획표" 캘린더를 따로 만들어 거기에만 씀. 우리가 만든 일정(extendedProperties usagi=1)만 고치고 지움.
const crypto = require('crypto'), http = require('http');
const GB = process.env.USAGI_GCAL_BASE || '';               // 시험용 가짜 구글 주소
const G = GB ? { auth: GB + 'auth', token: GB + 'token', api: GB + 'calendar/v3', tasks: GB + 'tasks/v1', revoke: GB + 'revoke' }
  : { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/calendar/v3', tasks: 'https://tasks.googleapis.com/tasks/v1', revoke: 'https://oauth2.googleapis.com/revoke' };
const GFILE = () => path.join(app.getPath('userData'), 'google.json');
const gLoad = () => { try { return JSON.parse(fs.readFileSync(GFILE(), 'utf-8')); } catch { return {}; } };
const gSave = o => fs.writeFileSync(GFILE(), JSON.stringify(o));
let gAccess = null;
async function gPost(url, form) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || ('HTTP ' + r.status));
  return j;
}
const gStatus = () => { const g = gLoad(); return { client: !!g.client, linked: !!g.refresh, email: g.email || '', last: g.last || 0, err: g.err || '', tlast: g.tlast || 0, terr: g.terr || '' }; };
ipcMain.handle('gcal-status', () => gStatus());
ipcMain.handle('gcal-client', async () => {                 // 구글에서 받은 client_secret_….json 고르기
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'OAuth 클라이언트 파일', extensions: ['json'] }] });
  setTop();
  if (r.canceled || !r.filePaths[0]) return gStatus();
  let j; try { j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf-8')); } catch { throw new Error('JSON 파일이 아니에요'); }
  const c = j.installed || j.web;
  if (!c || !c.client_id) throw new Error('구글 OAuth 클라이언트 파일이 아니에요');
  const g = gLoad(); g.client = { id: c.client_id, secret: c.client_secret || '' }; delete g.refresh; delete g.calId; gSave(g); gAccess = null;
  return gStatus();
});
ipcMain.handle('gcal-login', async () => {
  const g = gLoad(); if (!g.client) throw new Error('클라이언트 파일을 먼저 골라 주세요');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(8).toString('hex');
  const server = http.createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const redirect = 'http://127.0.0.1:' + server.address().port;
  const got = new Promise((ok, no) => {
    const to = setTimeout(() => no(new Error('5분이 지나서 취소됐어요')), 300000);
    server.on('request', (req, res) => {
      const u = new URL(req.url, redirect);
      if (u.searchParams.get('state') !== state) { res.writeHead(404); res.end(); return; }
      clearTimeout(to);
      const code = u.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<meta charset="utf-8"><body style="font-family:sans-serif;padding:40px;font-size:18px">' + (code ? '✅ 우사기 일일계획표와 연결됐어요. 이 창은 닫아도 돼요.' : '연결하지 못했어요') + '</body>');
      code ? ok(code) : no(new Error(u.searchParams.get('error') === 'access_denied' ? '로그인을 취소했어요' : (u.searchParams.get('error') || '연결 실패')));
    });
  });
  const url = G.auth + '?' + new URLSearchParams({ client_id: g.client.id, redirect_uri: redirect, response_type: 'code',
    scope: 'openid email https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/tasks', access_type: 'offline', prompt: 'consent',   // tasks = 오늘 할 일 (2026-12-11)
    code_challenge: challenge, code_challenge_method: 'S256', state });
  if (GB) fetch(url).catch(() => {}); else shell.openExternal(url);   // 기본 브라우저에서 로그인
  try {
    const code = await got;
    const t = await gPost(G.token, { code, client_id: g.client.id, client_secret: g.client.secret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier });
    if (!t.refresh_token) throw new Error('구글이 로그인 정보를 주지 않았어요. 다시 해 주세요');
    let email = '';
    try { email = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString()).email || ''; } catch {}
    const g2 = gLoad(); g2.refresh = t.refresh_token; g2.email = email; g2.scope = t.scope || ''; delete g2.err; delete g2.terr; gSave(g2);
    gAccess = { token: t.access_token, exp: Date.now() + ((t.expires_in || 3600) - 60) * 1000 };
    return gStatus();
  } finally { server.close(); if (win && !win.isDestroyed() && !HIDE) { win.show(); win.focus(); } }
});
ipcMain.handle('gcal-logout', async () => {
  const g = gLoad();
  if (g.refresh) fetch(G.revoke + '?token=' + encodeURIComponent(g.refresh), { method: 'POST' }).catch(() => {});
  delete g.refresh; delete g.email; delete g.calId; delete g.err; delete g.taskList; delete g.tseen; delete g.terr; gSave(g); gAccess = null;
  return gStatus();
});
async function gToken() {
  if (gAccess && Date.now() < gAccess.exp) return gAccess.token;
  const g = gLoad(); if (!g.refresh) throw new Error('구글 로그인이 필요해요');
  let t;
  try { t = await gPost(G.token, { client_id: g.client.id, client_secret: g.client.secret, refresh_token: g.refresh, grant_type: 'refresh_token' }); }
  catch (e) { if (/invalid_grant|expired|revoked/i.test(e.message)) { delete g.refresh; g.err = '로그인이 끝났어요. 다시 로그인해 주세요'; gSave(g); throw new Error(g.err); } throw e; }
  gAccess = { token: t.access_token, exp: Date.now() + ((t.expires_in || 3600) - 60) * 1000 };
  return gAccess.token;
}
async function gApi(method, p, body, base) {
  const r = await fetch((base || G.api) + p, { method, headers: { Authorization: 'Bearer ' + await gToken(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
  return j;
}
async function gCal() {                                    // "우사기 일일계획표" 캘린더 (이미 있으면 그것, 없으면 만듦 — 2026-12-10: 노트북에서 로그인해도 같은 캘린더)
  const g = gLoad();
  if (g.calId) { try { await gApi('GET', '/calendars/' + encodeURIComponent(g.calId)); return g.calId; } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } }
  const l = await gApi('GET', '/users/me/calendarList?minAccessRole=owner');
  const f = (l.items || []).find(c => c.summary === '우사기 일일계획표');
  const id = f ? f.id : (await gApi('POST', '/calendars', { summary: '우사기 일일계획표', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul' })).id;
  const g2 = gLoad(); g2.calId = id; delete g2.sent; gSave(g2); return id;
}
// 두 방향 (2026-12-10 사용자: 폰에서 고치면 컴퓨터도). sent[블록 id] = {eid, h(마지막으로 맞춘 내용), up(그때 구글 updated)}
//  · 구글 쪽이 그 뒤에 바뀌었고 이쪽은 안 바뀜 → 가져옴(pulls) · 이쪽이 바뀜 → 보냄(둘 다 바뀌면 이쪽이 이김)
//  · 이쪽에만 있고 보낸 적 있음 → 폰에서 지웠거나 옮김(하나 확인) · 구글에만 있고 보낸 적 있음 → 이쪽에서 지움 → 구글도 지움
//  · 구글에만 있고 처음 봄(폰에서 새로 만듦·다른 컴퓨터가 만듦) → 가져와서 새 일정
const gH = ev => crypto.createHash('sha1').update(JSON.stringify([ev.summary, ev.description || '', +new Date(ev.start), +new Date(ev.end), ev.colorId || '', !!ev.remind])).digest('base64');
const gSame = (it, ev) => (it.summary || '') === ev.summary && (it.description || '') === (ev.description || '')
  && +new Date(it.start.dateTime) === +new Date(ev.start) && +new Date(it.end.dateTime) === +new Date(ev.end)
  && (it.colorId || '') === (ev.colorId || '');      // 폰에서 색만 바꿔도 가져옴 (2026-12-10 사용자)
const gOut = it => ({ summary: it.summary || '', description: it.description || '', start: it.start.dateTime, end: it.end.dateTime, colorId: it.colorId || '' });
const gUp = it => +new Date(it.updated || 0);
async function gSync(evs, min, max) {
  const cal = encodeURIComponent(await gCal()), remote = {}, fresh = [];
  let pt = '';
  do {
    const q = new URLSearchParams({ timeMin: min, timeMax: max, maxResults: '2500', singleEvents: 'true' });
    if (pt) q.set('pageToken', pt);
    const j = await gApi('GET', '/calendars/' + cal + '/events?' + q);
    for (const it of (j.items || [])) {
      if (it.status === 'cancelled' || !it.start || !it.start.dateTime) continue;     // 하루 종일 일정은 안 다룸
      const id = it.extendedProperties && it.extendedProperties.private && it.extendedProperties.private.usagiId;
      if (id) (remote[id] = remote[id] || []).push(it); else fresh.push(it);
    }
    pt = j.nextPageToken || '';
  } while (pt);
  const g0 = gLoad(), sent = g0.sent || {}, pulls = [], prevSync = g0.last || 0;   // prevSync: 기록(sent)이 없을 때 기준 (2026-12-10 사용자: 업데이트 직후 폰에서 고친 게 되돌아감)
  let add = 0, upd = 0, del = 0;
  const bodyOf = ev => {
    const b = { summary: ev.summary, description: ev.description || '', start: { dateTime: ev.start }, end: { dateTime: ev.end },
      extendedProperties: { private: { usagi: '1', usagiId: ev.id } }, reminders: { useDefault: false, overrides: ev.remind ? [{ method: 'popup', minutes: 0 }] : [] } };
    if (ev.colorId) b.colorId = ev.colorId;
    return b;
  };
  const rem = it => (it.reminders && it.reminders.overrides || []).length > 0;
  for (const ev of evs) {
    const [E, ...dup] = remote[ev.id] || []; delete remote[ev.id];
    for (const d of dup) { await gApi('DELETE', '/calendars/' + cal + '/events/' + d.id); del++; }
    const S = sent[ev.id], h = gH(ev);
    if (E) {
      // 기록이 없으면(처음·업데이트 직후) 지난번 보낸 때보다 구글 쪽이 새로우면 폰에서 고친 것으로 보고 가져옴
      const rCh = S ? gUp(E) > S.up + 1000 : gUp(E) > prevSync + 1000, lCh = S ? h !== S.h : !rCh;
      if (rCh && !lCh) { if (!gSame(E, ev)) pulls.push({ id: ev.id, ...gOut(E) }); sent[ev.id] = { eid: E.id, h, up: gUp(E) }; }
      else if (!gSame(E, ev) || (E.colorId || '') !== (ev.colorId || '') || rem(E) !== !!ev.remind) {
        const r = await gApi('PATCH', '/calendars/' + cal + '/events/' + E.id, bodyOf(ev)); upd++; sent[ev.id] = { eid: E.id, h, up: gUp(r) };
      } else sent[ev.id] = { eid: E.id, h, up: gUp(E) };
    } else if (S) {                                        // 보낸 적 있는데 없음 → 폰에서 지웠거나 범위 밖으로 옮김
      let it = null;
      try { it = await gApi('GET', '/calendars/' + cal + '/events/' + S.eid); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
      if (!it || it.status === 'cancelled') { pulls.push({ id: ev.id, del: true }); delete sent[ev.id]; }
      else if (it.start && it.start.dateTime) { pulls.push({ id: ev.id, ...gOut(it) }); sent[ev.id] = { eid: it.id, h, up: gUp(it) }; }
    } else {
      const r = await gApi('POST', '/calendars/' + cal + '/events', bodyOf(ev)); add++; sent[ev.id] = { eid: r.id, h, up: gUp(r) };
    }
  }
  for (const [id, l] of Object.entries(remote)) for (const E of l) {
    if (sent[id]) { await gApi('DELETE', '/calendars/' + cal + '/events/' + E.id); del++; delete sent[id]; }   // 이쪽에서 지운 일정
    else { pulls.push({ id, isNew: true, ...gOut(E) }); sent[id] = { eid: E.id, h: '', up: gUp(E) }; }       // 다른 컴퓨터가 만든 일정
  }
  for (const E of fresh) {                                 // 폰에서 새로 만든 일정 → 우사기 표시를 붙이고 가져옴
    const id = 'g' + crypto.createHash('sha1').update(E.id).digest('hex').slice(0, 12);
    const r = await gApi('PATCH', '/calendars/' + cal + '/events/' + E.id, { extendedProperties: { private: { usagi: '1', usagiId: id } } });
    pulls.push({ id, isNew: true, ...gOut(E) }); sent[id] = { eid: E.id, h: '', up: gUp(r) };
  }
  const g = gLoad(); g.sent = sent; g.last = Date.now(); delete g.err; gSave(g);
  return { add, upd, del, last: g.last, pulls };
}
let gChain = Promise.resolve();
ipcMain.handle('gcal-reset-sent', () => { const p = gChain.then(() => { const g = gLoad(); delete g.sent; gSave(g); }); gChain = p.catch(() => {}); return p; });   // 구글 일정으로 맞추기: 이 컴퓨터가 보낸 기록을 잊음
ipcMain.handle('gcal-sync', (e, evs, min, max) => {
  const p = gChain.then(() => gSync(evs, min, max)).catch(err => { const g = gLoad(); g.err = err.message; gSave(g); throw err; });
  gChain = p.catch(() => {});
  return p;
});

// 📌 하루 종일 일정 (2026-12-12 사용자: 구글 캘린더에 "오늘 꼭 마칠 일·약속"을 하루 종일로 적어 둠 → 우사기에서도 보고·만들고·고치기)
//   읽기 = 구글 캘린더 목록에서 켜 둔(selected) 캘린더 전부의 하루 종일 일정(공휴일 포함). 만들기 = 기본 캘린더(primary). 고치기·지우기 = 그 일정의 캘린더(쓰기 권한 있을 때만)
async function gAllday(min, max) {
  const lt = d => new Date(d + 'T00:00:00').toISOString();
  const l = await gApi('GET', '/users/me/calendarList');
  const cals = (l.items || []).filter(c => c.selected !== false && !c.hidden && !c.deleted);
  const list = [];
  for (const c of cals) {
    let tok = '';
    for (let n = 0; n < 10; n++) {
      let r;
      try { r = await gApi('GET', '/calendars/' + encodeURIComponent(c.id) + '/events?singleEvents=true&maxResults=2500&timeMin=' + encodeURIComponent(lt(min)) + '&timeMax=' + encodeURIComponent(lt(max)) + (tok ? '&pageToken=' + encodeURIComponent(tok) : '')); }
      catch (e) { if (e.status === 403 || e.status === 404) break; throw e; }
      (r.items || []).forEach(e => { if (e.status === 'cancelled' || !e.start || !e.start.date) return;
        list.push({ cal: c.id, id: e.id, title: e.summary || '(제목 없음)', start: e.start.date, end: (e.end && e.end.date) || e.start.date, colorId: e.colorId || '', desc: e.description || '', rec: !!e.recurringEventId }); });
      if (!(tok = r.nextPageToken)) break;
    }
  }
  const uc = gLoad().calId;
  return { list, cals: cals.map(c => ({ id: c.id, name: c.summaryOverride || c.summary || '', color: c.backgroundColor || '', primary: !!c.primary, usagi: c.id === uc, writable: c.accessRole === 'owner' || c.accessRole === 'writer' })) };
}
function gChained(f) { const p = gChain.then(f); gChain = p.catch(() => {}); return p; }
ipcMain.handle('gcal-allday', (e, min, max) => gChained(() => gAllday(min, max)));
ipcMain.handle('gcal-allday-save', (e, ev) => gChained(async () => {
  const body = { summary: ev.title || '', description: ev.desc || '', start: { date: ev.start }, end: { date: ev.end }, colorId: ev.colorId || null };
  const cal = encodeURIComponent(ev.cal || 'primary');
  const r = ev.id ? await gApi('PATCH', '/calendars/' + cal + '/events/' + encodeURIComponent(ev.id), body)
                  : await gApi('POST', '/calendars/' + cal + '/events', body);
  return { id: r.id, cal: ev.cal || 'primary' };
}));
ipcMain.handle('gcal-allday-del', (e, cal, id) => gChained(async () => {
  try { await gApi('DELETE', '/calendars/' + encodeURIComponent(cal || 'primary') + '/events/' + encodeURIComponent(id)); } catch (er) { if (er.status !== 404 && er.status !== 410) throw er; }
  return true;
}));

// 📋 구글 Tasks로 오늘 할 일 (2026-12-11 사용자: 폰에서도 오늘 할 일 보고 체크). "우사기 오늘 할 일" 목록 하나.
// 연결은 할 일 쪽에 둠: item.gt = 구글 task id (드롭박스로 다른 컴퓨터에도 감). 구글에서 만든·이쪽이 넣은 할 일의 id = 'g'+해시(task id) → 두 컴퓨터가 같은 id.
// 내용이 다르면 나중에 고친 쪽(구글 updated vs 할 일 u). 오늘 목록에서 빠진 할 일(완료 보관·지난 할 일·지움) → 구글에서도 지움.
// 구글에만 있는(폰에서 새로 만든) 안 끝낸 할 일 → 오늘 할 일로. tseen = 이 컴퓨터가 본 task id (빠진 것인지 새 것인지 가리려고)
const gTid = tid => 'g' + crypto.createHash('sha1').update(String(tid)).digest('hex').slice(0, 12);
const tApi = (m, p, b) => gApi(m, p, b, G.tasks);
async function gTaskList() {
  const g = gLoad();
  if (g.taskList) { try { await tApi('GET', '/users/@me/lists/' + encodeURIComponent(g.taskList)); return g.taskList; } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } }
  const l = await tApi('GET', '/users/@me/lists?maxResults=100');
  const f = (l.items || []).find(x => x.title === '우사기 일일실행목록');
  const id = f ? f.id : (await tApi('POST', '/users/@me/lists', { title: '우사기 일일실행목록' })).id;
  const g2 = gLoad(); g2.taskList = id; g2.tseen = {}; gSave(g2); return id;
}
async function gTaskSync(items, allGt) {
  const L = encodeURIComponent(await gTaskList()), byT = {};
  let pt = '';
  do {
    const q = new URLSearchParams({ maxResults: '100', showCompleted: 'true', showHidden: 'true' }); if (pt) q.set('pageToken', pt);
    const j = await tApi('GET', '/lists/' + L + '/tasks?' + q);
    for (const t of (j.items || [])) if (!t.deleted && !t.parent) byT[t.id] = t;
    pt = j.nextPageToken || '';
  } while (pt);
  const g0 = gLoad(), seen = g0.tseen || {}, ref = new Set(allGt || []), out = { set: [], pulls: [], dels: [], adds: [] };
  const body = it => ({ title: it.text || '', notes: it.note || '', status: it.done ? 'completed' : 'needsAction', ...(it.done ? {} : { completed: null }) });
  const same = (t, it) => (t.title || '') === (it.text || '') && (t.notes || '') === (it.note || '') && (t.status === 'completed') === !!it.done;
  for (const it of items) {
    const T = it.gt && byT[it.gt];
    if (T) {
      delete byT[it.gt]; seen[it.gt] = 1;
      if (!same(T, it)) {
        if (+new Date(T.updated || 0) > (it.u || 0)) out.pulls.push({ id: it.id, text: T.title || '', note: T.notes || '', done: T.status === 'completed' });
        else await tApi('PATCH', '/lists/' + L + '/tasks/' + T.id, body(it));
      }
    } else if (it.gt) {
      // 목록에 없다고 바로 지우지 않음 (2026-12-13 사용자: 새 할 일이 "폰에서 고친 할 일"이라며 사라짐) — 구글 목록은 방금 넣은 task를 잠깐 안 보여 줄 때가 있음.
      // 그 task 하나를 직접 물어봐서 정말 없을 때(404·410·deleted)만 지움
      let T2 = null;
      try { T2 = await tApi('GET', '/lists/' + L + '/tasks/' + encodeURIComponent(it.gt)); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
      if (T2 && !T2.deleted) {
        seen[it.gt] = 1;
        if (!same(T2, it)) {
          if (+new Date(T2.updated || 0) > (it.u || 0)) out.pulls.push({ id: it.id, text: T2.title || '', note: T2.notes || '', done: T2.status === 'completed' });
          else await tApi('PATCH', '/lists/' + L + '/tasks/' + T2.id, body(it));
        }
      } else { out.dels.push(it.id); delete seen[it.gt]; }               // 폰에서 지움
    }
    else {
      // 이름이 같고 아직 아무 할 일과도 안 이어진 task가 있으면 그것과 잇기 (다른 컴퓨터가 방금 넣었거나 폰에서 같은 걸 적은 경우 → 겹치지 않게)
      const tw = Object.values(byT).find(t => !seen[t.id] && !ref.has(t.id) && (t.title || '').trim() === (it.text || '').trim());
      if (tw) { delete byT[tw.id]; seen[tw.id] = 1; out.set.push({ id: it.id, newId: gTid(tw.id), gt: tw.id }); if (!same(tw, it)) await tApi('PATCH', '/lists/' + L + '/tasks/' + tw.id, body(it)); }
      else { const r = await tApi('POST', '/lists/' + L + '/tasks', body(it)); seen[r.id] = 1; out.set.push({ id: it.id, newId: gTid(r.id), gt: r.id }); }
    }
  }
  for (const T of Object.values(byT)) {
    if (ref.has(T.id) || seen[T.id]) { await tApi('DELETE', '/lists/' + L + '/tasks/' + T.id).catch(e => { if (e.status !== 404 && e.status !== 410) throw e; }); delete seen[T.id]; }   // 오늘 목록에서 빠짐
    else if (T.status !== 'completed' && (T.title || '').trim()) { seen[T.id] = 1; out.adds.push({ id: gTid(T.id), gt: T.id, text: T.title.trim(), note: T.notes || '', done: false }); }   // 폰에서 새로 만듦
  }
  const g = gLoad(); g.tseen = seen; g.tlast = Date.now(); delete g.terr; gSave(g);
  return out;
}
ipcMain.handle('gtask-sync', (e, items, allGt) => {
  const p = gChain.then(() => gTaskSync(items, allGt)).catch(err => {
    const g = gLoad(); const m = String(err.message || err);
    g.terr = /insufficient|scope|PERMISSION_DENIED/i.test(m) && !/has not been used|disabled/i.test(m) ? '할 일 권한이 없어요 · [다시 로그인]을 눌러 주세요'
      : /has not been used|disabled|accessNotConfigured/i.test(m) ? '구글 Cloud에서 Tasks API를 켜 주세요' : m;
    gSave(g); throw new Error(g.terr); });
  gChain = p.catch(() => {});
  return p;
});

// 튕겨도 덜 잃게: 저장한 내용(localStorage)을 10초마다 디스크에 씀
app.whenReady().then(() => setInterval(() => { try { session.defaultSession.flushStorageData(); } catch {} }, 10000));
// 저장하면 1초 안에 디스크로 (2026-12-12 출시 전 점검 2번: 강제로 꺼지면 마지막 10초가 사라지던 것). 화면이 저장 뒤 1초 모아서 알림
ipcMain.on('flush-storage', () => { try { session.defaultSession.flushStorageData(); } catch {} });
app.on('before-quit', e => {
  if (!quitBacked && win && !win.isDestroyed()) {          // 먼저 백업하고 다시 끄기
    e.preventDefault();
    quitBackup().finally(() => { try { session.defaultSession.flushStorageData(); } catch {} app.quit(); });
    return;
  }
  try { session.defaultSession.flushStorageData(); } catch {}
});

// 한 번만 켜지게 (2026-12-09: 두 개가 겹쳐 켜져 있으면 알림 소리가 두 번 들림). 또 켜면 있던 창을 앞으로
if (!app.requestSingleInstanceLock()) app.quit();
else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
/* ---------- 업데이트 (2026-12-10 사용자): GitHub 저장소의 version.json을 보고 새 버전이면 코드 파일만 받아서 바꿈 ----------
   저장소 맨 위에 version.json = {"version":"0.3.0", "notes":"바뀐 점", "files":["index.html","main.js","preload.js","package.json"]}
   과 그 파일들이 있어야 함. gif·효과음(assets)과 사용자 데이터(%APPDATA%)는 건드리지 않음.
   UPDATE_REPO가 비어 있으면 업데이트 확인을 안 함 */
const UPDATE_REPO = 'babysuk01-gif/usagi-timer';                          // 예: 'github아이디/usagi-timer'
const RAW = () => process.env.USAGI_UPDATE_BASE || ('https://raw.githubusercontent.com/' + UPDATE_REPO + '/main/');   // USAGI_UPDATE_BASE = 시험용 주소
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function getText(url) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return await r.text();
}
ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('update-check', async () => {
  const cur = app.getVersion();
  if (!UPDATE_REPO && !process.env.USAGI_UPDATE_BASE) return { current: cur, off: true };
  try {
    const v = JSON.parse(await getText(RAW() + 'version.json'));
    return { current: cur, latest: v.version, notes: v.notes || '', has: newer(v.version, cur) };
  } catch (e) { return { current: cur, error: String(e.message || e) }; }
});
ipcMain.handle('update-apply', async () => {
  if (!UPDATE_REPO && !process.env.USAGI_UPDATE_BASE) throw new Error('업데이트 저장소가 없어요');
  const v = JSON.parse(await getText(RAW() + 'version.json'));
  const files = (v.files || []).map(f => path.basename(f)).filter(f => /\.(html|js|json|css)$/i.test(f));
  if (!files.length) throw new Error('받을 파일이 없어요');
  const got = {};
  for (const f of files) {                        // 다 받은 다음에만 바꿈 (중간에 끊기면 아무것도 안 바뀜)
    const t = await getText(RAW() + encodeURIComponent(f));
    if (t.length < 20) throw new Error(f + ' 파일이 비었어요');
    if (/\.json$/i.test(f)) JSON.parse(t);
    if (/\.js$/i.test(f)) new Function(t.replace(/^#!.*/, ''));   // 문법이 깨진 파일이면 멈춤 (require 등은 실행 안 함)
    got[f] = t;
  }
  const bak = path.join(__dirname, '.update-backup', app.getVersion());   // 바꾸기 전 파일은 여기 남겨 둠
  fs.mkdirSync(bak, { recursive: true });
  for (const f of files) { const p = path.join(__dirname, f); if (fs.existsSync(p)) fs.copyFileSync(p, path.join(bak, f)); }
  for (const f of files) fs.writeFileSync(path.join(__dirname, f), got[f], 'utf8');
  try { session.defaultSession.flushStorageData(); } catch {}
  setTimeout(() => { app.relaunch(); app.exit(0); }, 300);             // 새 파일로 다시 켜기
  return { ok: true, version: v.version };
});
app.whenReady().then(create);

// ---------- 코드가 바뀌면 알림 (2026-12-11 사용자: 껐다 켜지 않아도 반영, 공용 템플릿과 같은 방식) ----------
// 이 폴더의 코드 파일이 바뀌면 창에 알림만 보냄. 사용자가 버튼을 눌러야 반영 (저절로 바뀌지 않음)
//   index.html · preload.js → 'reload'(창 새로고침)   main.js · package.json → 'restart'(다시 시작)
// 2026-12-12 사용자: 고치는 중간마다 말고 클로드 일이 다 끝났을 때 한 번만 → 이 프로그램 폴더에 git이 있으면(만드는 컴퓨터) 파일이 바뀐 건 기억만 하고,
//   commit이 생기면(.git/logs/HEAD가 바뀜 = 한 가지 일을 끝낼 때마다 commit함) 그때 알림. git이 없으면(나눠 받은 컴퓨터) 예전처럼 바로.
const CODE_FILES = new Set(['index.html', 'preload.js', 'main.js', 'package.json']);
let codeKind = null, codeTimer = null;
const GIT_DIR = path.resolve(__dirname, '..', '..', '..', '.git');
const gitMode = fs.existsSync(path.join(GIT_DIR, 'logs', 'HEAD'));
const sendCode = () => { if (codeKind && win && !win.isDestroyed()) win.webContents.send('code-changed', codeKind, gitMode); codeKind = null; };   // gitMode = 만드는 컴퓨터 → 화면이 저절로 반영 (2026-12-13 사용자)
app.whenReady().then(() => {
  try {
    fs.watch(__dirname, (_evt, f) => {
      if (!f || !CODE_FILES.has(path.basename(f))) return;
      const k = (f === 'main.js' || f === 'package.json') ? 'restart' : 'reload';
      if (codeKind !== 'restart') codeKind = k;
      if (!gitMode) { clearTimeout(codeTimer); codeTimer = setTimeout(sendCode, 700); }
    });
    if (gitMode) fs.watch(path.join(GIT_DIR, 'logs'), (_evt, f) => {
      if (f !== 'HEAD') return;
      clearTimeout(codeTimer); codeTimer = setTimeout(sendCode, 1500);   // commit이 끝나고 조금 뒤
    });
  } catch (e) { console.warn('code watch unavailable', e); }
});
ipcMain.handle('code-relaunch', async () => {
  try { await quitBackup(); } catch {}
  try { await session.defaultSession.flushStorageData(); } catch {}
  quitBacked = true; app.relaunch(); app.exit(0);
});
app.on('window-all-closed', () => app.quit());
