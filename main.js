const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const AUDIO_EXTENSIONS = new Set([
  '.flac', '.wav', '.alac', '.m4a', '.ogg', '.opus', '.mp3', '.aac', '.aiff', '.aif', '.wma'
]);

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 780,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    icon: path.join(__dirname, 'logo.png'),
    backgroundColor: '#0a0c10',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.setThumbarButtons([
    { tooltip: 'Previous', icon: nativeImage.createFromPath(path.join(__dirname, 'icons/prev.png')), click: () => mainWindow?.webContents.send('media-action', 'prev') },
    { tooltip: 'Play / Pause', icon: nativeImage.createFromPath(path.join(__dirname, 'icons/play.png')), click: () => mainWindow?.webContents.send('media-action', 'play') },
    { tooltip: 'Next', icon: nativeImage.createFromPath(path.join(__dirname, 'icons/next.png')), click: () => mainWindow?.webContents.send('media-action', 'next') }
  ]);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window-close', () => mainWindow?.close());

let isMiniMode = false;
let savedBounds = null;
ipcMain.handle('toggle-mini-mode', () => {
  if (!mainWindow) return false;
  isMiniMode = !isMiniMode;
  if (isMiniMode) {
    savedBounds = mainWindow.getBounds();
    mainWindow.setMinimumSize(420, 100);
    mainWindow.setSize(480, 110);
    mainWindow.setAlwaysOnTop(true);
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setMinimumSize(960, 640);
    if (savedBounds) mainWindow.setBounds(savedBounds);
    else mainWindow.setSize(1220, 780);
  }
  return isMiniMode;
});

function walkDir(dir, fileList = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      try {
        walkDir(fullPath, fileList);
      } catch (_) {}
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTENSIONS.has(ext)) {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

async function scanMusicFolder(folderPath) {
  if (!folderPath || !fs.existsSync(folderPath)) return null;
  const files = walkDir(folderPath);
  const mm = await import('music-metadata');
  const tracks = [];
  const seenCovers = new Set();

  for (const filePath of files) {
    try {
      const metadata = await mm.parseFile(filePath, { duration: true });
      const { common, format } = metadata;
      let cover = null;
      if (common.picture && common.picture.length > 0) {
        const key = `${common.album || ''}|${common.artist || ''}`;
        if (!seenCovers.has(key)) {
          seenCovers.add(key);
          const pic = common.picture[0];
          try {
            const thumb = nativeImage.createFromBuffer(Buffer.from(pic.data)).resize({ width: 260, height: 260, quality: 'better' }).toJPEG(82);
            cover = `data:image/jpeg;base64,${thumb.toString('base64')}`;
          } catch (_) {}
        }
      }
      tracks.push({
        path: filePath,
        fileName: path.basename(filePath),
        folder: path.basename(path.dirname(filePath)),
        title: common.title || path.basename(filePath, path.extname(filePath)),
        artist: common.artist || 'Unknown Artist',
        album: common.album || 'Unknown Album',
        duration: format.duration || 0,
        codec: (format.codec || path.extname(filePath).slice(1)).toUpperCase(),
        sampleRate: format.sampleRate || 44100,
        bitsPerSample: format.bitsPerSample || 16,
        bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : null,
        lossless: Boolean(format.lossless),
        cover
      });
    } catch (_) {
      tracks.push({
        path: filePath,
        fileName: path.basename(filePath),
        folder: path.basename(path.dirname(filePath)),
        title: path.basename(filePath, path.extname(filePath)),
        artist: 'Unknown Artist',
        album: 'Unknown Album',
        duration: 0,
        codec: path.extname(filePath).slice(1).toUpperCase(),
        sampleRate: 44100,
        bitsPerSample: 16,
        bitrate: null,
        lossless: false,
        cover: null
      });
    }
  }
  return { folderPath, tracks };
}

const CACHE_FILE = path.join(__dirname, 'library-cache.json');

ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Music Folder (FLAC, WAV, ALAC, MP3, etc.)'
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const data = await scanMusicFolder(result.filePaths[0]);
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(data)); } catch (_) {}
  return data;
});

ipcMain.handle('scan-folder', async (_event, folderPath) => {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const cached = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
      if (cached && cached.folderPath === folderPath) return cached;
    }
  } catch (_) {}
  const data = await scanMusicFolder(folderPath);
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(data)); } catch (_) {}
  return data;
});

ipcMain.handle('rescan-folder', async (_event, folderPath) => {
  const data = await scanMusicFolder(folderPath);
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(data)); } catch (_) {}
  return data;
});

ipcMain.handle('clear-cache', () => {
  try { if (fs.existsSync(CACHE_FILE)) fs.unlinkSync(CACHE_FILE); } catch (_) {}
  return true;
});

ipcMain.handle('get-cover', async (_event, filePath) => {
  try {
    const mm = await import('music-metadata');
    const meta = await mm.parseFile(filePath, { duration: false });
    if (meta.common.picture && meta.common.picture.length > 0) {
      const pic = meta.common.picture[0];
      return `data:${pic.format};base64,${Buffer.from(pic.data).toString('base64')}`;
    }
  } catch (_) {}
  return null;
});

function cleanQuery(str) {
  return (str || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/\b(feat\.|ft\.|official|audio|video|remastered|flac|hd|hq)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

ipcMain.handle('get-lyrics', async (_event, { filePath, title, artist, album, duration }) => {
  // 1. Check for local .lrc file next to the audio file
  if (filePath) {
    const lrcPath = filePath.replace(/\.[^/.]+$/, '.lrc');
    if (fs.existsSync(lrcPath)) {
      try {
        const content = fs.readFileSync(lrcPath, 'utf-8');
        return { source: 'local', synced: content, plain: null };
      } catch (_) {}
    }
  }

  const cleanTitle = cleanQuery(title);
  const cleanArtist = artist === 'Unknown Artist' ? '' : cleanQuery(artist);

  // 2. Exact match on lrclib.net
  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
      album_name: album === 'Unknown Album' ? '' : (album || ''),
      duration: duration ? String(Math.round(duration)) : ''
    });
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      if (data.syncedLyrics || data.plainLyrics) {
        return { source: 'online', synced: data.syncedLyrics || null, plain: data.plainLyrics || null };
      }
    }
  } catch (_) {}

  // 3. Fuzzy search on lrclib.net
  try {
    const q = `${cleanArtist} ${cleanTitle}`.trim();
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list) && list.length > 0) {
        const best = list.find(item => item.syncedLyrics) || list.find(item => item.plainLyrics) || list[0];
        if (best.syncedLyrics || best.plainLyrics) {
          return { source: 'online', synced: best.syncedLyrics || null, plain: best.plainLyrics || null };
        }
      }
    }
  } catch (_) {}

  // 4. Fallback to lyrics.ovh
  if (cleanArtist && cleanTitle) {
    try {
      const res = await fetch(`https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.lyrics) {
          return { source: 'online', synced: null, plain: data.lyrics };
        }
      }
    } catch (_) {}
  }

  return { source: 'none', synced: null, plain: null };
});

// Discord Rich Presence (RPC)
let rpcClient = null;
let rpcReady = false;
let lastRpcPayload = null;
const DISCORD_CLIENT_ID = '1585683726338363404';

function initDiscordRPC() {
  if (rpcReady) return;
  try {
    const DiscordRPC = require('discord-rpc');
    DiscordRPC.register(DISCORD_CLIENT_ID);
    rpcClient = new DiscordRPC.Client({ transport: 'ipc' });
    rpcClient.on('ready', () => {
      rpcReady = true;
      if (lastRpcPayload && lastRpcPayload.playing) {
        applyDiscordActivity(lastRpcPayload);
      }
    });
    rpcClient.on('disconnected', () => {
      rpcReady = false;
      setTimeout(initDiscordRPC, 5000);
    });
    rpcClient.login({ clientId: DISCORD_CLIENT_ID }).catch(() => {
      rpcReady = false;
      setTimeout(initDiscordRPC, 5000);
    });
  } catch (_) {
    rpcReady = false;
    setTimeout(initDiscordRPC, 5000);
  }
}

app.whenReady().then(() => {
  initDiscordRPC();
});

async function fetchAlbumArtUrl(title, artist, album) {
  try {
    const cleanT = cleanQuery(title);
    const cleanA = artist && artist !== 'Unknown Artist' ? cleanQuery(artist) : '';
    const q = `${cleanA} ${cleanT}`.trim();
    if (!q) return null;
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=5`);
    if (res.ok) {
      const data = await res.json();
      const results = data.results || [];
      const albLower = (album || '').toLowerCase();
      const artLower = cleanA.toLowerCase();
      const best = results.find(r =>
        (artLower && (r.artistName || '').toLowerCase().includes(artLower)) ||
        (albLower && (r.collectionName || '').toLowerCase().includes(albLower))
      ) || results[0];
      if (best && best.artworkUrl100) {
        return best.artworkUrl100.replace('100x100', '512x512');
      }
    }
  } catch (_) {}
  return null;
}

async function applyDiscordActivity({ title, artist, album, duration, currentTime, playing }) {
  if (!rpcClient || !rpcReady) return;
  try {
    if (!playing) {
      await rpcClient.clearActivity().catch(() => {});
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const startTimestamp = now - Math.floor(currentTime || 0);
    const endTimestamp = duration && duration > 0 ? startTimestamp + Math.floor(duration) : undefined;
    const artUrl = await fetchAlbumArtUrl(title, artist, album);
    const activity = {
      details: `🎵 ${title || 'Unknown Track'}`,
      state: `${artist || 'Unknown Artist'}${album && album !== 'Unknown Album' ? ` • ${album}` : ''}`,
      startTimestamp,
      endTimestamp,
      instance: false
    };
    if (artUrl) {
      activity.largeImageKey = artUrl;
      activity.largeImageText = album && album !== 'Unknown Album' ? album : (title || '');
    }
    await rpcClient.setActivity(activity);
  } catch (_) {
    rpcReady = false;
    setTimeout(initDiscordRPC, 5000);
  }
}

ipcMain.on('update-discord-rpc', (_event, payload) => {
  lastRpcPayload = payload;
  applyDiscordActivity(payload);
});

// AutoEQ Headphone & IEM Preset Finder
let autoEqIndexCache = null;

async function getAutoEqIndex() {
  if (autoEqIndexCache) return autoEqIndexCache;
  try {
    const res = await fetch('https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/INDEX.md');
    if (res.ok) {
      const text = await res.text();
      const items = [];
      const regex = /\[([^\]]+)\]\(([^)]+)\)/g;
      let m;
      while ((m = regex.exec(text)) !== null) {
        items.push({ name: m[1], path: m[2] });
      }
      autoEqIndexCache = items;
      return items;
    }
  } catch (_) {}
  return [];
}

ipcMain.handle('search-autoeq', async (_event, query) => {
  const index = await getAutoEqIndex();
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  const matches = index.filter(i => i.name.toLowerCase().includes(q));
  // Group by device name
  const grouped = new Map();
  for (const item of matches.slice(0, 60)) {
    const clean = item.path.replace(/^\.\//, '');
    const parts = clean.split('/');
    const source = parts[0] || 'AutoEQ';
    const device = item.name;
    if (!grouped.has(device)) grouped.set(device, []);
    grouped.get(device).push({ source, path: item.path, name: device });
  }
  return Array.from(grouped.entries()).slice(0, 15).map(([device, presets]) => ({ device, presets }));
});

ipcMain.handle('fetch-autoeq-preset', async (_event, presetPath) => {
  try {
    const cleanPath = decodeURIComponent(presetPath).replace(/^\.\//, '');
    const encodedPath = cleanPath.split('/').map(encodeURIComponent).join('/');
    const fileName = encodeURIComponent(cleanPath.split('/').pop() + ' FixedBandEQ.txt');
    const url = `https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/${encodedPath}/${fileName}`;
    const res = await fetch(url);
    if (res.ok) {
      const txt = await res.text();
      let preamp = 0;
      const bands = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (const line of txt.split(/\r?\n/)) {
        const pm = line.match(/Preamp:\s*([-\d.]+)\s*dB/i);
        if (pm) preamp = parseFloat(pm[1]);
        const fm = line.match(/Filter\s+(\d+):\s*ON\s+PK\s+Fc\s+(\d+)\s*Hz\s+Gain\s+([-\d.]+)\s*dB/i);
        if (fm) {
          const idx = parseInt(fm[1], 10) - 1;
          if (idx >= 0 && idx < 10) bands[idx] = parseFloat(fm[3]);
        }
      }
      return { preamp, bands };
    }
  } catch (_) {}
  return null;
});
