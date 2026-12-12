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
  const portableDataDir = path.join(portableDir, 'AlbumCraft-Data');
  try {
    fs.mkdirSync(portableDataDir, { recursive: true });
    fs.accessSync(portableDataDir, fs.constants.W_OK);
    app.setPath('userData', portableDataDir);
  } catch {
    // Fall back to default OS userData if the executable directory is read-only
  }
}

const distDir = path.resolve(__dirname, '..', 'dist');

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'AlbumCraft',
    backgroundColor: '#141518',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadURL('app://albumcraft/index.html');
}

app.whenReady().then(() => {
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

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
