import { app, BrowserWindow, desktopCapturer, Menu, session, shell, systemPreferences } from 'electron';
import path from 'node:path';

const WEB_URL = process.env.ELMS_WEB_URL ?? 'http://localhost:3000';
/** Same as DESKTOP_USER_AGENT_MARK in @obgyn/types (the API recognises the app by it). */
const DESKTOP_USER_AGENT_MARK = 'GIFSDesktop/';
const webOrigin = new URL(WEB_URL).origin;
const isDev = !app.isPackaged;

/** Live classroom pages (/<locale>/live/<id>), where the in-page Zoom meeting runs. */
const LIVE_PATH = /^\/[a-z]{2}(?:-[A-Za-z]{2,4})?\/live\/[^/]+/;

function isLiveClassroom(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.origin === webOrigin && LIVE_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}

/** macOS asks the user once per device; elsewhere the OS grants access to desktop apps. */
async function osAllowsMedia(types: string[]): Promise<boolean> {
  if (process.platform !== 'darwin') return true;
  const wanted = [...new Set(types)].map((t) => (t === 'video' ? 'camera' : 'microphone') as 'camera' | 'microphone');
  const answers = await Promise.all(wanted.map((kind) => systemPreferences.askForMediaAccess(kind)));
  return answers.every(Boolean);
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    title: 'GIFS e-LMS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: isDev,
    },
  });

  // CLAUDE.md rule 4: block screenshots/recording of the whole window.
  // macOS: excluded from capture. Windows 10 2004+: WDA_EXCLUDEFROMCAPTURE.
  // Linux has no equivalent; the watermark is the only protection there.
  win.setContentProtection(true);

  // Keep the app on our origin; anything else opens in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== webOrigin) {
      event.preventDefault();
      if (url.startsWith('https://')) void shell.openExternal(url);
    }
  });

  // Tells the LMS this is the desktop app (content protection on), where learners may watch
  // live classes; the website can't block screen capture, so it doesn't get them.
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} ${DESKTOP_USER_AGENT_MARK}${app.getVersion()}`);

  void win.loadURL(WEB_URL);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(() => {
    if (!isDev) Menu.setApplicationMenu(null);

    // Deny camera, mic, screen capture, etc. everywhere except where they are needed:
    // fullscreen (video player) anywhere on our site; camera and microphone only in a live
    // classroom (Zoom meeting or webinar inside the page).
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (permission === 'fullscreen') return callback(true);
      if (permission === 'media' && isLiveClassroom(details.requestingUrl ?? wc.getURL())) {
        const types = 'mediaTypes' in details && details.mediaTypes ? details.mediaTypes : [];
        if (types.some((t) => t !== 'audio' && t !== 'video')) return callback(false);
        void osAllowsMedia(types).then(callback, () => callback(false));
        return;
      }
      callback(false);
    });
    // Screen sharing (the instructor presenting slides) only from a live classroom: the whole
    // primary screen. Our own window stays black in the share (content protection).
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      if (!isLiveClassroom(request.frame?.url)) return callback({});
      void desktopCapturer
        .getSources({ types: ['screen'] })
        .then(([screen]) => callback(screen ? { video: screen } : {}))
        .catch(() => callback({}));
    });

    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
