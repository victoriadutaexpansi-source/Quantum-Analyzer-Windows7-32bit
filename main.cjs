const { app, BrowserWindow, ipcMain, screen } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function resolveDistDir() {
  const packaged = path.join(process.resourcesPath, 'dist');
  if (fs.existsSync(packaged)) return packaged;
  return path.resolve(__dirname, '..', 'dist');
}

function startStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safeRel = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(distDir, safeRel === '/' ? 'index.html' : safeRel);

      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      fs.readFile(filePath, (err, content) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(content);
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

let mainWindow = null;
let staticServer = null;

async function createWindow() {
  const distDir = resolveDistDir();
  const started = await startStaticServer(distDir);
  staticServer = started.server;

  const { width: workW, height: workH } = screen.getPrimaryDisplay().workAreaSize;
  const initWidth = Math.max(1024, workW);
  const initHeight = Math.max(600, Math.min(workH, Math.round(initWidth * 0.75)));

  mainWindow = new BrowserWindow({
    width: Math.min(initWidth, workW),
    height: Math.min(initHeight, workH),
    minWidth: Math.min(1024, workW),
    minHeight: Math.min(600, workH),
    center: true,
    show: false,
    title: 'Quantum Analyzer QRMA 999',
    backgroundColor: '#06111a',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.on('resize', () => {
    if (!mainWindow || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
    const [w, h] = mainWindow.getSize();
    const minLandscapeW = Math.round(h * 1.25);
    if (w < minLandscapeW) {
      mainWindow.setSize(Math.min(minLandscapeW, workW), h);
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.loadURL(started.url);

  mainWindow.webContents.on('select-bluetooth-device', (event, deviceList, callback) => {
    event.preventDefault();
    if (deviceList.length > 0) {
      const preferred =
        deviceList.find((d) => /printer|pos|58|xp-|mpt|rpp|bt|thermal/i.test(d.deviceName || '')) ||
        deviceList[0];
      callback(preferred.deviceId);
    } else {
      callback('');
    }
  });

  const ses = mainWindow.webContents.session;
  ses.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'hid' || permission === 'bluetooth') return true;
    return true;
  });
  ses.setDevicePermissionHandler((details) => {
    if (details.deviceType === 'hid') {
      return !details.device || details.device.vendorId === 0x5608;
    }
    return details.deviceType === 'bluetooth';
  });
  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    if (details.deviceList && details.deviceList.length > 0) {
      const qrma =
        details.deviceList.find((d) => d.vendorId === 0x5608 && d.productId === 0x0808) ||
        details.deviceList.find((d) => d.vendorId === 0x5608) ||
        details.deviceList[0];
      callback(qrma.deviceId);
    } else {
      callback('');
    }
  });

  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.key === 'F11' && input.type === 'keyDown') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (input.key === 'Escape' && input.type === 'keyDown' && mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('window:close', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.handle('window:toggleFullscreen', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

ipcMain.handle('window:isFullscreen', () => {
  return mainWindow ? mainWindow.isFullScreen() : false;
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
