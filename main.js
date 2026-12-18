const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { Worker } = require('worker_threads');
const { Readable } = require('stream');
const { execFile } = require('child_process');

const { readPsht } = require('./src/psht/reader');
const { readPly } = require('./src/formats/ply');
const { readSplat } = require('./src/formats/splat');
const { exportFile, writeSpz } = require('./src/formats/export');
const { writeKsplat } = require('./src/formats/ksplat');

const SUPPORTED_EXTENSIONS = ['.psht', '.ply', '.spz', '.splat', '.ksplat'];
const WINDOWS_FILE_TYPES = [
  ['.psht', 'SplatConverter.psht', 'Postshot Project'],
  ['.ply', 'SplatConverter.ply', 'Gaussian Splat PLY'],
  ['.spz', 'SplatConverter.spz', 'Gaussian Splat SPZ'],
  ['.splat', 'SplatConverter.splat', 'Gaussian Splat'],
  ['.ksplat', 'SplatConverter.ksplat', 'Gaussian Splat KSplat'],
];

function findFileArg(argv) {
  const match = (argv || []).slice(1).find((arg) => {
    const value = String(arg).replace(/^"|"$/g, '');
    return SUPPORTED_EXTENSIONS.some((ext) => value.toLowerCase().endsWith(ext));
  });
  return match ? path.resolve(String(match).replace(/^"|"$/g, '')) : null;
}

let mainWindow = null;
let initialFile = findFileArg(process.argv);
let pendingFile = null;

// A file opened through Explorer should reuse the running window instead of
// starting a second copy of the app.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const file = findFileArg(commandLine);
    if (!mainWindow) {
      if (file) initialFile = file;
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (!file) return;
    if (mainWindow.webContents.isLoading()) {
      pendingFile = file;
    } else {
      initialFile = null;
      pendingFile = null;
      mainWindow.webContents.send('app:open-file', file);
    }
  });
}

// Large Postshot projects can exceed the default V8 heap while the splat
// loader builds its intermediate buffers.
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=8192');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'splatfile',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

async function writePreviewSpz(data, sourcePath, mtime, decodeKey = null) {
  const previewDir = path.join(dataDir(), 'preview');
  fs.mkdirSync(previewDir, { recursive: true });
  const key = crypto
    .createHash('sha1')
    .update(`${sourcePath}|${mtime}|${data.positions.length / 3}|${data.meta?.decoder || ''}|p13|${JSON.stringify(decodeKey || {})}`)
    .digest('hex')
    .slice(0, 20);
  const outPath = path.join(previewDir, `${key}.spz`);
  try {
    const st = fs.statSync(outPath);
    if (st.size > 0) return outPath;
  } catch {
    // create it
  }
  const n = data.positions.length / 3;
  await writeSpz(outPath, {
    count: n,
    positions: data.positions,
    scales: data.scales,
    rotations: data.rotations,
    colors: data.colors,
    opacities: data.opacities,
  }, { spzVersion: 2 }, () => {});
  return outPath;
}

function pshtPreviewPaths(sourcePath, mtime, includeSky, useEdits) {
  const key = crypto
    .createHash('sha1')
    .update(`${sourcePath}|${mtime}|psht-preview-v27|${includeSky ? 1 : 0}|${useEdits === false ? 'raw' : 'edited'}`)
    .digest('hex')
    .slice(0, 20);
  const dir = path.join(dataDir(), 'preview');
  return { dir, outPath: path.join(dir, `${key}.ksplat`), metaPath: path.join(dir, `${key}.json`) };
}

// Decode + SPZ packing runs in a worker so the Electron main process (and the
// window's IPC / menus / dialogs) stays responsive while a large project is
// prepared.
function buildPshtPreview(filePath, mtime, includeSky, useEdits, onProgress) {
  const { dir, outPath, metaPath } = pshtPreviewPaths(filePath, mtime, includeSky, useEdits);
  fs.mkdirSync(dir, { recursive: true });
  try {
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 0 && fs.existsSync(metaPath)) {
      return Promise.resolve({ path: outPath, meta: JSON.parse(fs.readFileSync(metaPath, 'utf8')) });
    }
  } catch {
    // regenerate
  }

  return new Promise((resolve, reject) => {
    const workerPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'src', 'psht', 'preview-worker.js')
      : path.join(__dirname, 'src', 'psht', 'preview-worker.js');
    const worker = new Worker(workerPath, {
      workerData: { filePath, outPath, includeSky: !!includeSky, useEdits: useEdits !== false },
    });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try {
        worker.terminate();
      } catch {
        // ignore
      }
      fn(value);
    };
    worker.on('message', (msg) => {
      if (msg.type === 'progress') {
        if (onProgress) onProgress(msg.p, msg.d);
      } else if (msg.type === 'done') {
        try {
          fs.writeFileSync(metaPath, JSON.stringify(msg.meta));
        } catch {
          // ignore
        }
        finish(resolve, { path: outPath, meta: msg.meta });
      } else if (msg.type === 'error') {
        finish(reject, new Error(msg.message));
      }
    });
    worker.on('error', (err) => finish(reject, err));
    worker.on('exit', (code) => {
      if (code !== 0) finish(reject, new Error(`Postshot preview worker exited with code ${code}.`));
    });
  });
}

function isPortable() {
  return !!process.env.PORTABLE_EXECUTABLE_DIR;
}

function dataDir() {
  if (isPortable()) return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'Splat Converter Data');
  if (!app.isPackaged) return path.join(__dirname, 'Splat Converter Data');
  return app.getPath('userData');
}

function exportDir() {
  const dir = path.join(dataDir(), 'exports');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function settingsPath() {
  return path.join(dataDir(), 'settings.json');
}

const defaultSettings = {
  theme: 'system',
  previewSplatLimit: 0,
  defaultExportDir: '',
  postshotPath: 'C:\\Program Files\\Jawset Postshot\\bin\\postshot.exe',
  coordinateSystem: 'y-up',
  rememberCamera: true,
  showGrid: true,
  pshtIncludeSky: false,
};

function readSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    return { ...defaultSettings, ...JSON.parse(raw) };
  } catch {
    return { ...defaultSettings };
  }
}

function writeSettings(s) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function executablePath() {
  // The portable launcher extracts the real Electron executable to a temp
  // directory. Register the outer portable .exe so the association survives
  // after the app exits.
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function regAdd(key, name, value, opts = {}) {
  return new Promise((resolve, reject) => {
    const args = ['add', key, '/f'];
    if (opts.defaultValue) args.push('/ve');
    else if (name) args.push('/v', name);
    else args.push('/ve');
    if (opts.type) args.push('/t', opts.type);
    // An omitted /d creates an empty REG_SZ, which avoids passing an empty
    // argument through CreateProcess.
    if (value !== undefined && value !== '') args.push('/d', value);
    execFile('reg.exe', args, { windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || stdout || err.message).trim()));
      else resolve(stdout);
    });
  });
}

async function registerFileAssociations() {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Windows file associations are only available on Windows.' };
  }
  if (!app.isPackaged) {
    return { ok: false, error: 'File association registration is available in the packaged app.' };
  }
  const exe = executablePath();
  const exeName = path.basename(exe);
  const command = `"${exe}" "%1"`;
  const icon = `"${exe}",0`;
  const appKey = `HKCU\\Software\\Classes\\Applications\\${exeName}`;

  await regAdd(appKey, 'FriendlyAppName', 'Splat Converter');
  await regAdd(`${appKey}\\DefaultIcon`, null, icon, { defaultValue: true });
  await regAdd(`${appKey}\\shell\\open\\command`, null, command, { defaultValue: true });

  for (const [ext, progId, label] of WINDOWS_FILE_TYPES) {
    await regAdd(`${appKey}\\SupportedTypes`, ext, '');
    await regAdd(`HKCU\\Software\\Classes\\${progId}`, null, label, { defaultValue: true });
    await regAdd(`HKCU\\Software\\Classes\\${progId}\\DefaultIcon`, null, icon, { defaultValue: true });
    await regAdd(`HKCU\\Software\\Classes\\${progId}\\Application`, 'ApplicationName', 'Splat Converter');
    await regAdd(`HKCU\\Software\\Classes\\${progId}\\Application`, 'ApplicationIcon', icon);
    await regAdd(`HKCU\\Software\\Classes\\${progId}\\shell\\open\\command`, null, command, { defaultValue: true });
    await regAdd(`HKCU\\Software\\Classes\\${ext}\\OpenWithProgids`, progId, '');
  }

  try {
    await regAdd('HKCU\\Software\\Splat Converter', 'ExePath', exe);
  } catch {
    // The association entries are what matter.
  }
  return { ok: true, exePath: exe };
}

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    backgroundColor: dark ? '#202020' : '#f3f3f3',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: dark ? '#202020' : '#f3f3f3',
      symbolColor: dark ? '#ffffff' : '#1a1a1a',
      height: 48,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webgl: true,
    },
  });

  mainWindow.webContents.on('console-message', (_event, level, message) => {
    console.log(`[renderer:${level}] ${message}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    try {
      fs.appendFileSync(path.join(dataDir(), 'render-crash.log'), `${new Date().toISOString()} ${JSON.stringify(details)}\n`);
    } catch {
      // ignore
    }
  });
  app.on('child-process-gone', (_event, details) => {
    try {
      fs.appendFileSync(path.join(dataDir(), 'render-crash.log'), `${new Date().toISOString()} child ${JSON.stringify(details)}\n`);
    } catch {
      // ignore
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.webContents.once('did-finish-load', () => {
    // The renderer pulls the startup file with app:getInitialFile once its
    // IPC listeners are registered. Pushing it here can race the listener and
    // silently drop the file. Only a second-instance request that arrived
    // while the window was loading is pushed.
    if (pendingFile) {
      const file = pendingFile;
      pendingFile = null;
      initialFile = null;
      try {
        mainWindow.webContents.send('app:open-file', file);
      } catch {
        // ignore
      }
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => mainWindow.webContents.send('window:state', { maximized: true }));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:state', { maximized: false }));

  // Open external links in the real browser, not inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function updateTitleBarTheme() {
  if (!mainWindow) return;
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow.setTitleBarOverlay({
    color: dark ? '#202020' : '#f3f3f3',
    symbolColor: dark ? '#ffffff' : '#1a1a1a',
    height: 48,
  });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  fs.mkdirSync(dataDir(), { recursive: true });

  protocol.handle('splatfile', async (request) => {
    try {
      const u = new URL(request.url);
      const filePath = u.searchParams.get('p');
      if (!filePath) throw new Error('Missing splat path');
      const stat = await fsp.stat(filePath);
      const range = request.headers.get('range');
      const headers = {
        'Accept-Ranges': 'bytes',
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
      };
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range);
        let start = m ? Number(m[1]) : 0;
        let end = m && m[2] ? Number(m[2]) : stat.size - 1;
        start = Math.max(0, Math.min(start, stat.size - 1));
        end = Math.max(start, Math.min(end, stat.size - 1));
        const stream = fs.createReadStream(filePath, { start, end });
        return new Response(Readable.toWeb(stream), {
          status: 206,
          headers: {
            ...headers,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Content-Length': String(end - start + 1),
          },
        });
      }
      const stream = fs.createReadStream(filePath);
      return new Response(Readable.toWeb(stream), {
        status: 200,
        headers: { ...headers, 'Content-Length': String(stat.size) },
      });
    } catch (err) {
      return new Response(String(err), { status: 400 });
    }
  });

  createWindow();

  // Per-user registration: adds Splat Converter to Explorer's "Open with"
  // menu. Users can still choose "Always use this app" in Windows if they
  // want it as the default.
  if (app.isPackaged && process.platform === 'win32') {
    setTimeout(() => registerFileAssociations().catch(() => {}), 1500);
  }

  nativeTheme.on('updated', () => {
    updateTitleBarTheme();
    if (mainWindow) mainWindow.webContents.send('theme:system', { dark: nativeTheme.shouldUseDarkColors });
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (_e, s) => writeSettings(s));

ipcMain.handle('dialog:open', async (_e, opts = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || 'Open file',
    properties: ['openFile'],
    filters: opts.filters || [
      { name: 'All supported', extensions: ['psht', 'ply', 'spz', 'splat', 'ksplat'] },
      { name: 'Postshot project', extensions: ['psht'] },
      { name: 'Gaussian splat', extensions: ['ply', 'spz', 'splat', 'ksplat'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:save', async (_e, opts = {}) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: opts.title || 'Save file',
    defaultPath: opts.defaultPath,
    filters: opts.filters || [{ name: 'All files', extensions: ['*'] }],
  });
  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle('dialog:chooseFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('file:stat', async (_e, filePath) => {
  try {
    const st = await fsp.stat(filePath);
    return {
      path: filePath,
      name: path.basename(filePath),
      dir: path.dirname(filePath),
      ext: path.extname(filePath).toLowerCase(),
      size: st.size,
      mtime: st.mtimeMs,
    };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('file:openInFolder', async (_e, filePath) => {
  shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle('file:openExternal', async (_e, filePath) => {
  const err = await shell.openPath(filePath);
  return err || null;
});

ipcMain.handle('postshot:detect', async () => {
  const candidates = [
    'C:\\Program Files\\Jawset Postshot\\bin\\postshot.exe',
    'C:\\Program Files\\Jawset Postshot\\bin\\postshot-cli.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const s = readSettings();
  if (s.postshotPath && fs.existsSync(s.postshotPath)) return s.postshotPath;
  return null;
});

ipcMain.handle('postshot:open', async (_e, filePath) => {
  const candidates = [
    readSettings().postshotPath,
    'C:\\Program Files\\Jawset Postshot\\bin\\postshot.exe',
  ].filter(Boolean);
  for (const exePath of candidates) {
    if (fs.existsSync(exePath)) {
      const { spawn } = require('child_process');
      spawn(exePath, [filePath], { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
  }
  return false;
});

// Load a project or splat and return a compact, renderer-friendly payload.
ipcMain.handle('project:load', async (event, filePath, opts = {}) => {
  const send = (stage, progress, detail) => {
    if (!event.sender.isDestroyed()) {
      event.sender.send('project:progress', { stage, progress, detail });
    }
  };

  try {
    const st = await fsp.stat(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const fileInfo = {
      path: filePath,
      name: path.basename(filePath),
      dir: path.dirname(filePath),
      ext,
      size: st.size,
      mtime: st.mtimeMs,
    };

    if (ext === '.psht') {
      const preview = await buildPshtPreview(
        filePath,
        st.mtimeMs,
        true,
        opts.psht?.useEdits !== false,
        (p, d) => send('Reading Postshot project', p, d)
      );
      return {
        kind: 'psht',
        meta: preview.meta,
        previewPath: preview.path,
        previewFormat: 'ksplat',
        splatPath: preview.path,
        file: fileInfo,
      };
    }

    let data;
    if (ext === '.ply') {
      data = await readPly(filePath, { onProgress: (p, d) => send('Reading PLY', p, d) });
    } else if (ext === '.splat') {
      data = await readSplat(filePath, { onProgress: (p, d) => send('Reading SPLAT', p, d) });
    } else if (ext === '.spz' || ext === '.ksplat') {
      return {
        kind: 'external',
        externalFormat: ext.slice(1),
        previewOnly: true,
        splatPath: filePath,
        previewPath: filePath,
        previewFormat: ext.slice(1),
        meta: {
          source: ext.slice(1).toUpperCase(),
          storedCount: 0,
          loadedCount: 0,
          note: `${ext.slice(1).toUpperCase()} is previewed directly by the built-in viewer. Export from this file type is not enabled yet.`,
        },
        file: {
          path: filePath,
          name: path.basename(filePath),
          dir: path.dirname(filePath),
          ext,
          size: st.size,
          mtime: st.mtimeMs,
        },
      };
    } else {
      return {
        error: `Unsupported file type: ${ext}`,
        file: { path: filePath, name: path.basename(filePath), ext, size: st.size },
      };
    }

    send('Preparing preview', 0.98, 'Writing preview cache');
    const previewPath = await writePreviewSpz(data, filePath, st.mtimeMs, opts.psht || null);

    return {
      kind: data.kind,
      experimental: data.experimental,
      cacheFormat: 'spz',
      previewPath,
      previewFormat: 'spz',
      meta: data.meta,
      splatPath: previewPath,
      file: {
        path: filePath,
        name: path.basename(filePath),
        dir: path.dirname(filePath),
        ext,
        size: st.size,
        mtime: st.mtimeMs,
      },
    };
  } catch (err) {
    return { error: err.message || String(err) };
  }
});

ipcMain.handle('project:export', async (event, payload) => {
  const send = (stage, progress, detail) => {
    if (!event.sender.isDestroyed()) {
      event.sender.send('project:progress', { stage, progress, detail });
    }
  };
  try {
    const result = await exportFile(payload, {
      onProgress: (p, d) => send('Exporting', p, d),
    });
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('app:getInitialFile', () => {
  const file = pendingFile || initialFile;
  pendingFile = null;
  initialFile = null;
  return file;
});
ipcMain.handle('app:registerFileAssociations', async () => {
  try {
    return await registerFileAssociations();
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});
ipcMain.handle('app:dataDir', () => dataDir());
ipcMain.handle('app:exportDir', () => exportDir());
ipcMain.handle('app:openDataDir', async () => {
  const err = await shell.openPath(dataDir());
  return err || null;
});
