const { app, BrowserWindow, Menu, net, protocol, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// Register custom app:// scheme as standard & secure so IndexedDB and root-relative paths work offline
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

// Keep saved albums & imported photos next to the portable .exe when launched as a portable executable
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
if (portableDir) {
  const portableDataDir = path.join(portableDir, 'Albumfold-Data');
  try {
    fs.mkdirSync(portableDataDir, { recursive: true });
    fs.accessSync(portableDataDir, fs.constants.W_OK);
    app.setPath('userData', portableDataDir);
  } catch {
    // Fall back to default OS userData if the executable directory is read-only
  }
}

const distDir = path.resolve(__dirname, '..', 'dist');
const appIconPath = path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const SPLASH_MIN_DURATION_MS = 1800;
const SPLASH_MAX_WAIT_MS = 12000;

function createSplashWindow() {
  const splash = new BrowserWindow({
    width: 520,
    height: 320,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    center: true,
    show: false,
    backgroundColor: '#F6F7F1',
    icon: appIconPath,
    alwaysOnTop: true,
    skipTaskbar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  splash.once('ready-to-show', () => {
    if (!splash.isDestroyed()) {
      splash.show();
    }
  });

  splash.loadFile(path.join(__dirname, 'splash.html'));
  return splash;
}

function createMainWindow(splash) {
  const splashStart = Date.now();
  let revealed = false;

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'Albumfold',
    backgroundColor: '#141518',
    icon: appIconPath,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  const revealMainWindow = () => {
    if (revealed || win.isDestroyed()) return;
    revealed = true;

    const elapsed = Date.now() - splashStart;
    const delay = Math.max(0, SPLASH_MIN_DURATION_MS - elapsed);

    setTimeout(() => {
      if (!win.isDestroyed()) {
        win.show();
        win.focus();
      }
      if (splash && !splash.isDestroyed()) {
        splash.close();
      }
    }, delay);
  };

  win.once('ready-to-show', revealMainWindow);
  win.webContents.once('did-fail-load', revealMainWindow);
  setTimeout(revealMainWindow, SPLASH_MAX_WAIT_MS);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadURL('app://albumfold/index.html');
  return win;
}

app.whenReady().then(() => {
  const splash = createSplashWindow();

  protocol.handle('app', (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname || '/');
    if (relPath === '/' || relPath === '') {
      relPath = 'index.html';
    } else {
      relPath = relPath.replace(/^\/+/, '');
    }

    let filePath = path.resolve(distDir, relPath);
    const indexFallback = path.join(distDir, 'index.html');

    if (!filePath.startsWith(distDir + path.sep) && filePath !== indexFallback) {
      filePath = indexFallback;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = indexFallback;
    }

    return net.fetch(pathToFileURL(filePath).toString());
  });

  createMainWindow(splash);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(null);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
