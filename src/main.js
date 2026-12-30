const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { normalizeConfig, inside, pathKey, outputFiles, previewTree, writeTrees } = require('./tree');
const { samplePreview } = require('./sample');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 850,
    minWidth: 760,
    minHeight: 540,
    autoHideMenuBar: true,
    backgroundColor: '#101215',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.on('did-start-navigation', clearExport);
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(async () => {
  const { default: Store } = await import('electron-store');
  const store = new Store({
    defaults: {
      directories: [], allowed_extensions: [], blocked_paths: [],
      live_monitoring: false, output_directory: '', theme: 'dark',
    },
  });
  ipcMain.handle('get-store-data', () => ({ ...normalizeConfig(store.store), theme: store.get('theme') }));
  ipcMain.handle('set-store-data', (_, data) => {
    store.set({ ...normalizeConfig(data), theme: data.theme === 'light' ? 'light' : 'dark' });
  });
  createWindow();
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});

app.on('window-all-closed', () => {
  clearExport();
  if (process.platform !== 'darwin') app.quit();
});

// A monitoring session belongs to one successful export, never to a loaded preset.
let lastExport;
let session;
let activeWrite;
function stopWatching() {
  if (!session) return;
  clearTimeout(session.timer);
  session.watchers.forEach(watcher => watcher.close());
  session = null;
}

function clearExport() {
  stopWatching();
  lastExport = null;
}

function startWatching(sender) {
  stopWatching();
  if (!lastExport) return false;
  const config = lastExport;
  const ignored = new Set(outputFiles(config).map(pathKey));
  const current = { watchers: [], timer: null };
  session = current;

  function failed(error) {
    if (session !== current) return;
    stopWatching();
    sender.send('monitor-update', error.message);
  }

  function schedule() {
    clearTimeout(current.timer);
    current.timer = setTimeout(async () => {
      if (session !== current) return;
      if (activeWrite) return schedule();
      activeWrite = writeTrees(config, temp => {
        ignored.add(pathKey(temp));
        setTimeout(() => ignored.delete(pathKey(temp)), 10000).unref();
      });
      try {
        await activeWrite;
        if (session === current) sender.send('monitor-update', null);
      } catch (error) {
        failed(error);
      } finally {
        activeWrite = null;
      }
    }, 550);
  }

  try {
    for (const dir of config.directories) {
      const watcher = fs.watch(dir, { recursive: true }, (_, name) => {
        if (!name || session !== current) return;
        const file = path.join(dir, name);
        if (!ignored.has(pathKey(file))) schedule();
      });
      watcher.on('error', failed);
      current.watchers.push(watcher);
    }
  } catch (error) {
    stopWatching();
    throw error;
  }
  return true;
}

ipcMain.handle('start-watching', event => startWatching(event.sender));
ipcMain.on('stop-watching', stopWatching);
ipcMain.on('clear-export', clearExport);
ipcMain.on('reveal-tree', () => {
  if (lastExport) shell.showItemInFolder(outputFiles(lastExport)[0]);
});
ipcMain.handle('preview-tree', (_, input) => {
  const config = normalizeConfig(input);
  return config.directories.length ? previewTree(config) : samplePreview(config);
});

ipcMain.handle('generate-tree', async (event, input) => {
  const config = normalizeConfig(input);
  const existing = outputFiles(config).filter(file => fs.existsSync(file));
  if (existing.length) {
    const { response } = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
      type: 'question',
      message: 'Replace existing tree files?',
      detail: existing.join('\n'),
      buttons: ['Replace', 'Cancel'],
      cancelId: 1,
      defaultId: 1,
    });
    if (response !== 0) return false;
  }
  clearExport();
  if (activeWrite) await activeWrite;
  activeWrite = writeTrees(config);
  try {
    await activeWrite;
    lastExport = config;
    return true;
  } finally {
    activeWrite = null;
  }
});

ipcMain.handle('choose-paths', async (event, type) => {
  const output = type === 'output';
  const properties = output ? ['openDirectory', 'createDirectory'] :
    [type === 'files' ? 'openFile' : 'openDirectory', 'multiSelections'];
  const { filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    properties,
    title: output ? 'Choose output folder' : type === 'files' ? 'Choose files' : 'Choose folders',
  });
  return filePaths;
});

ipcMain.handle('validate-paths', async (_, paths, roots) => {
  const choices = await Promise.all(paths.map(async item => {
    if (!item) return null;
    const file = path.resolve(item);
    if (roots) return roots.some(dir => inside(dir, file)) ? file : null;
    const stat = await fs.promises.stat(file).catch(() => null);
    return stat?.isDirectory() ? file : null;
  }));
  return choices.filter(Boolean);
});

ipcMain.handle('config:save', async (event, config) => {
  const { filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Save configuration',
    defaultPath: 'config.json',
    filters: [{ name: 'JSON files', extensions: ['json'] }],
  });
  if (!filePath) return false;
  await fs.promises.writeFile(filePath, JSON.stringify(normalizeConfig(config), null, 2));
  return true;
});

ipcMain.handle('config:load', async event => {
  const { filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Load configuration',
    filters: [{ name: 'JSON files', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (!filePaths.length) return null;
  const data = await fs.promises.readFile(filePaths[0], 'utf8');
  return normalizeConfig(JSON.parse(data));
});
