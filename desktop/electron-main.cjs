const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');
const http = require('node:http');

const PORT = Number(process.env.PORT || 3000);
let mainWindow = null;

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          retry();
        }
      });
      req.on('error', retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for DOT MIND local kernel.'));
        return;
      }
      setTimeout(check, 250);
    };
    check();
  });
}

function startLocalKernel() {
  const appRoot = app.getAppPath();
  const userDataDir = process.env.DOTMIND_DATA_DIR || path.join(app.getPath('userData'), 'data');
  const serverBundle = path.join(appRoot, 'dist', 'server.cjs');

  process.env.DOTMIND_APP_ROOT = appRoot;
  process.env.DOTMIND_DESKTOP = '1';
  process.env.DOTMIND_DATA_DIR = userDataDir;
  process.env.DOTMIND_CONFIG_DIR = userDataDir;
  process.env.NODE_ENV = 'production';
  process.env.PORT = String(PORT);
  require(serverBundle);
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#050505',
    title: 'DOT MIND',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await waitForServer(`http://127.0.0.1:${PORT}/api/health`);
  await mainWindow.loadURL(`http://127.0.0.1:${PORT}`);
}

app.whenReady().then(async () => {
  try {
    startLocalKernel();
    await createWindow();
  } catch (err) {
    console.error(err);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
