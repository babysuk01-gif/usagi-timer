const { app, BrowserWindow, ipcMain, dialog, screen, clipboard, ClipboardItem, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const SND = path.join(__dirname, 'assets', 'sounds');
const AUDIO = /\.(mp3|wav|ogg|m4a)$/i;
let win, dragStart = null;

function listSounds() {
  try {
    return fs.readdirSync(SND).filter(f => AUDIO.test(f))
      .sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  } catch { return []; }
}
function clampToScreen(b) {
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
    alwaysOnTop: true, resizable: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile('index.html');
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
  win.setAlwaysOnTop(true, 'screen-saver');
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
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!r.canceled) {
    fs.mkdirSync(SND, { recursive: true });
    for (const f of r.filePaths) fs.copyFileSync(f, path.join(SND, path.basename(f)));
  }
  return listSounds();
});

// 마무리 화면 공유: 화면의 rect 영역을 이미지로 → mode 'copy'면 클립보드에 복사, 'save'면 PNG 파일로 저장
ipcMain.handle('capture', async (e, rect, name, mode) => {
  const img = await win.webContents.capturePage({
    x: Math.floor(rect.x), y: Math.floor(rect.y), width: Math.ceil(rect.width), height: Math.ceil(rect.height)
  });
  if (mode === 'copy') {
    // 이 Electron(45)은 writeImage가 없고, write()가 ClipboardItem 배열만 받는 비동기 방식
    if (clipboard.writeImage) clipboard.writeImage(img);
    else await clipboard.write([new ClipboardItem({ 'image/png': img.toPNG() })]);
    return { copied: true, saved: null };
  }
  const copied = false;
  win.setAlwaysOnTop(false);
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('pictures'), path.basename(name)),
    filters: [{ name: 'PNG 이미지', extensions: ['png'] }]
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (r.canceled || !r.filePath) return { copied, saved: null };
  fs.writeFileSync(r.filePath, img.toPNG());
  return { copied, saved: r.filePath };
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
  win.setAlwaysOnTop(true, 'screen-saver');
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, json, 'utf-8');
  return r.filePath;
});
ipcMain.handle('backup-auto', (e, json, name, want) => {
  const dir = bakDir(want);
  const f = path.join(dir, path.basename(name));
  fs.writeFileSync(f, json, 'utf-8');
  const old = fs.readdirSync(dir).filter(x => /^우사기 백업 .*\.json$/.test(x)).sort();
  for (const x of old.slice(0, Math.max(0, old.length - 30))) { try { fs.unlinkSync(path.join(dir, x)); } catch {} }
  return f;
});
ipcMain.handle('backup-load', async (e, dir) => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, {
    defaultPath: bakDir(dir),
    properties: ['openFile'], filters: [{ name: '백업 파일', extensions: ['json'] }]
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf-8');
});
ipcMain.handle('backup-dir', (e, dir) => shell.openPath(bakDir(dir)));
ipcMain.handle('backup-where', (e, dir) => bakDir(dir));     // 실제로 쓰일 폴더 경로
ipcMain.handle('backup-pick-dir', async (e, dir) => {
  win.setAlwaysOnTop(false);
  const r = await dialog.showOpenDialog(win, { defaultPath: bakDir(dir), properties: ['openDirectory', 'createDirectory'] });
  win.setAlwaysOnTop(true, 'screen-saver');
  return (r.canceled || !r.filePaths[0]) ? null : r.filePaths[0];
});

// 튕겨도 덜 잃게: 저장한 내용(localStorage)을 10초마다 디스크에 씀
app.whenReady().then(() => setInterval(() => { try { session.defaultSession.flushStorageData(); } catch {} }, 10000));
app.on('before-quit', () => { try { session.defaultSession.flushStorageData(); } catch {} });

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
app.on('window-all-closed', () => app.quit());
