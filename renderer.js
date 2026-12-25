const FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const PRESETS = {
  flat:       [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass:       [6, 5, 4, 2, 0, 0, 0, 1, 2, 2],
  rock:       [4, 3, 1, -1, -2, 0, 2, 4, 5, 5],
  electronic: [5, 4, 1, 0, -2, 1, 2, 4, 5, 6],
  vocal:      [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  hires:      [2, 1, 0, 0, 1, 2, 3, 4, 5, 4]
};

let tracks = [];
let filteredTracks = [];
let currentIndex = -1;
let isShuffle = false;
let isRepeat = false;
let eqEnabled = true;
let vizStyle = 'bars';
let accentColor = '#ff7a18';
let accentColor2 = '#ffb347';
let parsedLyrics = [];
let activeLyricIndex = -1;

// WebAudio DSP Chain
const audio = new Audio();
audio.crossOrigin = 'anonymous';
let audioCtx, sourceNode, preampNode, analyserNode;
let eqFilters = [];

function initAudioEngine() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  sourceNode = audioCtx.createMediaElementSource(audio);
  preampNode = audioCtx.createGain();
  analyserNode = audioCtx.createAnalyser();
  analyserNode.fftSize = 128;

  eqFilters = FREQS.map((freq, idx) => {
    const filter = audioCtx.createBiquadFilter();
    filter.type = idx === 0 ? 'lowshelf' : idx === FREQS.length - 1 ? 'highshelf' : 'peaking';
    filter.frequency.value = freq;
    filter.Q.value = 1.4;
    filter.gain.value = 0;
    return filter;
  });

  sourceNode.connect(preampNode);
  let prev = preampNode;
  for (const f of eqFilters) {
    prev.connect(f);
    prev = f;
  }
  prev.connect(analyserNode);
  analyserNode.connect(audioCtx.destination);
  drawVisualizer();
}

// Window Controls
document.getElementById('btn-min').onclick = () => window.powerampAPI.minimize();
document.getElementById('btn-max').onclick = () => window.powerampAPI.maximize();
document.getElementById('btn-close').onclick = () => window.powerampAPI.close();

// Navigation
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`view-${btn.dataset.view}`).classList.add('active');
  };
});

function loadFolderResult(res) {
  if (!res) return;
  tracks = res.tracks;
  filteredTracks = tracks;
  localStorage.setItem('poweramp_last_folder', res.folderPath);
  document.getElementById('track-count').textContent = tracks.length;
  document.getElementById('library-folder-label').textContent = res.folderPath;
  renderLibrary();
  renderAlbums();
  renderAlbumFlow();
  renderHome();

  // Load last played song (paused at 0:00, ready to play or shuffle)
  const lastPath = localStorage.getItem('poweramp_last_song_path');
  if (lastPath && currentIndex === -1) {
    const idx = tracks.findIndex(t => t.path === lastPath);
    if (idx >= 0) loadTrackPaused(idx);
  }
}

// Add Music Folder
document.getElementById('btn-add-folder').onclick = async () => {
  const res = await window.powerampAPI.selectFolder();
  loadFolderResult(res);
};

// Auto-load remembered folder on startup + silent background rescan for new songs
(async () => {
  const savedFolder = localStorage.getItem('poweramp_last_folder');
  if (savedFolder) {
    const res = await window.powerampAPI.scanFolder(savedFolder);
    loadFolderResult(res);
    // Silent background rescan to pick up newly added songs
    window.powerampAPI.rescanFolder(savedFolder).then((fresh) => {
      if (fresh && fresh.tracks && fresh.tracks.length !== tracks.length) {
        loadFolderResult(fresh);
      }
    });
  }
})();

document.getElementById('btn-rescan').onclick = async (e) => {
  const savedFolder = localStorage.getItem('poweramp_last_folder');
  if (!savedFolder) return;
  const btn = e.currentTarget;
  btn.textContent = 'Scanning...';
  const fresh = await window.powerampAPI.rescanFolder(savedFolder);
  loadFolderResult(fresh);
  btn.innerHTML = '&#128260; Rescan';
};

// Collapsible Sidebar
document.getElementById('btn-toggle-sidebar').onclick = () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
};

// Shuffle All button
document.getElementById('btn-shuffle-all').onclick = () => {
  if (tracks.length === 0) return;
  isShuffle = true;
  document.getElementById('btn-shuffle').classList.add('active');
  playTrack(Math.floor(Math.random() * tracks.length));
  document.querySelector('.nav-item[data-view="now-playing"]').click();
};

// Search
document.getElementById('search-input').oninput = (e) => {
  const q = e.target.value.toLowerCase();
  filteredTracks = tracks.filter(t =>
    t.title.toLowerCase().includes(q) ||
    t.artist.toLowerCase().includes(q) ||
    t.album.toLowerCase().includes(q)
  );
  renderLibrary();
};

function formatTime(sec) {
  if (!sec || isNaN(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function renderLibrary() {
  const list = document.getElementById('track-list');
  list.innerHTML = '';
  filteredTracks.forEach((t, idx) => {
    const realIndex = tracks.indexOf(t);
    const row = document.createElement('div');
    row.className = `track-row ${realIndex === currentIndex ? 'playing' : ''}`;
    row.innerHTML = `
      <span>${idx + 1}</span>
      <div>
        <div>${t.title}</div>
        <div class="track-sub">${t.artist}</div>
      </div>
      <div class="track-sub">${t.album}</div>
      <div><span class="format-pill">${t.codec} ${Math.round(t.sampleRate / 1000)}kHz</span></div>
      <div class="track-sub">${formatTime(t.duration)}</div>
    `;
    row.onclick = () => playTrack(realIndex);
    list.appendChild(row);
  });
}

function loadTrackPaused(index) {
  if (index < 0 || index >= tracks.length) return;
  currentIndex = index;
  const t = tracks[index];
  audio.src = window.__IS_RUST_WEBVIEW
    ? `http://127.0.0.1:45821/audio?path=${encodeURIComponent(t.path)}`
    : `file:///${t.path.replace(/\\/g, '/')}`;
  audio.volume = parseFloat(document.getElementById('volume-bar').value);
  document.getElementById('np-title').textContent = t.title;
  document.getElementById('np-artist').textContent = t.artist;
  document.getElementById('np-album').textContent = t.album;
  const sr = (t.sampleRate / 1000).toFixed(1).replace('.0', '');
  document.getElementById('np-hires').textContent = `${t.codec} • ${sr} kHz / ${t.bitsPerSample}-bit`;
  document.getElementById('mini-player').classList.remove('hidden');
  document.getElementById('mini-title').textContent = t.title;
  document.getElementById('mini-artist').textContent = t.artist;
  updatePlayIcon(false);
  renderQueue();
  if (t.cover) {
    document.getElementById('np-art').src = t.cover;
    document.getElementById('np-art').classList.remove('hidden');
    document.getElementById('np-art-placeholder').classList.add('hidden');
    document.getElementById('ambient-bg').style.backgroundImage = `url("${t.cover}")`;
    document.getElementById('mini-art').src = t.cover;
    document.getElementById('mini-art').classList.remove('hidden');
  }
}

function playTrack(index) {
  if (index < 0 || index >= tracks.length) return;
  initAudioEngine();
  if (audioCtx.state === 'suspended') audioCtx.resume();

  currentIndex = index;
  const t = tracks[index];
  localStorage.setItem('poweramp_last_song_path', t.path);
  audio.src = window.__IS_RUST_WEBVIEW
    ? `pastlives://localhost/audio/${encodeURIComponent(t.path)}`
    : `file:///${t.path.replace(/\\/g, '/')}`;
  audio.volume = parseFloat(document.getElementById('volume-bar').value);
  audio.play();

  document.getElementById('np-title').textContent = t.title;
  document.getElementById('np-artist').textContent = t.artist;
  document.getElementById('np-album').textContent = t.album;
  const sr = (t.sampleRate / 1000).toFixed(1).replace('.0', '');
  document.getElementById('np-hires').textContent = `${t.codec} • ${sr} kHz / ${t.bitsPerSample}-bit`;

  const artImg = document.getElementById('np-art');
  const artPh = document.getElementById('np-art-placeholder');
  const bg = document.getElementById('ambient-bg');
  const applyCover = (cov) => {
    if (cov) {
      artImg.src = cov;
      artImg.classList.remove('hidden');
      artPh.classList.add('hidden');
      bg.style.backgroundImage = `url("${cov}")`;
      document.getElementById('fs-art').src = cov;
      document.getElementById('fs-art').classList.remove('hidden');
      document.getElementById('fs-art-placeholder').classList.add('hidden');
      document.getElementById('fs-ambient-bg').style.backgroundImage = `url("${cov}")`;
      document.getElementById('mini-art').src = cov;
      document.getElementById('mini-art').classList.remove('hidden');
    } else {
      artImg.classList.add('hidden');
      artPh.classList.remove('hidden');
      bg.style.backgroundImage = '';
    }
    updateMediaSession(t, cov);
  };
  if (t.cover) {
    applyCover(t.cover);
  } else {
    applyCover(null);
    window.powerampAPI.getCover(t.path).then((cov) => {
      if (cov && tracks[currentIndex] === t) applyCover(cov);
    });
  }

  updatePlayIcon(true);
  renderLibrary();

  // Update Bottom Mini Player
  document.getElementById('mini-player').classList.remove('hidden');
  document.getElementById('mini-title').textContent = t.title;
  document.getElementById('mini-artist').textContent = t.artist;
  const miniArt = document.getElementById('mini-art');
  if (t.cover) {
    miniArt.src = t.cover;
    miniArt.classList.remove('hidden');
  } else {
    miniArt.classList.add('hidden');
  }

  // Update Full Screen metadata & art
  document.getElementById('fs-title').textContent = t.title;
  document.getElementById('fs-artist').textContent = `${t.artist} — ${t.album}`;
  document.getElementById('fs-hires').textContent = `${t.codec} • ${sr} kHz / ${t.bitsPerSample}-bit`;
  const fsArt = document.getElementById('fs-art');
  const fsPh = document.getElementById('fs-art-placeholder');
  const fsBg = document.getElementById('fs-ambient-bg');
  if (t.cover) {
    fsArt.src = t.cover;
    fsArt.classList.remove('hidden');
    fsPh.classList.add('hidden');
    fsBg.style.backgroundImage = `url("${t.cover}")`;
  } else {
    fsArt.classList.add('hidden');
    fsPh.classList.remove('hidden');
    fsBg.style.backgroundImage = '';
  }

  // Trigger album flow & smooth track-change transitions
  ['.album-art-wrapper', '.track-meta', '.mini-info', '.fs-art-wrap', '.fs-meta'].forEach(sel => {
    const el = document.querySelector(sel);
    if (!el) return;
    const cls = sel === '.album-art-wrapper' ? 'album-flow' : 'track-transition';
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  });

  // Load synced lyrics (local .lrc or online fallback)
  loadLyricsForTrack(t);

  // Record Recently Played & Most Played
  recordPlayStats(t);
  renderQueue();
  window.powerampAPI.updateDiscordRPC({
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    currentTime: 0,
    playing: true
  });
}

function updatePlayIcon(playing) {
  document.getElementById('icon-play').classList.toggle('hidden', playing);
  document.getElementById('icon-pause').classList.toggle('hidden', !playing);
  const svgPlay = (sz) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>`;
  const svgPause = (sz) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
  const miniPlay = document.getElementById('mini-play');
  if (miniPlay) miniPlay.innerHTML = playing ? svgPause(16) : svgPlay(16);
  const fsPlay = document.getElementById('fs-play');
  if (fsPlay) fsPlay.innerHTML = playing ? svgPause(26) : svgPlay(26);
}

document.getElementById('btn-play').onclick = () => {
  if (!audio.src) return;
  initAudioEngine();
  if (audio.paused) {
    audio.play();
    updatePlayIcon(true);
    if (tracks[currentIndex]) {
      const t = tracks[currentIndex];
      window.powerampAPI.updateDiscordRPC({ title: t.title, artist: t.artist, album: t.album, duration: t.duration, currentTime: audio.currentTime, playing: true });
    }
  } else {
    audio.pause();
    updatePlayIcon(false);
    window.powerampAPI.updateDiscordRPC({ playing: false });
  }
};

document.getElementById('btn-next').onclick = () => nextTrack();
document.getElementById('btn-prev').onclick = () => {
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
  } else {
    playTrack((currentIndex - 1 + tracks.length) % tracks.length);
  }
};

function nextTrack() {
  if (tracks.length === 0) return;
  if (customQueue.length > 0) {
    playTrack(customQueue.shift());
    return;
  }
  if (isShuffle) {
    playTrack(Math.floor(Math.random() * tracks.length));
  } else {
    playTrack((currentIndex + 1) % tracks.length);
  }
}

audio.onended = () => {
  if (isRepeat) {
    audio.currentTime = 0;
    audio.play();
  } else {
    nextTrack();
  }
};

document.getElementById('btn-shuffle').onclick = (e) => {
  isShuffle = !isShuffle;
  e.currentTarget.classList.toggle('active', isShuffle);
};

document.getElementById('btn-repeat').onclick = (e) => {
  isRepeat = !isRepeat;
  e.currentTarget.classList.toggle('active', isRepeat);
};

document.getElementById('volume-bar').oninput = (e) => {
  audio.volume = parseFloat(e.target.value);
};

const seekBar = document.getElementById('seek-bar');
const fsSeekBar = document.getElementById('fs-seek-bar');
audio.ontimeupdate = () => {
  if (!audio.duration) return;
  const pct = (audio.currentTime / audio.duration) * 100;
  seekBar.value = pct;
  fsSeekBar.value = pct;
  const cur = formatTime(audio.currentTime);
  const tot = formatTime(audio.duration);
  document.getElementById('time-current').textContent = cur;
  document.getElementById('time-total').textContent = tot;
  document.getElementById('fs-time-current').textContent = cur;
  document.getElementById('fs-time-total').textContent = tot;
  syncLyrics(audio.currentTime);
};

fsSeekBar.oninput = () => {
  if (!audio.duration) return;
  audio.currentTime = (fsSeekBar.value / 100) * audio.duration;
};

seekBar.oninput = () => {
  if (!audio.duration) return;
  audio.currentTime = (seekBar.value / 100) * audio.duration;
};

// Equalizer UI
const eqBandsEl = document.getElementById('eq-bands');
const sliders = [];

FREQS.forEach((freq, i) => {
  const band = document.createElement('div');
  band.className = 'eq-band';
  const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
  band.innerHTML = `
    <span class="eq-db" id="eq-db-${i}">0 dB</span>
    <input type="range" class="eq-slider" min="-12" max="12" step="0.5" value="0" />
    <span class="eq-freq">${label}</span>
  `;
  const slider = band.querySelector('input');
  slider.oninput = () => {
    const val = parseFloat(slider.value);
    document.getElementById(`eq-db-${i}`).textContent = `${val > 0 ? '+' : ''}${val} dB`;
    if (eqFilters[i] && eqEnabled) eqFilters[i].gain.value = val;
  };
  sliders.push(slider);
  eqBandsEl.appendChild(band);
});

document.getElementById('preamp-slider').oninput = (e) => {
  const db = parseFloat(e.target.value);
  document.getElementById('preamp-val').textContent = `${db > 0 ? '+' : ''}${db} dB`;
  if (preampNode) preampNode.gain.value = Math.pow(10, db / 20);
};

document.getElementById('eq-preset').onchange = (e) => {
  const vals = PRESETS[e.target.value] || PRESETS.flat;
  vals.forEach((v, i) => {
    sliders[i].value = v;
    document.getElementById(`eq-db-${i}`).textContent = `${v > 0 ? '+' : ''}${v} dB`;
    if (eqFilters[i] && eqEnabled) eqFilters[i].gain.value = v;
  });
  document.getElementById('eq-status-text').textContent = `DSP: ${e.target.options[e.target.selectedIndex].text}`;
};

document.getElementById('btn-eq-toggle').onclick = (e) => {
  eqEnabled = !eqEnabled;
  e.currentTarget.classList.toggle('active', eqEnabled);
  e.currentTarget.textContent = eqEnabled ? 'EQ ON' : 'EQ OFF';
  eqFilters.forEach((f, i) => {
    f.gain.value = eqEnabled ? parseFloat(sliders[i].value) : 0;
  });
};

// Spectrum Visualizer
function drawVisualizer() {
  requestAnimationFrame(drawVisualizer);
  const canvas = document.getElementById('visualizer');
  const ctx = canvas.getContext('2d');
  const bufferLength = analyserNode.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);
  analyserNode.getByteFrequencyData(dataArray);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const barWidth = (canvas.width / bufferLength) * 1.6;
  let x = 0;

  for (let i = 0; i < bufferLength; i++) {
    const barHeight = (dataArray[i] / 255) * (canvas.height - 10);
    const grad = ctx.createLinearGradient(0, canvas.height, 0, canvas.height - barHeight);
    grad.addColorStop(0, accentColor);
    grad.addColorStop(1, accentColor2);
    ctx.fillStyle = grad;
    if (vizStyle === 'wave') {
      ctx.fillRect(x, (canvas.height - barHeight) / 2, barWidth - 3, barHeight);
    } else if (vizStyle === 'glow') {
      ctx.shadowBlur = 16;
      ctx.shadowColor = accentColor;
      ctx.beginPath();
      ctx.arc(x + barWidth / 2, canvas.height - barHeight / 2 - 4, Math.max(2, barHeight / 10), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.beginPath();
      ctx.roundRect(x, canvas.height - barHeight, barWidth - 3, barHeight, 4);
      ctx.fill();
    }
    x += barWidth;
  }
}

// Lyrics Engine (Local .lrc + Online lrclib.net)
function parseLRC(lrcText) {
  const lines = lrcText.split(/\r?\n/);
  const result = [];
  const regex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/;
  for (const line of lines) {
    const m = line.match(regex);
    if (m) {
      const min = parseInt(m[1], 10);
      const sec = parseInt(m[2], 10);
      const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
      const time = min * 60 + sec + ms / 1000;
      const text = m[4].trim();
      if (text) result.push({ time, text });
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

async function loadLyricsForTrack(t) {
  const container = document.getElementById('lyrics-container');
  const sourceEl = document.getElementById('lyrics-source');
  const badgeEl = document.getElementById('lyrics-badge');
  parsedLyrics = [];
  activeLyricIndex = -1;
  container.scrollTop = 0;
  const fsCont = document.getElementById('fs-lyrics-container');
  if (fsCont) fsCont.scrollTop = 0;
  container.innerHTML = '<p class="lyrics-empty">Searching for lyrics...</p>';
  sourceEl.textContent = 'Checking local .lrc & online database...';

  const res = await window.powerampAPI.getLyrics({
    filePath: t.path,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration
  });

  if (res.synced) {
    parsedLyrics = parseLRC(res.synced);
    badgeEl.textContent = res.source === 'local' ? 'LRC' : 'SYNC';
    sourceEl.textContent = res.source === 'local' ? 'Loaded from local .lrc file' : 'Synced online via LRCLIB';
    renderLyrics();
  } else if (res.plain) {
    badgeEl.textContent = 'TXT';
    sourceEl.textContent = 'Plain lyrics (online)';
    container.innerHTML = res.plain
      .split(/\r?\n/)
      .map(l => `<div class="lyric-line">${l || '&nbsp;'}</div>`)
      .join('');
  } else {
    badgeEl.textContent = 'OFF';
    sourceEl.textContent = 'No lyrics found';
    container.innerHTML = '<p class="lyrics-empty">No local .lrc or online lyrics found for this track.</p>';
  }
}

function decorateLyricEmoji(text) {
  if (!document.body.classList.contains('lyrics-ios')) return text;
  const t = text.toLowerCase();
  let emoji = '';
  if (/\b(love|heart|adore)\b/.test(t)) emoji = '❤️';
  else if (/\b(cry|tears|sad|lonely|hurt)\b/.test(t)) emoji = '😢';
  else if (/\b(broken|break)\b/.test(t)) emoji = '💔';
  else if (/\b(fire|burn|flame|hot)\b/.test(t)) emoji = '🔥';
  else if (/\b(night|moon|star|dream)\b/.test(t)) emoji = '🌙';
  else if (/\b(rain|storm|cloud)\b/.test(t)) emoji = '🌧️';
  else if (/\b(smile|happy|laugh|joy)\b/.test(t)) emoji = '😊';
  else if (/\b(dance|party|vibe)\b/.test(t)) emoji = '💃';
  return emoji ? `${text} <span class="lyric-emoji">${emoji}</span>` : text;
}

function formatLyricWords(text) {
  const words = text.split(' ').map((w, i) =>
    `<span class="lyric-word" style="animation-delay:${Math.min(i * 85, 900)}ms">${w}</span>`
  ).join(' ');
  return decorateLyricEmoji(words);
}

function renderLyrics() {
  const container = document.getElementById('lyrics-container');
  container.innerHTML = '';
  parsedLyrics.forEach((line, idx) => {
    const div = document.createElement('div');
    div.className = 'lyric-line';
    div.id = `lyric-${idx}`;
    div.innerHTML = formatLyricWords(line.text);
    div.onclick = () => {
      if (audio.duration) audio.currentTime = line.time;
    };
    container.appendChild(div);
  });
}

function syncLyrics(currentTime) {
  if (parsedLyrics.length === 0) return;
  const t = currentTime + 0.12; // slight lookahead for crisp on-beat sync
  let lo = 0, hi = parsedLyrics.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (parsedLyrics[mid].time <= t) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (idx !== activeLyricIndex) {
    if (activeLyricIndex >= 0) {
      document.getElementById(`lyric-${activeLyricIndex}`)?.classList.remove('active');
    }
    activeLyricIndex = idx;
    if (idx >= 0) {
      const el = document.getElementById(`lyric-${idx}`);
      if (el) {
        el.classList.add('active');
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }
}

// Customization Handlers
document.querySelectorAll('.swatch').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.swatch').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    accentColor = btn.dataset.accent;
    accentColor2 = btn.dataset.accent2;
    document.documentElement.style.setProperty('--accent', accentColor);
    document.documentElement.style.setProperty('--accent-2', accentColor2);
    document.documentElement.style.setProperty('--accent-glow', `${accentColor}59`);
  };
});

document.getElementById('viz-style').onchange = (e) => {
  vizStyle = e.target.value;
};

// Albums Page
function renderAlbums() {
  const grid = document.getElementById('albums-grid');
  grid.innerHTML = '';
  const map = new Map();
  tracks.forEach((t, idx) => {
    const key = t.album || 'Unknown Album';
    if (!map.has(key)) {
      map.set(key, { name: key, artist: t.artist, cover: t.cover, count: 0, firstIdx: idx });
    }
    const entry = map.get(key);
    entry.count++;
    if (!entry.cover && t.cover) entry.cover = t.cover;
  });

  document.getElementById('album-count').textContent = map.size;
  document.getElementById('albums-label').textContent = `${map.size} albums`;

  map.forEach(alb => {
    const card = document.createElement('div');
    card.className = 'album-card';
    card.innerHTML = `
      <div class="album-card-art">
        ${alb.cover ? `<img src="${alb.cover}" alt="" />` : `<span style="opacity:.4;font-size:28px">&#9835;</span>`}
      </div>
      <div class="album-card-title">${alb.name}</div>
      <div class="album-card-sub">${alb.artist} • ${alb.count} tracks</div>
    `;
    card.onclick = () => openAlbum(alb.name);
    grid.appendChild(card);
  });
}

// Full Screen Mode
const fsOverlay = document.getElementById('fullscreen-overlay');
document.getElementById('btn-fullscreen').onclick = () => fsOverlay.classList.remove('hidden');
document.getElementById('btn-exit-fs').onclick = () => fsOverlay.classList.add('hidden');
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') fsOverlay.classList.add('hidden');
});

document.getElementById('fs-play').onclick = () => document.getElementById('btn-play').click();
document.getElementById('fs-prev').onclick = () => document.getElementById('btn-prev').click();
document.getElementById('fs-next').onclick = () => document.getElementById('btn-next').click();

// Sync lyrics to Full Screen panel as well
const origRenderLyrics = renderLyrics;
renderLyrics = function () {
  origRenderLyrics();
  const fsContainer = document.getElementById('fs-lyrics-container');
  const fsPanel = document.getElementById('fs-lyrics-panel');
  const fsBody = document.getElementById('fs-body');
  fsContainer.innerHTML = '';

  if (parsedLyrics.length > 0) {
    fsPanel.classList.remove('hidden');
    fsBody.classList.remove('centered');
    parsedLyrics.forEach((line, idx) => {
      const div = document.createElement('div');
      div.className = 'lyric-line';
      div.id = `fs-lyric-${idx}`;
      div.innerHTML = formatLyricWords(line.text);
      div.onclick = () => { if (audio.duration) audio.currentTime = line.time; };
      fsContainer.appendChild(div);
    });
  } else {
    fsPanel.classList.add('hidden');
    fsBody.classList.add('centered');
  }
};

const origSyncLyrics = syncLyrics;
syncLyrics = function (currentTime) {
  const prevIdx = activeLyricIndex;
  origSyncLyrics(currentTime);
  if (activeLyricIndex !== prevIdx) {
    if (prevIdx >= 0) document.getElementById(`fs-lyric-${prevIdx}`)?.classList.remove('active');
    if (activeLyricIndex >= 0) {
      const el = document.getElementById(`fs-lyric-${activeLyricIndex}`);
      if (el) {
        el.classList.add('active');
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }
};

// Theme & Lyrics Animation Defaults
document.body.classList.add('lyrics-ios');
document.getElementById('theme-style').onchange = (e) => {
  document.body.classList.remove('theme-amoled', 'theme-midnight', 'theme-vinyl');
  if (e.target.value !== 'dark') document.body.classList.add(`theme-${e.target.value}`);
};
document.getElementById('lyrics-style').onchange = (e) => {
  document.body.classList.toggle('lyrics-ios', e.target.value === 'ios');
};

// Album Cover Flow View & Scroll Animation
const flowTrackEl = document.getElementById('flow-track');
let flowAlbums = [];
let flowCenterIdx = 0;

function renderAlbumFlow() {
  if (!flowTrackEl) return;
  flowTrackEl.innerHTML = '';
  const map = new Map();
  tracks.forEach((t, idx) => {
    const key = t.album || 'Unknown Album';
    if (!map.has(key)) map.set(key, { name: key, artist: t.artist, cover: t.cover, count: 0, firstIdx: idx, indices: [] });
    const entry = map.get(key);
    entry.count++;
    entry.indices.push(idx);
    if (!entry.cover && t.cover) entry.cover = t.cover;
  });

  flowAlbums = Array.from(map.values()).slice(0, 60);
  flowAlbums.forEach((alb, i) => {
    const card = document.createElement('div');
    card.className = 'flow-card';
    card.innerHTML = `
      <div class="flow-card-art">
        ${alb.cover ? `<img src="${alb.cover}" alt="" />` : `<span style="opacity:.4;font-size:36px">&#9835;</span>`}
      </div>
    `;
    card.onclick = () => {
      if (flowCenterIdx === i) {
        openAlbum(alb.name);
      } else {
        card.scrollIntoView({ behavior: 'smooth', inline: 'center' });
        flowCenterIdx = i;
        updateFlowSelectedInfo();
      }
    };
    flowTrackEl.appendChild(card);
  });

  updateFlowCenter();
}

function updateFlowSelectedInfo() {
  const alb = flowAlbums[flowCenterIdx];
  if (!alb) return;
  document.getElementById('flow-sel-title').textContent = alb.name;
  document.getElementById('flow-sel-sub').textContent = `${alb.artist} • ${alb.count} Songs`;
}

document.getElementById('flow-sel-play').onclick = () => {
  const alb = flowAlbums[flowCenterIdx];
  if (alb) playTrack(alb.firstIdx);
};

document.getElementById('flow-sel-shuffle').onclick = () => {
  const alb = flowAlbums[flowCenterIdx];
  if (alb && alb.indices.length > 0) {
    isShuffle = true;
    document.getElementById('btn-shuffle').classList.add('active');
    playTrack(alb.indices[Math.floor(Math.random() * alb.indices.length)]);
  }
};

document.getElementById('flow-prev').onclick = () => {
  const cards = flowTrackEl.querySelectorAll('.flow-card');
  if (flowCenterIdx > 0 && cards[flowCenterIdx - 1]) {
    cards[flowCenterIdx - 1].scrollIntoView({ behavior: 'smooth', inline: 'center' });
  }
};

document.getElementById('flow-next').onclick = () => {
  const cards = flowTrackEl.querySelectorAll('.flow-card');
  if (flowCenterIdx < cards.length - 1 && cards[flowCenterIdx + 1]) {
    cards[flowCenterIdx + 1].scrollIntoView({ behavior: 'smooth', inline: 'center' });
  }
};

function updateFlowCenter() {
  const cards = flowTrackEl.querySelectorAll('.flow-card');
  const centerX = flowTrackEl.scrollLeft + flowTrackEl.clientWidth / 2;
  let closestIdx = 0;
  let minDist = Infinity;
  cards.forEach((c, i) => {
    const cCenter = c.offsetLeft + c.clientWidth / 2;
    const dist = Math.abs(centerX - cCenter);
    if (dist < minDist) {
      minDist = dist;
      closestIdx = i;
    }
    c.classList.remove('center', 'left', 'right');
  });
  flowCenterIdx = closestIdx;
  cards.forEach((c, i) => {
    const diff = i - closestIdx;
    const abs = Math.abs(diff);
    c.style.zIndex = String(30 - abs);
    if (diff === 0) {
      c.style.transform = 'scale(1.12) rotateY(0deg)';
      c.style.opacity = '1';
    } else {
      const dir = diff < 0 ? 1 : -1;
      const scale = Math.max(0.68, 0.9 - abs * 0.06);
      c.style.transform = `scale(${scale}) rotateY(${dir * 38}deg)`;
      c.style.opacity = String(Math.max(0.35, 0.85 - abs * 0.14));
    }
  });
  updateFlowSelectedInfo();
}

let flowRaf = null;
flowTrackEl.addEventListener('scroll', () => {
  if (flowRaf) return;
  flowRaf = requestAnimationFrame(() => {
    updateFlowCenter();
    flowRaf = null;
  });
});
flowTrackEl.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > 0) {
    e.preventDefault();
    flowTrackEl.scrollLeft += e.deltaY * 1.6;
  }
}, { passive: false });

// Home / Front Page (Recently Played, Most Played, Folders)
function recordPlayStats(t) {
  const recent = JSON.parse(localStorage.getItem('poweramp_recent') || '[]').filter(p => p !== t.path);
  recent.unshift(t.path);
  localStorage.setItem('poweramp_recent', JSON.stringify(recent.slice(0, 24)));

  const counts = JSON.parse(localStorage.getItem('poweramp_playcounts') || '{}');
  counts[t.path] = (counts[t.path] || 0) + 1;
  localStorage.setItem('poweramp_playcounts', JSON.stringify(counts));
  renderHome();
}

function renderHome() {
  const recentEl = document.getElementById('home-recent');
  const mostEl = document.getElementById('home-most');
  const foldersEl = document.getElementById('home-folders');
  if (!recentEl) return;

  const recentPaths = JSON.parse(localStorage.getItem('poweramp_recent') || '[]');
  const counts = JSON.parse(localStorage.getItem('poweramp_playcounts') || '{}');

  const getAlbumCover = (t) => t.cover || (tracks.find(x => x.album === t.album && x.cover)?.cover) || null;
  const makeTrackCard = (t, subText) => {
    const idx = tracks.indexOf(t);
    const cov = getAlbumCover(t);
    const card = document.createElement('div');
    card.className = 'home-card';
    card.innerHTML = `
      <div class="album-card-art" style="margin-bottom:8px;">
        ${cov ? `<img src="${cov}" alt="" />` : `<span style="opacity:.4;font-size:28px">&#9835;</span>`}
      </div>
      <div class="home-card-title">${t.title}</div>
      <div class="home-card-sub">${subText}</div>
    `;
    card.onclick = () => {
      playTrack(idx);
      document.querySelector('.nav-item[data-view="now-playing"]').click();
    };
    return card;
  };

  // Update Spotlight & Discovery Cards with featured track art
  const coverTracks = tracks.filter(t => t.cover);
  const spotTrack = coverTracks[0] || tracks[0];
  if (spotTrack) {
    const spotCard = document.getElementById('spotlight-card');
    if (spotTrack.cover) spotCard.style.backgroundImage = `url("${spotTrack.cover}")`;
    document.getElementById('spotlight-artist').textContent = spotTrack.artist;
    document.getElementById('spotlight-title').textContent = `${spotTrack.album || spotTrack.title} & Essentials`;
  }
  const discTrack = coverTracks[1] || coverTracks[0];
  if (discTrack && discTrack.cover) {
    document.getElementById('discovery-card').style.backgroundImage = `url("${discTrack.cover}")`;
  }

  recentEl.innerHTML = '';
  const recentTracks = recentPaths.map(p => tracks.find(t => t.path === p)).filter(Boolean);
  if (recentTracks.length === 0) {
    recentEl.innerHTML = '<div class="home-card-sub">No tracks played yet.</div>';
  } else {
    recentTracks.slice(0, 12).forEach(t => recentEl.appendChild(makeTrackCard(t, t.artist)));
  }

  if (mostEl) {
    mostEl.innerHTML = '';
    const mostTracks = tracks
      .filter(t => counts[t.path] > 0)
      .sort((a, b) => (counts[b.path] || 0) - (counts[a.path] || 0))
      .slice(0, 6);
    if (mostTracks.length === 0) {
      mostEl.innerHTML = '<div class="home-card-sub">Play some songs to see your top tracks.</div>';
    } else {
      mostTracks.forEach(t => mostEl.appendChild(makeTrackCard(t, `${counts[t.path]} plays • ${t.artist}`)));
    }
  }

  foldersEl.innerHTML = '';
  const folderMap = new Map();
  tracks.forEach((t, idx) => {
    const f = t.folder || 'Root';
    if (!folderMap.has(f)) folderMap.set(f, { name: f, count: 0, firstIdx: idx, cover: t.cover });
    const entry = folderMap.get(f);
    entry.count++;
    if (!entry.cover && t.cover) entry.cover = t.cover;
  });
  if (folderMap.size === 0) {
    foldersEl.innerHTML = '<div class="home-card-sub">Add a music folder to see subfolders.</div>';
  } else {
    folderMap.forEach(f => {
      const card = document.createElement('div');
      card.className = 'home-card';
      card.innerHTML = `
        <div class="album-card-art" style="margin-bottom:8px;">
          ${f.cover ? `<img src="${f.cover}" alt="" />` : `<span style="opacity:.4;font-size:28px">&#128193;</span>`}
        </div>
        <div class="home-card-title">${f.name}</div>
        <div class="home-card-sub">${f.count} tracks</div>
      `;
      card.onclick = () => {
        playTrack(f.firstIdx);
        document.querySelector('.nav-item[data-view="now-playing"]').click();
      };
      foldersEl.appendChild(card);
    });
  }
}

// Home Play / Shuffle & Mini Player Controls
document.getElementById('btn-home-play').onclick = () => {
  if (tracks.length === 0) return;
  isShuffle = false;
  document.getElementById('btn-shuffle').classList.remove('active');
  playTrack(0);
};

document.getElementById('btn-home-shuffle').onclick = () => {
  if (tracks.length === 0) return;
  isShuffle = true;
  document.getElementById('btn-shuffle').classList.add('active');
  playTrack(Math.floor(Math.random() * tracks.length));
};

document.getElementById('mini-open-np').onclick = () => {
  document.querySelector('.nav-item[data-view="now-playing"]').click();
};
document.getElementById('mini-play').onclick = () => document.getElementById('btn-play').click();
document.getElementById('mini-prev').onclick = () => document.getElementById('btn-prev').click();
document.getElementById('mini-next').onclick = () => document.getElementById('btn-next').click();

// Persist & Restore All Settings
function applyAccent(c1, c2) {
  accentColor = c1;
  accentColor2 = c2;
  document.documentElement.style.setProperty('--accent', c1);
  document.documentElement.style.setProperty('--accent-2', c2);
  document.documentElement.style.setProperty('--accent-glow', `${c1}59`);
  document.querySelectorAll('.swatch').forEach(b => {
    b.classList.toggle('active', b.dataset.accent === c1);
  });
}

function applyTheme(theme) {
  document.body.classList.remove('theme-amoled', 'theme-midnight', 'theme-vinyl');
  if (theme && theme !== 'dark') document.body.classList.add(`theme-${theme}`);
  document.getElementById('theme-style').value = theme || 'dark';
}

function applyLyricsStyle(style) {
  document.body.classList.remove('lyrics-ios', 'lyrics-apple', 'lyrics-karaoke', 'lyrics-minimal');
  if (style && style !== 'classic') document.body.classList.add(`lyrics-${style}`);
  document.getElementById('lyrics-style').value = style || 'ios';
}

// Override handlers to save to localStorage
document.querySelectorAll('.swatch').forEach(btn => {
  btn.onclick = () => {
    applyAccent(btn.dataset.accent, btn.dataset.accent2);
    localStorage.setItem('poweramp_accent', btn.dataset.accent);
    localStorage.setItem('poweramp_accent2', btn.dataset.accent2);
  };
});

document.getElementById('theme-style').onchange = (e) => {
  applyTheme(e.target.value);
  localStorage.setItem('poweramp_theme', e.target.value);
};

document.getElementById('lyrics-style').onchange = (e) => {
  applyLyricsStyle(e.target.value);
  localStorage.setItem('poweramp_lyrics_style', e.target.value);
};

document.getElementById('viz-style').onchange = (e) => {
  vizStyle = e.target.value;
  localStorage.setItem('poweramp_viz', vizStyle);
};

document.getElementById('volume-bar').addEventListener('change', (e) => {
  localStorage.setItem('poweramp_volume', e.target.value);
});

document.getElementById('btn-toggle-sidebar').onclick = () => {
  const collapsed = document.getElementById('sidebar').classList.toggle('collapsed');
  localStorage.setItem('poweramp_sidebar_collapsed', collapsed ? '1' : '0');
};

document.getElementById('eq-preset').addEventListener('change', (e) => {
  localStorage.setItem('poweramp_eq_preset', e.target.value);
});

// Restore saved settings on startup
(() => {
  const a1 = localStorage.getItem('poweramp_accent');
  const a2 = localStorage.getItem('poweramp_accent2');
  if (a1 && a2) applyAccent(a1, a2);

  applyTheme(localStorage.getItem('poweramp_theme') || 'dark');
  applyLyricsStyle(localStorage.getItem('poweramp_lyrics_style') || 'ios');

  const savedViz = localStorage.getItem('poweramp_viz');
  if (savedViz) {
    vizStyle = savedViz;
    document.getElementById('viz-style').value = savedViz;
  }

  const savedVol = localStorage.getItem('poweramp_volume');
  if (savedVol !== null) {
    document.getElementById('volume-bar').value = savedVol;
    audio.volume = parseFloat(savedVol);
  }

  if (localStorage.getItem('poweramp_sidebar_collapsed') === '1') {
    document.getElementById('sidebar').classList.add('collapsed');
  }

  const savedEq = localStorage.getItem('poweramp_eq_preset');
  if (savedEq) {
    const eqSelect = document.getElementById('eq-preset');
    eqSelect.value = savedEq;
    eqSelect.dispatchEvent(new Event('change'));
  }
})();

// Full Screen Lyrics Theme Selector
document.getElementById('fs-lyrics-style').onchange = (e) => {
  applyLyricsStyle(e.target.value);
  localStorage.setItem('poweramp_lyrics_style', e.target.value);
};

// Playing Next Queue Drawer
const queueDrawer = document.getElementById('queue-drawer');
const mainBodyEl = document.querySelector('.main-body');
document.getElementById('btn-queue').onclick = () => {
  queueDrawer.classList.toggle('hidden');
  const isOpen = !queueDrawer.classList.contains('hidden');
  document.getElementById('btn-queue').classList.toggle('active', isOpen);
  mainBodyEl.classList.toggle('queue-open', isOpen);
  renderQueue();
};
document.getElementById('btn-close-queue').onclick = () => {
  queueDrawer.classList.add('hidden');
  document.getElementById('btn-queue').classList.remove('active');
  mainBodyEl.classList.remove('queue-open');
};

function renderQueue() {
  const list = document.getElementById('queue-list');
  if (!list || tracks.length === 0) return;
  list.innerHTML = '';

  const start = currentIndex >= 0 ? currentIndex : 0;
  const upcoming = [];
  for (let i = 0; i < Math.min(tracks.length, 30); i++) {
    upcoming.push((start + i) % tracks.length);
  }

  upcoming.forEach((idx, pos) => {
    const t = tracks[idx];
    const item = document.createElement('div');
    const isNow = pos === 0 && currentIndex >= 0;
    const isUpNext = pos === 1 && currentIndex >= 0;
    item.className = `queue-item ${isNow ? 'active' : ''} ${isUpNext ? 'up-next' : ''}`;
    const prefix = isNow ? 'Now Playing • ' : isUpNext ? 'Up Next • ' : '';
    item.innerHTML = `
      ${t.cover ? `<img class="queue-thumb" src="${t.cover}" alt="" />` : `<div class="queue-thumb" style="display:grid;place-items:center;opacity:.4">&#9835;</div>`}
      <div class="queue-meta">
        <div class="queue-title">${t.title}</div>
        <div class="queue-artist">${prefix}${t.artist}</div>
      </div>
      <div class="queue-dur">${formatTime(t.duration)}</div>
    `;
    item.onclick = () => playTrack(idx);
    list.appendChild(item);
  });
}

// Compact MiniPlayer Window Mode
async function toggleMiniWindow() {
  const isMini = await window.powerampAPI.toggleMiniMode();
  document.body.classList.toggle('mini-window', isMini);
  document.getElementById('mini-expand').classList.toggle('hidden', !isMini);
  if (isMini) document.getElementById('mini-player').classList.remove('hidden');
}

document.getElementById('btn-mini-mode').onclick = toggleMiniWindow;
document.getElementById('mini-expand').onclick = toggleMiniWindow;

// Home Greeting, Spotlight & Mix Cards
(() => {
  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const gEl = document.getElementById('home-greeting');
  if (gEl) gEl.textContent = greet;
})();

document.getElementById('btn-spotlight-play').onclick = () => document.getElementById('btn-home-play').click();
document.getElementById('btn-spotlight-shuffle').onclick = () => document.getElementById('btn-home-shuffle').click();
document.getElementById('discovery-card').onclick = () => document.getElementById('btn-home-shuffle').click();
document.getElementById('mix-favorites').onclick = () => document.getElementById('btn-home-shuffle').click();
document.getElementById('mix-new').onclick = () => document.getElementById('btn-home-play').click();
document.getElementById('mix-discovery').onclick = () => document.getElementById('btn-home-shuffle').click();
document.getElementById('mix-chill').onclick = () => {
  const flacIdx = tracks.findIndex(t => t.lossless);
  if (flacIdx >= 0) playTrack(flacIdx);
  else if (tracks.length > 0) playTrack(0);
};

// Album Detail View
let currentAlbumIndices = [];

function openAlbum(albumName) {
  const albumTracks = [];
  currentAlbumIndices = [];
  tracks.forEach((t, idx) => {
    if ((t.album || 'Unknown Album') === albumName) {
      albumTracks.push({ t, idx });
      currentAlbumIndices.push(idx);
    }
  });
  if (albumTracks.length === 0) return;

  const first = albumTracks[0].t;
  document.getElementById('ad-title').textContent = albumName;
  document.getElementById('ad-artist').textContent = `${first.artist} • ${albumTracks.length} Songs`;
  const adArt = document.getElementById('ad-art');
  adArt.src = first.cover || '';

  const list = document.getElementById('ad-track-list');
  list.innerHTML = '';
  albumTracks.forEach(({ t, idx }, pos) => {
    const row = document.createElement('div');
    row.className = `track-row ${idx === currentIndex ? 'playing' : ''}`;
    row.innerHTML = `
      <span>${pos + 1}</span>
      <div>
        <div>${t.title}</div>
        <div class="track-sub">${t.artist}</div>
      </div>
      <div class="track-sub">${t.album}</div>
      <div><span class="format-pill">${t.codec} ${Math.round(t.sampleRate / 1000)}kHz</span></div>
      <div class="track-sub">${formatTime(t.duration)}</div>
    `;
    row.onclick = () => playTrack(idx);
    list.appendChild(row);
  });

  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-album-detail').classList.add('active');
}

document.getElementById('btn-back-albums').onclick = () => {
  document.querySelector('.nav-item[data-view="albums"]').click();
};

document.getElementById('ad-play').onclick = () => {
  if (currentAlbumIndices.length > 0) playTrack(currentAlbumIndices[0]);
};

document.getElementById('ad-shuffle').onclick = () => {
  if (currentAlbumIndices.length > 0) {
    isShuffle = true;
    document.getElementById('btn-shuffle').classList.add('active');
    playTrack(currentAlbumIndices[Math.floor(Math.random() * currentAlbumIndices.length)]);
  }
};

// Live Search Suggestions & Related Songs
const searchInputEl = document.getElementById('search-input');
const searchDropdownEl = document.getElementById('search-dropdown');

searchInputEl.addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  if (!q) {
    searchDropdownEl.classList.add('hidden');
    return;
  }

  const matches = tracks.filter(t =>
    t.title.toLowerCase().includes(q) ||
    t.artist.toLowerCase().includes(q) ||
    t.album.toLowerCase().includes(q)
  );

  searchDropdownEl.innerHTML = '';
  if (matches.length === 0) {
    searchDropdownEl.innerHTML = '<div class="search-sec-label">No matching songs</div>';
    searchDropdownEl.classList.remove('hidden');
    return;
  }

  const addItem = (t) => {
    const idx = tracks.indexOf(t);
    const item = document.createElement('div');
    item.className = 'queue-item';
    item.innerHTML = `
      ${t.cover ? `<img class="queue-thumb" src="${t.cover}" alt="" />` : `<div class="queue-thumb" style="display:grid;place-items:center;opacity:.4">&#9835;</div>`}
      <div class="queue-meta">
        <div class="queue-title">${t.title}</div>
        <div class="queue-artist">${t.artist} • ${t.album}</div>
      </div>
    `;
    item.onclick = () => {
      playTrack(idx);
      searchDropdownEl.classList.add('hidden');
    };
    searchDropdownEl.appendChild(item);
  };

  const lbl1 = document.createElement('div');
  lbl1.className = 'search-sec-label';
  lbl1.textContent = 'Top Matches';
  searchDropdownEl.appendChild(lbl1);
  matches.slice(0, 5).forEach(addItem);

  const topArtist = matches[0].artist;
  const related = tracks.filter(t => t.artist === topArtist && !matches.slice(0, 5).includes(t)).slice(0, 4);
  if (related.length > 0) {
    const lbl2 = document.createElement('div');
    lbl2.className = 'search-sec-label';
    lbl2.textContent = `Related by ${topArtist}`;
    searchDropdownEl.appendChild(lbl2);
    related.forEach(addItem);
  }

  searchDropdownEl.classList.remove('hidden');
});

searchInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    searchDropdownEl.classList.add('hidden');
    document.querySelector('.nav-item[data-view="library"]').click();
  }
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-box')) {
    searchDropdownEl.classList.add('hidden');
  }
});

// 3D Mouse-Tilt Hover Animation on Album Art
function attachTilt(el) {
  if (!el) return;
  el.addEventListener('mousemove', (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateY(${x * 16}deg) rotateX(${-y * 16}deg) scale(1.03)`;
  });
  el.addEventListener('mouseleave', () => {
    el.style.transform = '';
  });
}

attachTilt(document.querySelector('.album-art-wrapper'));
attachTilt(document.querySelector('.fs-art-wrap'));

// Windows Media Session API (Game Bar, Media Keys, Lock Screen, Controller)
function updateMediaSession(t, cov) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title || 'Unknown Track',
    artist: t.artist || 'Unknown Artist',
    album: t.album || 'PastLives',
    artwork: cov ? [{ src: cov, sizes: '260x260', type: 'image/jpeg' }] : []
  });
}

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => document.getElementById('btn-play').click());
  navigator.mediaSession.setActionHandler('pause', () => document.getElementById('btn-play').click());
  navigator.mediaSession.setActionHandler('previoustrack', () => document.getElementById('btn-prev').click());
  navigator.mediaSession.setActionHandler('nexttrack', () => document.getElementById('btn-next').click());
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (details.seekTime != null && audio.duration) audio.currentTime = details.seekTime;
  });
}

// Windows Taskbar Thumbnail Toolbar Actions
if (window.powerampAPI?.onMediaAction) {
  window.powerampAPI.onMediaAction((action) => {
    if (action === 'prev') document.getElementById('btn-prev').click();
    else if (action === 'play') document.getElementById('btn-play').click();
    else if (action === 'next') document.getElementById('btn-next').click();
  });
}

// Full Screen Volume Sync
const fsVolBar = document.getElementById('fs-volume-bar');
const mainVolBar = document.getElementById('volume-bar');
if (fsVolBar && mainVolBar) {
  fsVolBar.value = mainVolBar.value;
  fsVolBar.oninput = (e) => {
    audio.volume = parseFloat(e.target.value);
    mainVolBar.value = e.target.value;
  };
  fsVolBar.onchange = (e) => localStorage.setItem('poweramp_volume', e.target.value);
  mainVolBar.addEventListener('input', () => { fsVolBar.value = mainVolBar.value; });
}

// 60fps Crisp Lyrics Sync Loop
(function lyricRafLoop() {
  if (!audio.paused && parsedLyrics.length > 0) {
    syncLyrics(audio.currentTime);
  }
  requestAnimationFrame(lyricRafLoop);
})();

// Right-Click Context Menu (Play Now, Play Next, Add to Queue)
const customQueue = [];
let ctxTargetIdx = -1;
const ctxMenu = document.getElementById('context-menu');

function showContextMenu(e, trackIdx) {
  e.preventDefault();
  if (trackIdx < 0 || trackIdx >= tracks.length) return;
  ctxTargetIdx = trackIdx;
  ctxMenu.style.left = `${Math.min(e.clientX, window.innerWidth - 190)}px`;
  ctxMenu.style.top = `${Math.min(e.clientY, window.innerHeight - 140)}px`;
  ctxMenu.classList.remove('hidden');
}

document.addEventListener('click', () => ctxMenu.classList.add('hidden'));

document.getElementById('ctx-play').onclick = () => {
  if (ctxTargetIdx >= 0) playTrack(ctxTargetIdx);
};

document.getElementById('ctx-play-next').onclick = () => {
  if (ctxTargetIdx >= 0) {
    customQueue.unshift(ctxTargetIdx);
    renderQueue();
  }
};

document.getElementById('ctx-add-queue').onclick = () => {
  if (ctxTargetIdx >= 0) {
    customQueue.push(ctxTargetIdx);
    renderQueue();
  }
};

// Attach right-click to track rows, home cards, and search items
document.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.track-row, .home-card, .queue-item');
  if (!row) return;
  const titleEl = row.querySelector('.home-card-title, .queue-title, div > div:first-child');
  if (!titleEl) return;
  const titleText = titleEl.textContent.trim();
  const idx = tracks.findIndex(t => t.title === titleText);
  if (idx >= 0) showContextMenu(e, idx);
});

// AutoEQ Headphone & IEM Preset Finder + Graph
let pendingAutoEqPreset = null;

function drawEqGraph(bands) {
  const canvas = document.getElementById('eq-graph');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Zero dB center line
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  // Curve
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  bands.forEach((db, i) => {
    const x = (i / (bands.length - 1)) * (w - 20) + 10;
    const y = h / 2 - (db / 12) * (h / 2 - 12);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Points
  ctx.fillStyle = accentColor;
  bands.forEach((db, i) => {
    const x = (i / (bands.length - 1)) * (w - 20) + 10;
    const y = h / 2 - (db / 12) * (h / 2 - 12);
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  });
}

async function runAutoEqSearch() {
  const q = document.getElementById('autoeq-search').value.trim();
  if (!q) return;
  const countEl = document.getElementById('autoeq-count');
  const resultsEl = document.getElementById('autoeq-results');
  countEl.textContent = 'Searching AutoEQ online database...';
  resultsEl.innerHTML = '';

  const groups = await window.powerampAPI.searchAutoEq(q);
  if (!groups || groups.length === 0) {
    countEl.textContent = `0 presets found for "${q}"`;
    return;
  }

  const totalPresets = groups.reduce((acc, g) => acc + g.presets.length, 0);
  countEl.textContent = `Found ${groups.length} devices (${totalPresets} presets available)`;

  groups.forEach(g => {
    g.presets.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'autoeq-chip';
      btn.textContent = `${g.device} (${p.source})`;
      btn.onclick = async () => {
        countEl.textContent = `${g.presets.length} preset(s) available for ${g.device}`;
        const data = await window.powerampAPI.fetchAutoEqPreset(p.path);
        if (!data) return;
        pendingAutoEqPreset = { name: `${g.device} (${p.source})`, ...data };
        document.getElementById('autoeq-selected-name').textContent = pendingAutoEqPreset.name;
        document.getElementById('autoeq-preview').classList.remove('hidden');
        drawEqGraph(data.bands);
      };
      resultsEl.appendChild(btn);
    });
  });
}

document.getElementById('btn-autoeq-search').onclick = runAutoEqSearch;
document.getElementById('autoeq-search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runAutoEqSearch();
});

document.getElementById('btn-autoeq-apply').onclick = () => {
  if (!pendingAutoEqPreset) return;
  applyAutoEqData(pendingAutoEqPreset);
  localStorage.setItem('poweramp_autoeq_saved', JSON.stringify(pendingAutoEqPreset));
};

function applyAutoEqData({ preamp, bands, name }) {
  const pSlider = document.getElementById('preamp-slider');
  pSlider.value = preamp;
  pSlider.dispatchEvent(new Event('input'));
  bands.forEach((v, i) => {
    sliders[i].value = v;
    document.getElementById(`eq-db-${i}`).textContent = `${v > 0 ? '+' : ''}${v} dB`;
    if (eqFilters[i] && eqEnabled) eqFilters[i].gain.value = v;
  });
  document.getElementById('eq-status-text').textContent = `DSP: ${name}`;
  document.getElementById('autoeq-selected-name').textContent = name;
  document.getElementById('autoeq-preview').classList.remove('hidden');
  drawEqGraph(bands);
}

// Restore saved AutoEQ device preset on startup
(() => {
  try {
    const saved = JSON.parse(localStorage.getItem('poweramp_autoeq_saved') || 'null');
    if (saved && saved.bands) applyAutoEqData(saved);
  } catch (_) {}
})();

// Live AutoEQ Suggestions Dropdown
let autoEqDebounce = null;
const autoEqInput = document.getElementById('autoeq-search');
const autoEqDrop = document.getElementById('autoeq-dropdown');

autoEqInput.addEventListener('input', () => {
  clearTimeout(autoEqDebounce);
  const q = autoEqInput.value.trim();
  if (q.length < 2) {
    autoEqDrop.classList.add('hidden');
    return;
  }
  autoEqDebounce = setTimeout(async () => {
    const groups = await window.powerampAPI.searchAutoEq(q);
    autoEqDrop.innerHTML = '';
    if (!groups || groups.length === 0) {
      autoEqDrop.classList.add('hidden');
      return;
    }
    groups.slice(0, 8).forEach(g => {
      const item = document.createElement('div');
      item.className = 'queue-item';
      item.innerHTML = `
        <div class="queue-meta">
          <div class="queue-title">${g.device}</div>
          <div class="queue-artist">${g.presets.length} preset(s) available</div>
        </div>
      `;
      item.onclick = () => {
        autoEqInput.value = g.device;
        autoEqDrop.classList.add('hidden');
        runAutoEqSearch();
      };
      autoEqDrop.appendChild(item);
    });
    autoEqDrop.classList.remove('hidden');
  }, 220);
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.autoeq-search-row')) autoEqDrop.classList.add('hidden');
});

// Remove Music Folder
document.getElementById('btn-remove-folder').onclick = async () => {
  localStorage.removeItem('poweramp_last_folder');
  localStorage.removeItem('poweramp_last_song_path');
  await window.powerampAPI.clearCache();
  audio.pause();
  audio.src = '';
  tracks = [];
  filteredTracks = [];
  currentIndex = -1;
  document.getElementById('track-count').textContent = '0';
  document.getElementById('library-folder-label').textContent = 'No folder selected';
  document.getElementById('mini-player').classList.add('hidden');
  updatePlayIcon(false);
  renderLibrary();
  renderAlbums();
  renderAlbumFlow();
  renderHome();
};
