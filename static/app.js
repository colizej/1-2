/* ===== ANALYTICS =====
   Счётчики (Метрика 108311751 и GA4 G-1D6J41RLMG) подключает static/consent.js —
   и только после согласия пользователя. Обёртка одна на оба — цели заводятся
   в Метрике как «JavaScript-событие» с идентификатором, равным первому аргументу.
   Если счётчик не загружен (нет согласия, блокировщик, офлайн), вызов молча
   пропускается: аналитика не имеет права ронять таймер. */
const YM_COUNTER_ID = 108311751;

function track(goal, params) {
  try { if (typeof ym === 'function') ym(YM_COUNTER_ID, 'reachGoal', goal, params); } catch {}
  try { if (typeof gtag === 'function') gtag('event', goal, params); } catch {}
}

/* ===== AUDIO ENGINE ===== */
let audioCtx = null;

/* ===== WAKE LOCK ===== */
let _wakeLock = null;
async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try { _wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
function releaseWakeLock() {
  if (_wakeLock) { _wakeLock.release(); _wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (timer && timer.phase && timer.phase !== 'idle' && timer.phase !== 'done') {
      requestWakeLock();
    }
  } else {
    releaseWakeLock();
  }
});

function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

// AudioBuffers for beeps — decoded once, played via BufferSource for sample-accurate timing
// fetch + decodeAudioData do NOT require a user gesture — load immediately at page start
const _beepBuffers = {};
let _beepBuffersReady = false;
let _beepBuffersPromise = null;

function loadBeepBuffers() {
  if (_beepBuffersPromise) return _beepBuffersPromise;
  const ctx = getAudioCtx();
  const files = {
    tick: 'sounds/beep_tick.m4a',
    go:   'sounds/beep_go.m4a',
    warn: 'sounds/beep_warn.m4a',
    end:  'sounds/beep_end.m4a',
  };
  _beepBuffersPromise = Promise.all(
    Object.entries(files).map(async ([key, url]) => {
      try {
        const resp = await fetch(url);
        const ab = await resp.arrayBuffer();
        _beepBuffers[key] = await ctx.decodeAudioData(ab);
      } catch (e) { console.warn('beep load failed:', key, e); }
    })
  ).then(() => { _beepBuffersReady = true; });
  return _beepBuffersPromise;
}

function playBeepBuffer(key) {
  const ctx = getAudioCtx();
  const buf = _beepBuffers[key];
  if (!buf || ctx.state !== 'running') return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const gain = ctx.createGain();
  gain.gain.value = 0.85;
  src.connect(gain);
  gain.connect(ctx.destination);
  src.start(ctx.currentTime);
}

let _ctxResumePromise = null;

function unlockAudioSync() {
  // Create AudioContext inside gesture handler — required on iOS Safari
  const ctx = getAudioCtx();
  // Play silent buffer synchronously to unlock audio output on iOS
  const buf = ctx.createBuffer(1, 1, 22050);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start(0);
  _ctxResumePromise = ctx.resume();
  // Start loading beep buffers now that context exists inside a gesture
  loadBeepBuffers();
}

// Pre-unlock on first touch anywhere on page
function _preUnlock() {
  unlockAudioSync();
  document.removeEventListener('touchend', _preUnlock);
  document.removeEventListener('click', _preUnlock);
}
document.addEventListener('touchend', _preUnlock, { passive: true });
document.addEventListener('click',    _preUnlock, { passive: true });

function flashTick() {
  const el = document.getElementById('tick-flash');
  if (!el) return;
  el.classList.remove('active');
  void el.offsetWidth;
  el.classList.add('active');
}

function beepTick()  { flashTick(); playBeepBuffer('tick'); }
function beepGo()    { playBeepBuffer('go'); }
function beepWarn()  { playBeepBuffer('warn'); }
function beepEnd()   { playBeepBuffer('end'); }

/* ===== DEMO MUSIC INSTALL ===== */
// Демо-музыка (5,6 МБ на три трека, моно 64 кбит/с) нужна далеко не всем, поэтому
// грузится только когда без неё не обойтись: при открытии тренировки, которая
// на неё рассчитывает, при превью в редакторе и в момент воспроизведения.
// 'ready' — уже в IndexedDB, 'pending' — качается или ещё не начинали,
// 'failed' — не смогли (офлайн, ошибка сети); следующий вызов пробует снова.
let _demoMusicState = localStorage.getItem('odindva_demo_v5') ? 'ready' : 'pending';
let _demoMusicPromise = null;

/** Дождаться демо-музыки. Повторные вызовы переиспользуют одну загрузку. */
function ensureDemoMusic() {
  if (_demoMusicState === 'ready') return Promise.resolve();
  if (!_demoMusicPromise) _demoMusicPromise = installDemoMusicIfNeeded();
  return _demoMusicPromise;
}

/** Нужна ли тренировке демо-музыка: хоть одна незаглушённая фаза без своего трека. */
function workoutUsesDemo(w) {
  if (!w || w.musicDisabled) return false;
  return (!w.musicMutedWork && !w.musicName)
      || (!w.musicMutedRest && !w.musicNameRest)
      || (!w.musicMutedFin  && !w.musicNameFin);
}

async function installDemoMusicIfNeeded() {
  if (localStorage.getItem('odindva_demo_v5')) { _demoMusicState = 'ready'; return; }
  _demoMusicState = 'pending';
  const map = {
    work:     'sounds/demo_work.m4a',
    rest:     'sounds/demo_relaxe.m4a',
    fin:      'sounds/demo_fin.m4a',
  };
  try {
    for (const [phase, path] of Object.entries(map)) {
      const resp = await fetch(path);
      if (!resp.ok) throw new Error(`fetch ${path} — ${resp.status}`);
      const blob = await resp.blob();
      await saveMusicBlob('_demo', phase, blob);
    }
    localStorage.removeItem('odindva_demo_v1');
    localStorage.removeItem('odindva_demo_v2');
    localStorage.removeItem('odindva_demo_v3');
    localStorage.removeItem('odindva_demo_v4');
    localStorage.setItem('odindva_demo_v5', '1');
    _demoMusicState = 'ready';
  } catch (e) {
    console.warn('Demo music install failed:', e);
    _demoMusicState = 'failed';
    _demoMusicPromise = null;   // следующий ensureDemoMusic() попробует снова
  }
}

/* ===== MUSIC STORAGE (IndexedDB) ===== */
const MUSIC_DB_NAME = 'odindva_music';
const MUSIC_STORE   = 'tracks';

function openMusicDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MUSIC_DB_NAME, 1);
    req.onupgradeneeded = (e) => e.target.result.createObjectStore(MUSIC_STORE);
    req.onsuccess  = (e) => resolve(e.target.result);
    req.onerror    = ()  => reject(req.error);
  });
}

async function saveMusicBlob(workoutId, phase, blob) {
  try {
    const db = await openMusicDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(MUSIC_STORE, 'readwrite');
      tx.objectStore(MUSIC_STORE).put(blob, `${workoutId}_${phase}`);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
      showToast('Не хватает места для сохранения музыки');
    }
    throw e;
  }
}

async function loadMusicBlob(workoutId, phase) {
  const db = await openMusicDB();
  return new Promise((resolve) => {
    const req = db.transaction(MUSIC_STORE, 'readonly')
                  .objectStore(MUSIC_STORE).get(`${workoutId}_${phase}`);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror   = () => resolve(null);
  });
}

async function deleteMusicBlob(workoutId, phase) {
  const db = await openMusicDB();
  return new Promise((resolve) => {
    const tx = db.transaction(MUSIC_STORE, 'readwrite');
    tx.objectStore(MUSIC_STORE).delete(`${workoutId}_${phase}`);
    tx.oncomplete = resolve;
    tx.onerror    = resolve; // best-effort
  });
}

function deleteAllMusicBlobs(workoutId) {
  ['work', 'rest', 'fin'].forEach(p => deleteMusicBlob(workoutId, p));
}

/* ===== MUSIC PLAYER (Web Audio API — gapless loop with auto-trim silence) ===== */
let _musicSource = null;
let _musicGainNode = null;
const _musicBufferCache = new Map();  // key → AudioBuffer
const _phaseSavedTimes = new Map();   // key → saved playback offset (seconds)
let _phaseCurrentKey = null;
let _musicCtxTimeAtStart = 0;
let _musicOffsetAtStart = 0;
// Загрузка и декодирование трека асинхронны. Пока они идут, фаза может смениться,
// а тренировка — остановиться; тогда готовый трек запускать уже нельзя. Каждый
// запуск/стоп поднимает поколение, и отставший вызов видит, что он устарел.
let _musicGeneration = 0;

// Find last non-silent sample → use as loopEnd to skip trailing silence
function _calcLoopEnd(buffer) {
  const data = buffer.getChannelData(0);
  const thresh = 0.001;
  let last = data.length - 1;
  while (last > 0 && Math.abs(data[last]) < thresh) last--;
  return (last + 1) / buffer.sampleRate;
}

function _getMusicGain() {
  if (!_musicGainNode) {
    const ctx = getAudioCtx();
    _musicGainNode = ctx.createGain();
    _musicGainNode.gain.value = 0.6;
    _musicGainNode.connect(ctx.destination);
  }
  return _musicGainNode;
}

// Декодированный трек весит много (4 минуты моно ≈ 45 МБ, стерео — вдвое больше),
// поэтому держим не больше двух: текущую фазу и ту, с которой чередуемся.
function _cacheMusicBuffer(key, buffer) {
  _musicBufferCache.set(key, buffer);
  if (_musicBufferCache.size > 2) {
    for (const k of _musicBufferCache.keys()) {
      if (k !== key && k !== _phaseCurrentKey) { _musicBufferCache.delete(k); break; }
    }
  }
}

async function _loadMusicBuffer(workoutId, phase) {
  const key = `${workoutId}_${phase}`;
  if (_musicBufferCache.has(key)) return { buffer: _musicBufferCache.get(key), key };
  let blob = await loadMusicBlob(workoutId, phase);
  if (!blob) {
    await ensureDemoMusic();  // могли дойти сюда раньше, чем докачалось
    blob = await loadMusicBlob('_demo', phase);
  }
  if (!blob) return null;
  const ctx = getAudioCtx();
  const arrayBuf = await blob.arrayBuffer();
  const buffer = await ctx.decodeAudioData(arrayBuf);
  _cacheMusicBuffer(key, buffer);
  return { buffer, key };
}

function _currentMusicPosition() {
  if (!_phaseCurrentKey || !_musicSource) return 0;
  const ctx = getAudioCtx();
  const buf = _musicBufferCache.get(_phaseCurrentKey);
  const loopEnd = buf ? _calcLoopEnd(buf) : 1;
  return (_musicOffsetAtStart + (ctx.currentTime - _musicCtxTimeAtStart)) % loopEnd;
}

function _stopMusicSource() {
  if (!_musicSource) return;
  _musicSource.onended = null;
  try { _musicSource.stop(); } catch (e) {}
  _musicSource = null;
}

async function playPhaseMusic(workoutId, phase) {
  const generation = ++_musicGeneration;
  const _ww = state.workouts.find(x => String(x.id) === String(workoutId));
  if (_ww && _ww.musicDisabled) return;
  // Per-phase mute: save position of outgoing track, stop, skip
  const muteKey = { work: 'musicMutedWork', rest: 'musicMutedRest', fin: 'musicMutedFin' }[phase];
  if (_ww && muteKey && _ww[muteKey]) {
    if (_phaseCurrentKey && _musicSource) {
      _phaseSavedTimes.set(_phaseCurrentKey, _currentMusicPosition());
    }
    _stopMusicSource();
    _phaseCurrentKey = null;
    return;
  }

  const key = `${workoutId}_${phase}`;

  // Same phase already playing — nothing to do
  if (_phaseCurrentKey === key && _musicSource) return;

  // Save position of outgoing phase
  if (_phaseCurrentKey && _musicSource) {
    _phaseSavedTimes.set(_phaseCurrentKey, _currentMusicPosition());
  }

  // Stop current source
  _stopMusicSource();

  let result = null;
  try { result = await _loadMusicBuffer(workoutId, phase); }
  catch (e) { console.warn('music load failed:', e); }
  if (!result) return;
  const { buffer } = result;

  const ctx = getAudioCtx();
  if (ctx.state === 'suspended') await ctx.resume();
  // Пока грузили — фаза сменилась, тренировку поставили на паузу или остановили
  if (generation !== _musicGeneration) return;

  const loopEnd = _calcLoopEnd(buffer);
  const offset = (_phaseSavedTimes.get(key) || 0) % loopEnd;

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = 0;
  source.loopEnd = loopEnd;
  source.connect(_getMusicGain());

  _musicSource = source;
  _phaseCurrentKey = key;
  _musicOffsetAtStart = offset;
  _musicCtxTimeAtStart = ctx.currentTime;
  source.start(0, offset);
}

function stopPhaseMusic() {
  _musicGeneration++;
  _stopMusicSource();
  _phaseCurrentKey = null;
  _phaseSavedTimes.clear();
  _musicBufferCache.clear();
  _musicOffsetAtStart = 0;
  _musicCtxTimeAtStart = 0;
}

function pausePhaseMusic() {
  _musicGeneration++;   // трек, который ещё грузится, после паузы стартовать не должен
  if (!_musicSource || !_phaseCurrentKey) return;
  _phaseSavedTimes.set(_phaseCurrentKey, _currentMusicPosition());
  _stopMusicSource();
}

function resumePhaseMusic() {
  if (!_phaseCurrentKey || _musicSource) return;
  const buf = _musicBufferCache.get(_phaseCurrentKey);
  if (!buf) return;
  _musicGeneration++;
  const ctx = getAudioCtx();
  const loopEnd = _calcLoopEnd(buf);
  const offset = (_phaseSavedTimes.get(_phaseCurrentKey) || 0) % loopEnd;

  const source = ctx.createBufferSource();
  source.buffer = buf;
  source.loop = true;
  source.loopStart = 0;
  source.loopEnd = loopEnd;
  source.connect(_getMusicGain());

  _musicSource = source;
  _musicOffsetAtStart = offset;
  _musicCtxTimeAtStart = ctx.currentTime;
  source.start(0, offset);
}

/* ===== APP STATE ===== */
const state = {
  workouts: [],
  editing: null,
  exercises: [],
};

// Timer runtime state
const timer = {
  workout: null,
  currentRound: 0,
  currentExIdx: 0,
  phase: 'idle',     // idle | prep | work | rest | done
  timeLeft: 0,
  phaseTotal: 0,     // длительность текущей фазы — для заполнения круга
  prepLeft: 0,
  totalElapsed: 0,
  intervalId: null,
  startTs: null,
  log: [],
  paused: false,
  starting: false,   // ждём разблокировки аудио после первого тапа
  session: 0,        // растёт при каждом старте/остановке: отсекает отставшие колбэки
};

/* ===== LIMITS & NORMALISATION ===== */
const LIMITS = {
  duration: { min: 5, max: 1200, def: 30 },
  rest:     { min: 0, max: 300,  def: 15 },
  prepTime: { min: 3, max: 30,   def: 3 },
  sets:     { min: 1, max: 10,   def: 1 },
  setRest:  { min: 0, max: 300,  def: 60 },
  name:     80,
};

function clampNum(v, { min, max, def }) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/* ===== ПОДХОДЫ =====
   sets — сколько раз пройти весь список упражнений, setRest — отдых между
   подходами: он заменяет отдых после последнего упражнения подхода. После
   последнего подхода — обычный отдых упражнения, как без подходов. Раунд —
   сквозной номер интервала работы: 0 … exercises.length × sets − 1. */
const workoutSets = (w) => Math.max(1, w.sets || 1);
const totalRounds = (w) => w.exercises.length * workoutSets(w);
const exDuration = (w, ex) => (ex && ex.duration) || w.work || 0;
const exRest = (w, ex) => (ex && ex.rest !== undefined ? ex.rest : w.rest) || 0;

/** Отдых после раунда roundIdx и признак, что это отдых между подходами. */
function restAfterRound(w, roundIdx) {
  const n = w.exercises.length;
  const exIdx = roundIdx % n;
  const betweenSets = exIdx === n - 1 && Math.floor(roundIdx / n) < workoutSets(w) - 1;
  return betweenSets
    ? { rest: w.setRest || 0, betweenSets: true }
    : { rest: exRest(w, w.exercises[exIdx]), betweenSets: false };
}

/** Полная длительность тренировки в секундах, вместе с подготовкой. */
function workoutTotalSec(w) {
  let total = w.prepTime || 0;
  for (let r = 0, n = totalRounds(w); r < n; r++) {
    total += exDuration(w, w.exercises[r % w.exercises.length]) + restAfterRound(w, r).rest;
  }
  return total;
}

/** «8 упражнений» или «8 упражнений × 3». */
function exercisesSummary(w) {
  const base = plural(w.exercises.length, 'упражнение', 'упражнения', 'упражнений');
  return workoutSets(w) > 1 ? `${base} × ${workoutSets(w)}` : base;
}

function roundLabel(w, roundIdx) {
  const n = w.exercises.length;
  const pos = `${(roundIdx % n) + 1}/${n}`;
  // С подходами — коротко: длинная строка выталкивает название тренировки в шапке
  return workoutSets(w) > 1 ? `Подход ${Math.floor(roundIdx / n) + 1}/${workoutSets(w)} · ${pos}` : `Упражнение ${pos}`;
}

/**
 * Привести тренировку к той форме, с которой работает приложение. Через эту
 * функцию проходит всё, что пришло извне (импорт, «Поделиться») и всё, что
 * читается из localStorage: числа становятся числами в допустимых пределах,
 * строки — строками, лишние поля отбрасываются. Без этого чужой JSON мог
 * подложить в поле `intervals` разметку, а она вставлялась в innerHTML.
 * keepMusic — оставить названия треков (своим данным верим: блобы есть в IndexedDB;
 * у импортированных музыки нет, и названия только вводили бы в заблуждение).
 */
function sanitizeWorkout(raw, { keepMusic = false } = {}) {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !Array.isArray(raw.exercises)) return null;
  const exercises = raw.exercises
    .filter(e => e && typeof e === 'object')
    .map((e, i) => ({
      id: i + 1,
      name: String(e.name || '').trim().slice(0, LIMITS.name) || `Упражнение ${i + 1}`,
      duration: clampNum(e.duration, LIMITS.duration),
      rest: clampNum(e.rest, LIMITS.rest),
    }));
  if (exercises.length === 0) {
    exercises.push({ id: 1, name: 'Упражнение', duration: LIMITS.duration.def, rest: LIMITS.rest.def });
  }
  const id = (typeof raw.id === 'number' && Number.isFinite(raw.id)) || typeof raw.id === 'string'
    ? raw.id : Date.now();
  const str = v => (typeof v === 'string' && v ? v.slice(0, 120) : null);
  return {
    id,
    name: raw.name.trim().slice(0, LIMITS.name) || 'Тренировка',
    exercises,
    intervals: exercises.length,
    work: clampNum(raw.work, LIMITS.duration),
    rest: clampNum(raw.rest, LIMITS.rest),
    prepTime: clampNum(raw.prepTime, LIMITS.prepTime),
    sets:     clampNum(raw.sets, LIMITS.sets),
    setRest:  clampNum(raw.setRest, LIMITS.setRest),
    musicDisabled:  !!raw.musicDisabled,
    musicMutedWork: !!raw.musicMutedWork,
    musicMutedRest: !!raw.musicMutedRest,
    musicMutedFin:  !!raw.musicMutedFin,
    musicName:      keepMusic ? str(raw.musicName)     : null,
    musicNameRest:  keepMusic ? str(raw.musicNameRest) : null,
    musicNameFin:   keepMusic ? str(raw.musicNameFin)  : null,
    icon: ICON_KEYS.includes(raw.icon) ? raw.icon : ICON_KEYS[Math.floor(Math.random() * ICON_KEYS.length)],
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

/* ===== STORAGE ===== */
function saveWorkouts() {
  localStorage.setItem('odindva_workouts', JSON.stringify(state.workouts));
}

function loadWorkouts() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('odindva_workouts')) || []; } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  state.workouts = list.map(w => sanitizeWorkout(w, { keepMusic: true })).filter(Boolean);
}

function loadHistory() {
  try {
    const h = JSON.parse(localStorage.getItem('odindva_history') || '[]');
    return Array.isArray(h) ? h.filter(x => x && typeof x === 'object') : [];
  } catch { return []; }
}

const HISTORY_LIMIT = 500;
function saveHistory(history) {
  localStorage.setItem('odindva_history', JSON.stringify(history.slice(0, HISTORY_LIMIT)));
}

/* ===== SCREEN NAVIGATION & HISTORY ===== */
// Системная кнопка «Назад» на Android (и свайп в браузере) должна вести на
// предыдущий экран, а не закрывать приложение. При уходе с главной в историю
// браузера кладётся одна запись; popstate разбирает, что закрыть. Программный
// возврат на главную (сохранили, удалили) снимает эту запись молча.
let _popIgnore = 0;

function currentScreenId() {
  const el = document.querySelector('.screen.active');
  return el ? el.id : 'screen-home';
}

function syncHistory(id) {
  if (id === 'screen-home') return;
  if (!(history.state && history.state.odindva)) {
    try { history.pushState({ odindva: 1 }, ''); } catch {}
  }
}

function showScreen(id, slideOutCurrent = true) {
  const current = document.querySelector('.screen.active');
  const next = document.getElementById(id);
  if (!next || current === next) return;

  if (current && slideOutCurrent) {
    current.classList.add('slide-out');
    current.classList.remove('active');
    setTimeout(() => current.classList.remove('slide-out'), 400);
  } else if (current) {
    current.classList.remove('active');
  }

  next.classList.remove('slide-out');
  // force reflow
  void next.offsetWidth;
  next.classList.add('active');
  syncHistory(id);
}

/** Мгновенно показать главную (без анимации) и снять запись истории. */
function goHome() {
  const home = document.getElementById('screen-home');
  document.querySelectorAll('.screen.active').forEach(s => { if (s !== home) s.classList.remove('active'); });
  home.classList.remove('slide-out');
  home.classList.add('active');
  if (history.state && history.state.odindva) {
    _popIgnore++;
    history.back();
  }
}

/** Что значит «назад» на текущем экране. Вызывается и кнопками, и popstate. */
function handleBack() {
  switch (currentScreenId()) {
    case 'screen-create': {
      stopMusicPreview();
      const editId = document.getElementById('screen-create').dataset.editId;
      if (editId && detailWorkout && String(detailWorkout.id) === String(editId)) {
        openDetail(detailWorkout);
        return;
      }
      break;
    }
    case 'screen-timer':
      abortWorkout();
      break;
    case 'screen-results':
      stopPhaseMusic();
      renderHome();
      break;
  }
  goHome();
}

window.addEventListener('popstate', () => {
  if (_popIgnore > 0) { _popIgnore--; return; }
  handleBack();
});

/* ===== HOME ===== */
function renderHome() {
  const list = document.getElementById('workouts-list');
  const empty = document.getElementById('empty-state');

  // Remove old cards
  list.querySelectorAll('.workout-card').forEach(c => c.remove());

  if (state.workouts.length === 0) {
    empty.style.display = '';
    renderProgress();
    return;
  }
  empty.style.display = 'none';

  state.workouts.forEach((w, i) => {
    const card = document.createElement('div');
    card.className = 'workout-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.style.animationDelay = `${i * 0.05}s`;
    const total = workoutTotalSec(w);
    card.innerHTML = `
      <div class="workout-card-icon">${workoutIcon(w.icon)}</div>
      <div class="workout-card-info">
        <div class="workout-card-name">${escHtml(w.name)}</div>
        <div class="workout-card-meta">${exercisesSummary(w)} · ${fmtMin(total)} итого</div>
      </div>
      <div class="workout-card-arrow">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
      </div>
    `;

    card.addEventListener('click', () => openDetail(w));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(w); }
    });

    list.insertBefore(card, document.getElementById('programs-section'));
  });
  renderProgress();
}

function deleteWorkout(id) {
  state.workouts = state.workouts.filter(w => w.id !== id);
  saveWorkouts();
  renderHome();
}

/* ===== DETAIL SCREEN ===== */
let detailWorkout = null;

function openDetail(w) {
  detailWorkout = w;
  document.getElementById('detail-title').textContent = w.name;

  const exList = document.getElementById('detail-exercises');
  exList.innerHTML = '';
  w.exercises.forEach((ex, i) => {
    const row = document.createElement('div');
    row.className = 'detail-exercise-row';
    row.dataset.id = String(ex.id);
    const dur = ex.duration || w.work;
    const rst = ex.rest !== undefined ? ex.rest : w.rest;
    const restHtml = rst > 0
      ? `<span class="detail-ex-rest"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><path d="M17 21a9 9 0 1 1 0-18 7 7 0 1 0 0 18z"/></svg> ${fmtSec(rst)}</span>`
      : '';
    row.innerHTML = `<span class="detail-ex-drag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="16" x2="20" y2="16"/></svg></span><span class="detail-ex-num">${i + 1}</span><span class="detail-ex-name">${escHtml(ex.name)}</span><span class="detail-ex-dur">${fmtSec(dur)}</span>${restHtml}`;
    exList.appendChild(row);
  });
  // Total time row
  const totalSec = workoutTotalSec(w);
  let totalRow = document.getElementById('detail-total-row');
  if (!totalRow) {
    totalRow = document.createElement('div');
    totalRow.id = 'detail-total-row';
    totalRow.className = 'detail-total-row';
    exList.after(totalRow);
  }
  totalRow.textContent = workoutSets(w) > 1
    ? `${plural(workoutSets(w), 'подход', 'подхода', 'подходов')}, отдых между ними ${fmtSec(w.setRest || 0)} · итого ${fmtTotalTime(totalSec)}`
    : `Итого ${fmtTotalTime(totalSec)}`;

  makeSortable(exList, '.detail-exercise-row', '.detail-ex-drag', () => {
    const items = [...exList.querySelectorAll('.detail-exercise-row')];
    const newOrder = items.map(el => detailWorkout.exercises.find(ex => String(ex.id) === el.dataset.id)).filter(Boolean);
    detailWorkout.exercises = newOrder;
    items.forEach((el, i) => el.querySelector('.detail-ex-num').textContent = i + 1);
    const wi = state.workouts.findIndex(ww => ww.id === detailWorkout.id);
    if (wi !== -1) { state.workouts[wi].exercises = newOrder; saveWorkouts(); }
  });

  // Show music track name if assigned
  let musicRow = document.getElementById('detail-music-row');
  if (!musicRow) {
    musicRow = document.createElement('div');
    musicRow.id = 'detail-music-row';
    musicRow.className = 'detail-music-row';
    document.getElementById('detail-exercises').after(musicRow);
  }
  const tracks = [
    { label: 'Работа',  name: w.musicName },
    { label: 'Отдых',   name: w.musicNameRest },
    { label: 'Финиш',   name: w.musicNameFin },
  ].filter(t => t.name);

  if (w.musicDisabled) {
    musicRow.innerHTML = `<div class="detail-music-line"><span class="detail-music-beep-note">🔕 Только бип — без музыки</span></div>`;
    musicRow.style.display = 'block';
  } else if (tracks.length > 0) {
    musicRow.innerHTML = tracks.map(t => `
      <div class="detail-music-line">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
        <span class="detail-music-phase">${t.label}</span>
        <span class="detail-music-name">${escHtml(t.name)}</span>
      </div>`).join('');
    musicRow.style.display = 'block';
  } else {
    musicRow.style.display = 'none';
  }

  // Человек, скорее всего, сейчас нажмёт «Начать» — пусть демо подтянется заранее
  if (workoutUsesDemo(w)) ensureDemoMusic();

  showScreen('screen-detail');
}

/* ===== DIALOGS ===== */
function showConfirm(msg, onConfirm, { okLabel = 'Удалить', alert = false } = {}) {
  const overlay = document.getElementById('confirm-overlay');
  document.getElementById('confirm-msg').textContent = msg;
  overlay.style.display = 'flex';
  const okBtn = document.getElementById('confirm-ok');
  const cancelBtn = document.getElementById('confirm-cancel');
  okBtn.textContent = okLabel;
  okBtn.classList.toggle('confirm-btn-neutral', alert);
  cancelBtn.style.display = alert ? 'none' : '';
  function dismiss() {
    overlay.style.display = 'none';
    okBtn.removeEventListener('click', onOk);
    cancelBtn.removeEventListener('click', onCancel);
    document.removeEventListener('keydown', onKey);
  }
  function onOk() { dismiss(); if (onConfirm) onConfirm(); }
  function onCancel() { dismiss(); }
  function onKey(e) { if (e.key === 'Escape') onCancel(); }
  okBtn.addEventListener('click', onOk);
  cancelBtn.addEventListener('click', onCancel);
  document.addEventListener('keydown', onKey);
  okBtn.focus();
}

/** Сообщение с одной кнопкой — для ошибок, а не для удаления. */
function showAlert(msg) {
  showConfirm(msg, null, { okLabel: 'Понятно', alert: true });
}

function openGearSheet() {
  const overlay = document.getElementById('sheet-overlay');
  const sheet = document.getElementById('bottom-sheet');
  overlay.style.display = 'flex';
  void sheet.offsetWidth;
  sheet.classList.add('sheet-open');
}

function closeGearSheet() {
  const overlay = document.getElementById('sheet-overlay');
  const sheet = document.getElementById('bottom-sheet');
  sheet.classList.remove('sheet-open');
  setTimeout(() => { overlay.style.display = 'none'; }, 300);
}

document.getElementById('btn-detail-gear').addEventListener('click', openGearSheet);
document.getElementById('sheet-overlay').addEventListener('click', (e) => {
  if (e.target === document.getElementById('sheet-overlay')) closeGearSheet();
});
document.getElementById('sheet-export').addEventListener('click', () => {
  closeGearSheet();
  if (detailWorkout) exportWorkout(detailWorkout);
});

/** JSON-файл тренировки: без названий треков — сами треки в файл не попадают. */
function workoutExportFile(w) {
  const clean = sanitizeWorkout(w) || w;
  const data = { version: 1, exported: new Date().toISOString(), workouts: [clean] };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const date = new Date().toISOString().slice(0, 10);
  const filename = `odin-dva-${w.name.replace(/[^a-zA-Zа-яА-ЯёЁ0-9]/g, '_')}-${date}.json`;
  return { blob, filename };
}

/* ===== SHARE LINK =====
   Тренировка целиком в адресе: https://odin-dva.ru/?w=<base64url(JSON)>. Сервера
   нет, поэтому ссылка — единственный способ передать программу так, чтобы она
   открылась в один тап: тренер сделал, кинул в чат, у клиента появилась в списке.
   Формат нарочно компактный (короткие ключи, упражнения — массивы): десять
   упражнений — около 400 символов. Музыка в ссылку не попадает — только флаги. */
const SHARE_BASE = 'https://odin-dva.ru/';
const SHARE_MAX_URL = 6000;

function _b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function _b64urlDecode(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

function encodeShare(w) {
  return _b64urlEncode(JSON.stringify({
    v: 1,
    n: w.name,
    p: w.prepTime,
    e: w.exercises.map(ex => [ex.name, ex.duration, ex.rest]),
    md: w.musicDisabled ? 1 : 0,
    mm: [w.musicMutedWork ? 1 : 0, w.musicMutedRest ? 1 : 0, w.musicMutedFin ? 1 : 0],
    i: w.icon,
    // Подходы — только если их больше одного: ссылки на обычные тренировки не меняются,
    // а старая версия приложения просто пройдёт один подход
    ...(workoutSets(w) > 1 ? { s: workoutSets(w), sr: w.setRest || 0 } : {}),
  }));
}

/** Разобрать параметр ?w=. Всё проходит через sanitizeWorkout — ссылке веры не больше, чем файлу. */
function decodeShare(str) {
  try {
    const data = JSON.parse(_b64urlDecode(String(str)));
    if (!data || data.v !== 1 || !Array.isArray(data.e)) return null;
    const mm = Array.isArray(data.mm) ? data.mm : [];
    return sanitizeWorkout({
      id: Date.now(),
      name: data.n,
      prepTime: data.p,
      exercises: data.e.map(e => Array.isArray(e) ? { name: e[0], duration: e[1], rest: e[2] } : e),
      musicDisabled: !!data.md,
      musicMutedWork: !!mm[0],
      musicMutedRest: !!mm[1],
      musicMutedFin:  !!mm[2],
      icon: data.i,
      sets: data.s,
      setRest: data.sr,
    });
  } catch { return null; }
}

function buildShareUrl(w) {
  return `${SHARE_BASE}?w=${encodeShare(w)}`;
}

document.getElementById('sheet-share').addEventListener('click', async () => {
  closeGearSheet();
  if (!detailWorkout) return;
  const w = detailWorkout;
  const url = buildShareUrl(w);
  if (url.length > SHARE_MAX_URL) {
    showAlert('Тренировка слишком длинная для ссылки — используйте «Экспортировать»');
    return;
  }
  track('workout_share', { exercises: w.exercises.length });
  const text = `Тренировка «${w.name}» в ОДИН·ДВА — открой ссылку, и она появится у тебя в списке`;
  if (navigator.share) {
    try {
      await navigator.share({ title: `${w.name} — ОДИН·ДВА`, text, url });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      // share не удался — падаем в буфер обмена
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('Ссылка скопирована');
  } catch {
    window.prompt('Скопируйте ссылку на тренировку', url);
  }
});

/** Открыли сайт по ссылке с ?w= — предложить добавить тренировку. */
/** Что делает тренировку той же самой: название, подготовка и упражнения. */
function workoutSignature(w) {
  return JSON.stringify([w.name, w.prepTime || 0, w.exercises.map(e => [e.name, e.duration, e.rest]),
    workoutSets(w), workoutSets(w) > 1 ? w.setRest || 0 : 0]);
}

function handleShareLink() {
  let raw = null;
  try { raw = new URLSearchParams(location.search).get('w'); } catch { return; }
  if (!raw) return;
  // Адрес чистим сразу: перезагрузка не должна предлагать то же самое снова
  try { history.replaceState(null, '', location.pathname); } catch {}
  offerSharedWorkout(raw, 'link');
}

/** Предложить добавить тренировку из параметра ?w= (ссылка или карточка программы). */
function offerSharedWorkout(raw, source) {
  const w = decodeShare(raw);
  if (!w) {
    showAlert('Ссылка на тренировку повреждена или устарела');
    return;
  }
  // Та же тренировка уже в списке (например, второй раз нажали «Открыть в таймере»
  // на странице с программами) — не плодим копии, а открываем её.
  const sig = workoutSignature(w);
  const existing = state.workouts.find(x => workoutSignature(x) === sig);
  if (existing) {
    openDetail(existing);
    showToast('Эта тренировка уже в списке');
    return;
  }
  showConfirm(
    `Добавить тренировку «${w.name}»?\n${exercisesSummary(w)} · ${fmtTotalTime(workoutTotalSec(w))}`,
    () => {
      while (state.workouts.some(x => String(x.id) === String(w.id))) w.id += 1;
      state.workouts.unshift(w);
      saveWorkouts();
      renderHome();
      track('workout_import_link', { exercises: w.exercises.length, source });
      vibrate([30, 30, 30]);
      openDetail(w);
      showToast('Тренировка добавлена');
    },
    { okLabel: 'Добавить' }
  );
}
document.getElementById('sheet-cancel').addEventListener('click', closeGearSheet);

document.getElementById('sheet-delete').addEventListener('click', () => {
  if (!detailWorkout) return;
  const w = detailWorkout;
  closeGearSheet();
  setTimeout(() => {
    const n = historyCountFor(w);
    // Журнал тренировок — отдельно от самой тренировки: удаление программы не стирает
    // то, что уже сделано. Но говорим об этом прямо, иначе выглядит как недоделка.
    const note = n ? `\nИстория (${plural(n, 'сессия', 'сессии', 'сессий')}) останется в «Прогрессе» — удалить её можно там.` : '';
    showConfirm(`Удалить «${w.name}»?${note}`, () => {
      deleteAllMusicBlobs(w.id);
      deleteWorkout(w.id);
      goHome();
      renderHome();
      showToast('Тренировка удалена');
    });
  }, 320);
});

document.getElementById('sheet-edit').addEventListener('click', () => {
  closeGearSheet();
  if (!detailWorkout) return;
  openEditScreen(detailWorkout);
});

document.getElementById('btn-detail-edit').addEventListener('click', () => {
  if (detailWorkout) openEditScreen(detailWorkout);
});

document.getElementById('sheet-duplicate').addEventListener('click', () => {
  closeGearSheet();
  if (!detailWorkout) return;
  const dup = JSON.parse(JSON.stringify(detailWorkout));
  dup.id = Date.now();
  dup.name = 'Дубликат — ' + detailWorkout.name;
  dup.exercises.forEach(ex => { ex.id = Date.now() + Math.random(); });
  state.workouts.push(dup);
  saveWorkouts();
  renderHome();
  goHome();
  vibrate([20, 50, 20]);
  showToast('Дубликат создан');
});

document.getElementById('btn-back-detail').addEventListener('click', handleBack);

document.getElementById('btn-start-workout').addEventListener('click', () => {
  if (detailWorkout) startWorkout(detailWorkout);
});

/* ===== EDIT WORKOUT ===== */
function openEditScreen(w) {
  formSettings = { intervals: 0, work: w.work || 30, rest: w.rest || 15, prepTime: w.prepTime || 3,
    sets: workoutSets(w), setRest: w.setRest !== undefined ? w.setRest : LIMITS.setRest.def };
  formExercises = [];
  resetFormMusic();
  formMusicDisabled = w.musicDisabled || false;
  formMusicMuted = { work: w.musicMutedWork || false, rest: w.musicMutedRest || false, fin: w.musicMutedFin || false };
  setFormMusicUI('work',     w.musicName         || null);
  setFormMusicUI('rest',     w.musicNameRest     || null);
  setFormMusicUI('fin',      w.musicNameFin      || null);
  updateMusicDisabledUI();
  updateMusicMuteUI();

  document.getElementById('workout-name').value = w.name;
  document.getElementById('exercises-list').innerHTML = '';
  // Use addExercise to populate rows (handles duration controls + formExercises sync)
  w.exercises.forEach(ex => addExercise(ex.name, ex.duration || w.work, ex.rest !== undefined ? ex.rest : w.rest, true));

  updateStepperDisplay();
  // Mark as editing
  document.getElementById('screen-create').dataset.editId = w.id;
  document.getElementById('create-screen-title').textContent = w.name;
  document.getElementById('btn-save-workout').textContent = 'Сохранить';
  showScreen('screen-create');
}

/* ===== PROGRESS ===== */
const RU_DAYS = ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];
const RU_MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];

const WORKOUT_ICONS = {
  zap:      '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  flame:    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  target:   '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  star:     '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  heart:    '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  trophy:   '<line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/><path d="M7 4H17l-2 9H9L7 4z"/><path d="M5 4H3v6h2"/><path d="M19 4H21v6h-2"/>',
  sun:      '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
};
const ICON_KEYS = Object.keys(WORKOUT_ICONS);

function workoutIcon(key, size = 22) {
  const paths = WORKOUT_ICONS[key] || WORKOUT_ICONS.zap;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="${size}" height="${size}">${paths}</svg>`;
}

function fmtTotalTime(s) {
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
  }
  const m = Math.floor(s / 60);
  return m > 0 ? `${m} мин` : `${s} с`;
}

let progressDetailWorkout = null; // workout name key for current detail

// История группируется по id тренировки; у старых записей id нет — там по названию.
function historyGroupKey(item) {
  return item.workoutId != null ? `id:${item.workoutId}` : `name:${item.workoutName}`;
}

function renderProgress() {
  renderPrograms();
  const list = document.getElementById('workouts-list');
  if (!list) return;
  const old = list.querySelector('.progress-section');
  if (old) old.remove();

  const history = loadHistory();
  if (history.length === 0) return;

  // Group by workout (newest record first — its name is the current one)
  const groups = {};
  history.forEach((item, idx) => {
    const key = historyGroupKey(item);
    if (!groups[key]) {
      groups[key] = {
        key,
        name: item.workoutName,
        icon: item.icon || 'zap',
        sessions: [],
        totalTime: 0,
        totalExercises: 0,
        lastDate: item.date,
      };
    }
    groups[key].sessions.push({ ...item, origIdx: idx });
    groups[key].totalTime += item.totalTime || 0;
    groups[key].totalExercises += item.exercises || 0;
  });

  const cards = Object.values(groups).sort(
    (a, b) => new Date(b.lastDate) - new Date(a.lastDate)
  );

  // Grand totals for header
  const grandSessions = history.length;
  const grandTime = history.reduce((acc, item) => acc + (item.totalTime || 0), 0);

  const section = document.createElement('div');
  section.className = 'progress-section';

  const header = document.createElement('div');
  header.className = 'progress-header';
  header.innerHTML = `
    <span class="progress-header-title">Прогресс</span>
    <span class="progress-header-stats">${plural(grandSessions, 'сессия', 'сессии', 'сессий')} · ${fmtTotalTime(grandTime)}</span>
  `;
  section.appendChild(header);

  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'progress-cards';
  section.appendChild(rowsWrap);

  const RU_MONTHS_SHORT = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

  cards.forEach((group) => {
    const d = new Date(group.lastDate);
    const sessWord = pluralWord(group.sessions.length, 'сессия', 'сессии', 'сессий');

    const card = document.createElement('div');
    card.className = 'progress-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.innerHTML = `
      <div class="pcard-top">
        <span class="pcard-sessions">${group.sessions.length}</span>
        <span class="pcard-sessions-label">${sessWord}</span>
      </div>
      <div class="pcard-name">${escHtml(group.name)}</div>
      <div class="pcard-bottom">
        <span class="pcard-time">${fmtTotalTime(group.totalTime)}</span>
        <span class="pcard-date">${d.getDate()} ${RU_MONTHS_SHORT[d.getMonth()]}</span>
      </div>
    `;
    card.addEventListener('click', () => openProgressDetail(group));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProgressDetail(group); }
    });
    rowsWrap.appendChild(card);
  });

  list.insertBefore(section, document.getElementById('programs-section'));
}

/* ===== ГОТОВЫЕ ПРОГРАММЫ =====
   Карточки лежат в index.html ссылками /?w=… — href пишет scripts/content-workouts.mjs,
   check.mjs сверяет. Здесь только иконка, длительность и отметка «уже в списке»;
   нажатие разбирает ссылку на месте: без перехода, без перезагрузки и без сети. */
function programParam(a) {
  try { return new URL(a.getAttribute('href'), location.href).searchParams.get('w'); } catch { return null; }
}

function renderPrograms() {
  const section = document.getElementById('programs-section');
  if (!section) return;
  const have = new Set(state.workouts.map(workoutSignature));
  section.querySelectorAll('a.program-card').forEach(a => {
    const w = decodeShare(programParam(a));
    if (!w) { a.hidden = true; return; }
    const sets = workoutSets(w);
    a.querySelector('.prog-icon').innerHTML = workoutIcon(w.icon, 18);
    a.querySelector('.prog-name').textContent = w.name;
    a.querySelector('.prog-meta').textContent =
      `${w.exercises.length} упр.${sets > 1 ? ` × ${sets}` : ''} · ${fmtTotalTime(workoutTotalSec(w))}`;
    const added = have.has(workoutSignature(w));
    a.classList.toggle('added', added);   // «уже в списке» читается из .prog-check
  });
}

document.getElementById('programs-section').addEventListener('click', (e) => {
  const a = e.target.closest('a.program-card');
  if (!a) return;
  e.preventDefault();
  const raw = programParam(a);
  if (raw) offerSharedWorkout(raw, 'programs');
});

/* ===== ШТОРКА «О ПРИЛОЖЕНИИ» ===== */
let _aboutReturnFocus = null;
function openAboutSheet() {
  const overlay = document.getElementById('about-overlay');
  const sheet = document.getElementById('about-sheet');
  _aboutReturnFocus = document.activeElement;
  overlay.style.display = 'flex';
  sheet.scrollTop = 0;
  void sheet.offsetWidth;
  sheet.classList.add('sheet-open');
  document.getElementById('btn-about').setAttribute('aria-expanded', 'true');
  setTimeout(() => document.getElementById('about-close').focus({ preventScroll: true }), 320);
}
function closeAboutSheet() {
  const overlay = document.getElementById('about-overlay');
  if (overlay.style.display === 'none') return;
  document.getElementById('about-sheet').classList.remove('sheet-open');
  document.getElementById('btn-about').setAttribute('aria-expanded', 'false');
  setTimeout(() => { overlay.style.display = 'none'; }, 300);
  if (_aboutReturnFocus && _aboutReturnFocus.focus) _aboutReturnFocus.focus({ preventScroll: true });
}
document.getElementById('btn-about').addEventListener('click', openAboutSheet);
document.getElementById('btn-programs-more').addEventListener('click', openAboutSheet);
document.getElementById('about-close').addEventListener('click', closeAboutSheet);
document.getElementById('about-overlay').addEventListener('click', (e) => {
  if (e.target.id === 'about-overlay') closeAboutSheet();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAboutSheet(); });

function deleteHistoryItem(id) {
  const history = loadHistory();
  const idx = history.findIndex(item => item.id === id);
  if (idx !== -1) history.splice(idx, 1);
  saveHistory(history);
}

/** Сколько записей в «Прогрессе» у тренировки (история ведётся по id тренировки). */
function historyCountFor(workout) {
  const key = historyGroupKey({ workoutId: workout.id, workoutName: workout.name });
  return loadHistory().filter(item => historyGroupKey(item) === key).length;
}

function deleteHistoryGroup(key) {
  saveHistory(loadHistory().filter(item => historyGroupKey(item) !== key));
}

function openProgressDetail(group) {
  progressDetailWorkout = group.key;
  document.getElementById('btn-pdet-clear').onclick = () => {
    showConfirm(`Удалить всю историю «${group.name}»?\n${plural(group.sessions.length, 'запись', 'записи', 'записей')} — без возможности восстановить.`, () => {
      deleteHistoryGroup(group.key);
      renderProgress();
      goHome();
      showToast('История удалена');
    });
  };

  document.getElementById('pdet-header-icon').innerHTML = workoutIcon(group.icon, 20);
  document.getElementById('pdet-header-name').textContent = group.name;

  document.getElementById('pdet-sum-sessions').textContent = group.sessions.length;
  document.getElementById('pdet-sum-time').textContent = fmtMin(group.totalTime);
  document.getElementById('pdet-sum-ex').textContent = group.totalExercises;

  const tbody = document.getElementById('pdet-tbody');
  tbody.innerHTML = '';

  const RU_DAYS_SHORT = ['вс','пн','вт','ср','чт','пт','сб'];
  const RU_MONTHS_SHORT = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

  group.sessions.forEach(session => {
    const d = new Date(session.date);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const dateMain = `${d.getDate()} ${RU_MONTHS_SHORT[d.getMonth()]}`;
    const dateSub = `${RU_DAYS_SHORT[d.getDay()]} ${hh}:${mm}`;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="pdet-td-date">
        ${dateMain}
        <div class="pdet-td-date-sub">${dateSub}</div>
      </td>
      <td class="pdet-td-time">${fmtMin(session.totalTime)}</td>
      <td class="pdet-td-ex">${Number(session.exercises) || 0}</td>
      <td class="pdet-td-del">
        <button class="pdet-del-btn" aria-label="Удалить запись">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
        </button>
      </td>
    `;
    tr.querySelector('.pdet-del-btn').addEventListener('click', () => {
      showConfirm('Удалить запись?', () => {
        deleteHistoryItem(session.id);
        tr.style.transition = 'opacity 0.2s';
        tr.style.opacity = '0';
        setTimeout(() => {
          tr.remove();
          // update summary
          group.sessions = group.sessions.filter(s => s !== session);
          group.totalTime -= session.totalTime || 0;
          group.totalExercises -= session.exercises || 0;
          document.getElementById('pdet-sum-sessions').textContent = group.sessions.length;
          document.getElementById('pdet-sum-time').textContent = fmtMin(group.totalTime);
          document.getElementById('pdet-sum-ex').textContent = group.totalExercises;
          renderProgress();
          if (group.sessions.length === 0) goHome();
        }, 220);
      });
    });
    tbody.appendChild(tr);
  });

  showScreen('screen-progress-detail');
}

/* ===== CREATE WORKOUT ===== */
const FORM_DEFAULTS = { intervals: 0, work: 30, rest: 15, prepTime: 3, sets: 1, setRest: 60 };
let formSettings = { ...FORM_DEFAULTS };
let formExercises = [];
const formMusic = {
  work:     { blob: null, action: null },
  rest:     { blob: null, action: null },
  fin:      { blob: null, action: null },
};
let formMusicDisabled = false;
let formMusicMuted = { work: false, rest: false, fin: false };

function updateMusicMuteUI() {
  ['work', 'rest', 'fin'].forEach(p => {
    const btn = document.getElementById(`music-mute-${p}`);
    if (btn) {
      btn.classList.toggle('muted', formMusicMuted[p]);
      btn.setAttribute('aria-pressed', formMusicMuted[p] ? 'true' : 'false');
    }
  });
}

function updateMusicDisabledUI() {
  const toggle = document.getElementById('music-disabled-toggle');
  const wrap = document.getElementById('music-phases-wrap');
  if (toggle) toggle.checked = formMusicDisabled;
  if (wrap) wrap.classList.toggle('music-disabled', formMusicDisabled);
}

function resetFormMusic() {
  ['work', 'rest', 'fin'].forEach(p => { formMusic[p] = { blob: null, action: null }; });
  formMusicMuted = { work: false, rest: false, fin: false };
  stopMusicPreview();
}

/* ===== MUSIC PREVIEW ===== */
let _previewAudio = null;
let _previewPhase = null;
let _previewObjUrl = null;
let _previewGeneration = 0;

function stopMusicPreview() {
  _previewGeneration++;
  if (_previewAudio) {
    _previewAudio.pause();
    _previewAudio.src = '';
    _previewAudio = null;
  }
  if (_previewObjUrl) { URL.revokeObjectURL(_previewObjUrl); _previewObjUrl = null; }
  if (_previewPhase) {
    const btn = document.getElementById(`music-preview-btn-${_previewPhase}`);
    if (btn) setPreviewBtnState(btn, false);
    _previewPhase = null;
  }
}

function setPreviewBtnState(btn, playing) {
  btn.querySelector('.icon-play').style.display = playing ? 'none' : '';
  btn.querySelector('.icon-stop').style.display = playing ? '' : 'none';
  btn.classList.toggle('music-preview-playing', playing);
  btn.setAttribute('aria-label', playing ? 'Остановить' : 'Прослушать');
}

async function toggleMusicPreview(phase) {
  const btn = document.getElementById(`music-preview-btn-${phase}`);
  // Если уже играет эта же фаза — стоп
  if (_previewPhase === phase) { stopMusicPreview(); return; }
  // Стоп предыдущей
  stopMusicPreview();

  const generation = ++_previewGeneration;

  // Определяем blob: сначала из формы, потом из IDB
  let blob = formMusic[phase]?.blob;
  if (!blob && formMusic[phase]?.action !== 'remove') {
    const editId = document.getElementById('screen-create').dataset.editId;
    blob = await loadMusicBlob(editId || '_demo', phase);
    if (!blob) {
      await ensureDemoMusic();
      blob = await loadMusicBlob('_demo', phase);
    }
  }
  // Если пока грузили blob, пользователь нажал другую кнопку — выходим
  if (generation !== _previewGeneration) return;
  if (!blob) { showToast('Музыка пока не загрузилась'); return; }

  _previewObjUrl = URL.createObjectURL(blob);
  _previewAudio = new Audio(_previewObjUrl);
  _previewAudio.volume = 0.7;
  _previewPhase = phase;
  setPreviewBtnState(btn, true);
  _previewAudio.addEventListener('ended', stopMusicPreview);
  _previewAudio.addEventListener('error', stopMusicPreview);
  try { await _previewAudio.play(); } catch(e) { stopMusicPreview(); }
  vibrate([10]);
}

// Подключаем кнопки
['work', 'rest', 'fin'].forEach(phase => {
  document.getElementById(`music-preview-btn-${phase}`).addEventListener('click', () => toggleMusicPreview(phase));
});

// Mute toggles per phase
['work', 'rest', 'fin'].forEach(phase => {
  document.getElementById(`music-mute-${phase}`).addEventListener('click', () => {
    formMusicMuted[phase] = !formMusicMuted[phase];
    updateMusicMuteUI();
    vibrate([10]);
  });
});

function setFormMusicUI(phase, name) {
  const info   = document.getElementById(`music-track-info-${phase}`);
  const nameEl = document.getElementById(`music-track-name-${phase}`);
  const removeBtn = document.getElementById(`music-remove-btn-${phase}`);
  if (name) {
    nameEl.textContent = name;
    info.style.display = 'flex';
    info.classList.remove('music-demo-active');
    if (removeBtn) removeBtn.style.display = '';
  } else if (_demoMusicState !== 'failed') {
    // Пока качается — всё равно пишем «Демо»: она есть в комплекте, вопрос секунд.
    nameEl.textContent = 'Демо';
    info.style.display = 'flex';
    info.classList.add('music-demo-active');
    if (removeBtn) removeBtn.style.display = 'none';
  } else {
    info.style.display = 'none';
    info.classList.remove('music-demo-active');
  }
}

// File pickers for work, rest, and fin phases
['work', 'rest', 'fin'].forEach(phase => {
  document.getElementById(`music-file-input-${phase}`).addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    // Трек декодируется в память целиком: час музыки — это больше гигабайта,
    // на телефоне вкладка такого не переживёт.
    if (file.size > 40 * 1024 * 1024) {
      showAlert('Файл больше 40 МБ. Возьмите трек короче или в меньшем битрейте.');
      e.target.value = '';
      return;
    }
    formMusic[phase].blob = file;
    formMusic[phase].action = 'set';
    setFormMusicUI(phase, file.name);
    e.target.value = '';
  });
  document.getElementById(`music-remove-btn-${phase}`).addEventListener('click', () => {
    formMusic[phase].blob = null;
    formMusic[phase].action = 'remove';
    setFormMusicUI(phase, null);
  });
});

function openCreateScreen() {
  formSettings = { ...FORM_DEFAULTS };
  formExercises = [];
  resetFormMusic();
  formMusicDisabled = false;
  document.getElementById('workout-name').value = '';
  document.getElementById('exercises-list').innerHTML = '';
  document.getElementById('screen-create').dataset.editId = '';
  document.getElementById('create-screen-title').textContent = 'Новая тренировка';
  ['work', 'rest', 'fin'].forEach(p => setFormMusicUI(p, null));
  updateMusicDisabledUI();
  updateMusicMuteUI();
  updateStepperDisplay();
  showScreen('screen-create');
}

function updateStepperDisplay() {
  document.getElementById('val-prepTime').textContent = formSettings.prepTime;
  document.getElementById('val-sets').textContent = formSettings.sets;
  document.getElementById('val-setRest').textContent = fmtSec(formSettings.setRest);
  document.getElementById('row-setRest').hidden = formSettings.sets <= 1;
}

function addExercise(name = '', duration = null, rest = null, silent = false) {
  const lastEx = formExercises.length > 0 ? formExercises[formExercises.length - 1] : null;
  const dur = (duration !== null && duration > 0) ? duration : (lastEx ? lastEx.duration : formSettings.work);
  const rst = (rest !== null && rest >= 0) ? rest : (lastEx ? lastEx.rest : formSettings.rest);
  const idx = formExercises.length;
  const ex = { id: Date.now() + idx, name, duration: dur, rest: rst };
  formExercises.push(ex);
  formSettings.intervals++;
  updateStepperDisplay();

  const item = document.createElement('div');
  item.className = 'exercise-item';
  item.dataset.id = ex.id;
  item.innerHTML = `
    <div class="ex-header">
      <div class="ex-drag-handle" aria-label="Перетащить">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="16" x2="20" y2="16"/></svg>
      </div>
      <div class="exercise-num">${idx + 1}</div>
      <input type="text" class="exercise-input" placeholder="Название упражнения" maxlength="${LIMITS.name}" aria-label="Название упражнения ${idx + 1}" value="${escHtml(name)}" />
      <button class="btn-del-exercise" aria-label="Удалить упражнение">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="ex-timings">
      <div class="ex-timing-row">
        <span class="ex-dur-label">Работа</span>
        <div class="exercise-dur">
          <button class="ex-dur-btn ex-dur-minus" aria-label="Работа: минус 5 секунд">−</button>
          <input type="tel" inputmode="numeric" pattern="[0-9]*" class="ex-dur-val" aria-label="Работа, секунды" value="${dur}" />
          <button class="ex-dur-btn ex-dur-plus" aria-label="Работа: плюс 5 секунд">+</button>
        </div>
      </div>
      <div class="ex-timing-row">
        <span class="ex-dur-label">Отдых</span>
        <div class="exercise-dur">
          <button class="ex-dur-btn ex-rest-minus" aria-label="Отдых: минус 5 секунд">−</button>
          <input type="tel" inputmode="numeric" pattern="[0-9]*" class="ex-rest-val" aria-label="Отдых, секунды" value="${rst}" />
          <button class="ex-dur-btn ex-rest-plus" aria-label="Отдых: плюс 5 секунд">+</button>
        </div>
      </div>
    </div>
  `;

  item.querySelector('.exercise-input').addEventListener('input', (e) => {
    const found = formExercises.find(x => x.id === ex.id);
    if (found) found.name = e.target.value;
  });

  const durInp  = item.querySelector('.ex-dur-val');
  const restInp = item.querySelector('.ex-rest-val');

  // +/− обновляют модель и поле
  item.querySelector('.ex-dur-minus').addEventListener('click', () => {
    const found = formExercises.find(x => x.id === ex.id);
    if (found) { found.duration = Math.max(LIMITS.duration.min, found.duration - 5); durInp.value = found.duration; vibrate([10]); }
  });
  item.querySelector('.ex-dur-plus').addEventListener('click', () => {
    const found = formExercises.find(x => x.id === ex.id);
    if (found) { found.duration = Math.min(LIMITS.duration.max, found.duration + 5); durInp.value = found.duration; vibrate([10]); }
  });
  item.querySelector('.ex-rest-minus').addEventListener('click', () => {
    const found = formExercises.find(x => x.id === ex.id);
    if (found) { found.rest = Math.max(LIMITS.rest.min, found.rest - 5); restInp.value = found.rest; vibrate([10]); }
  });
  item.querySelector('.ex-rest-plus').addEventListener('click', () => {
    const found = formExercises.find(x => x.id === ex.id);
    if (found) { found.rest = Math.min(LIMITS.rest.max, found.rest + 5); restInp.value = found.rest; vibrate([10]); }
  });

  // Ручной ввод: blur валидирует и сохраняет в модель
  durInp.addEventListener('blur', () => {
    const found = formExercises.find(x => x.id === ex.id);
    if (!found) return;
    const raw = parseInt(durInp.value, 10);
    found.duration = isNaN(raw) ? found.duration : Math.min(LIMITS.duration.max, Math.max(LIMITS.duration.min, raw));
    durInp.value = found.duration;
  });
  durInp.addEventListener('focus', () => durInp.select());

  restInp.addEventListener('blur', () => {
    const found = formExercises.find(x => x.id === ex.id);
    if (!found) return;
    const raw = parseInt(restInp.value, 10);
    found.rest = isNaN(raw) ? found.rest : Math.min(LIMITS.rest.max, Math.max(LIMITS.rest.min, raw));
    restInp.value = found.rest;
  });
  restInp.addEventListener('focus', () => restInp.select());

  item.querySelector('.btn-del-exercise').addEventListener('click', () => {
    formExercises = formExercises.filter(x => x.id !== ex.id);
    formSettings.intervals = Math.max(0, formSettings.intervals - 1);
    updateStepperDisplay();
    // Помечаем сразу: saveWorkout() такие строки не читает, даже если нажать
    // «Сохранить» до конца анимации
    item.classList.add('removing');
    item.style.transform = 'translateX(-20px)';
    item.style.opacity = '0';
    setTimeout(() => {
      item.remove();
      rebuildExerciseNums();
    }, 250);
  });

  document.getElementById('exercises-list').appendChild(item);
  if (!silent) {
    item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    showToast('Упражнение добавлено');
  }
}

function rebuildExerciseNums() {
  document.querySelectorAll('.exercise-item:not(.removing) .exercise-num').forEach((el, i) => {
    el.textContent = i + 1;
  });
}

/* ===== DRAG & DROP EXERCISES ===== */
function makeSortable(list, itemSel, handleSel, onEnd) {
  function startDrag(dragEl, startY) {
    let dy = 0;
    dragEl.style.animation = 'none';   // disable slideUp fill-mode overriding transform
    dragEl.classList.add('ex-dragging');
    vibrate([15]);

    function move(clientY) {
      dy = clientY - startY;
      dragEl.style.transform = `translateY(${dy}px)`;
      const dragRect = dragEl.getBoundingClientRect();
      const dragMid  = dragRect.top + dragRect.height / 2;
      for (const sib of list.querySelectorAll(itemSel)) {
        if (sib === dragEl) continue;
        const sibRect = sib.getBoundingClientRect();
        if (Math.abs(dragMid - (sibRect.top + sibRect.height / 2)) < sibRect.height * 0.5) {
          const dragIdx = [...list.children].indexOf(dragEl);
          const sibIdx  = [...list.children].indexOf(sib);
          dragIdx < sibIdx ? list.insertBefore(sib, dragEl) : list.insertBefore(dragEl, sib);
          const newNaturalTop = dragEl.getBoundingClientRect().top - dy;
          dy = dragRect.top - newNaturalTop;
          dragEl.style.transform = `translateY(${dy}px)`;
          vibrate([8]);
          break;
        }
      }
    }

    function drop() {
      dragEl.style.animation = '';
      dragEl.classList.remove('ex-dragging');
      dragEl.style.transform = '';
      onEnd();
    }

    return { move, drop };
  }

  // ---- Touch (Safari iOS + all mobile) ----
  list.addEventListener('touchstart', (e) => {
    const handle = e.target.closest(handleSel);
    if (!handle) return;
    const item = handle.closest(itemSel);
    if (!item) return;
    e.preventDefault();                // must be non-passive to block scroll

    const { move, drop } = startDrag(item, e.touches[0].clientY);

    function tmove(ev) { ev.preventDefault(); move(ev.touches[0].clientY); }
    function tend()    { drop(); document.removeEventListener('touchmove', tmove); document.removeEventListener('touchend', tend); document.removeEventListener('touchcancel', tend); }

    document.addEventListener('touchmove',   tmove,  { passive: false });
    document.addEventListener('touchend',    tend);
    document.addEventListener('touchcancel', tend);
  }, { passive: false });

  // ---- Mouse (desktop) ----
  list.addEventListener('mousedown', (e) => {
    const handle = e.target.closest(handleSel);
    if (!handle) return;
    const item = handle.closest(itemSel);
    if (!item) return;
    if (e.button !== 0) return;
    e.preventDefault();

    const { move, drop } = startDrag(item, e.clientY);

    function mmove(ev) { move(ev.clientY); }
    function mup()     { drop(); document.removeEventListener('mousemove', mmove); document.removeEventListener('mouseup', mup); }

    document.addEventListener('mousemove', mmove);
    document.addEventListener('mouseup',   mup);
  });
}

function initExerciseDragDrop() {
  const list = document.getElementById('exercises-list');
  makeSortable(list, '.exercise-item', '.ex-drag-handle', () => {
    const newOrder = [...list.querySelectorAll('.exercise-item')]
      .map(el => formExercises.find(ex => String(ex.id) === el.dataset.id))
      .filter(Boolean);
    formExercises.length = 0;
    formExercises.push(...newOrder);
    rebuildExerciseNums();
  });
}

function saveWorkout() {
  const name = document.getElementById('workout-name').value.trim().slice(0, LIMITS.name);
  if (!name) {
    flashInput(document.getElementById('workout-name'));
    return;
  }

  // Упражнения собираем по id строки, а не по индексу: порядок в DOM и в модели
  // после перетаскивания и удаления может не совпадать
  const items = document.querySelectorAll('#exercises-list .exercise-item:not(.removing)');
  const exercises = Array.from(items).map((item, i) => {
    const model = formExercises.find(x => String(x.id) === item.dataset.id) || {};
    return {
      id: i + 1,
      name: item.querySelector('.exercise-input').value.trim().slice(0, LIMITS.name) || `Упражнение ${i + 1}`,
      duration: model.duration || formSettings.work,
      rest: model.rest !== undefined ? model.rest : formSettings.rest,
    };
  });

  if (exercises.length === 0) {
    exercises.push({ id: 1, name: 'Упражнение', duration: formSettings.work, rest: formSettings.rest });
  }

  const editId = document.getElementById('screen-create').dataset.editId;

  const resolveName = (phase, existing) => {
    const m = formMusic[phase];
    if (m.action === 'set') return m.blob.name;
    if (m.action === 'remove') return null;
    return existing || null;
  };

  if (editId) {
    // Edit existing
    const idx = state.workouts.findIndex(w => String(w.id) === String(editId));
    if (idx !== -1) {
      const old = state.workouts[idx];
      state.workouts[idx] = {
        ...old,
        name,
        exercises,
        intervals: exercises.length,
        work: formSettings.work,
        rest: formSettings.rest,
        prepTime: formSettings.prepTime,
        sets:     formSettings.sets,
        setRest:  formSettings.setRest,
        musicDisabled:     formMusicDisabled,
        musicMutedWork:    formMusicMuted.work,
        musicMutedRest:    formMusicMuted.rest,
        musicMutedFin:     formMusicMuted.fin,
        musicName:         resolveName('work', old.musicName),
        musicNameRest:     resolveName('rest', old.musicNameRest),
        musicNameFin:      resolveName('fin',  old.musicNameFin),
      };
      detailWorkout = state.workouts[idx];

      // Persist music blob changes per phase
      ['work', 'rest', 'fin'].forEach(p => {
        const m = formMusic[p];
        if (m.action === 'set' && m.blob) saveMusicBlob(editId, p, m.blob).catch(() => {});
        else if (m.action === 'remove')   deleteMusicBlob(editId, p);
      });
    }
    document.getElementById('screen-create').dataset.editId = '';
    stopMusicPreview();
    saveWorkouts();
    renderHome();
    // Go back to detail
    openDetail(detailWorkout);
    showToast('Тренировка сохранена');
    return;
  }

  track('workout_create', { exercises: exercises.length });

  const workout = {
    id: Date.now(),
    name,
    exercises,
    intervals: exercises.length,
    work: formSettings.work,
    rest: formSettings.rest,
    prepTime: formSettings.prepTime,
    sets:     formSettings.sets,
    setRest:  formSettings.setRest,
    musicDisabled:     formMusicDisabled,
    musicMutedWork:    formMusicMuted.work,
    musicMutedRest:    formMusicMuted.rest,
    musicMutedFin:     formMusicMuted.fin,
    musicName:         formMusic.work.blob ? formMusic.work.blob.name : null,
    musicNameRest:     formMusic.rest.blob ? formMusic.rest.blob.name : null,
    musicNameFin:      formMusic.fin.blob  ? formMusic.fin.blob.name  : null,
    icon: ICON_KEYS[Math.floor(Math.random() * ICON_KEYS.length)],
    createdAt: new Date().toISOString(),
  };

  ['work', 'rest', 'fin'].forEach(p => {
    if (formMusic[p].blob) saveMusicBlob(workout.id, p, formMusic[p].blob).catch(() => {});
  });

  stopMusicPreview();
  state.workouts.unshift(workout);
  saveWorkouts();
  renderHome();
  showToast('Тренировка создана');
  goHome();
  const home = document.getElementById('screen-home');
  home.style.transform = 'translateX(-40%)';
  void home.offsetWidth;
  home.style.transform = '';
}

function flashInput(el) {
  el.style.borderColor = 'var(--accent2)';
  el.style.animation = 'none';
  el.focus();
  setTimeout(() => { el.style.borderColor = ''; }, 600);
}

let _toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('toast-show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('toast-show'), 2500);
}

/* ===== TIMER CORE ===== */
const CIRCUMFERENCE = 2 * Math.PI * 120; // 753.98

function startWorkout(workout) {
  requestWakeLock();
  timer.session++;
  timer.workout = workout;
  timer.currentRound = 0;
  timer.currentExIdx = 0;
  timer.phase = 'idle';
  timer.timeLeft = 0;
  timer.prepLeft = 0;
  timer.totalElapsed = 0;
  timer.log = [];
  timer.paused = false;
  timer.starting = false;
  clearInterval(timer.intervalId);

  if (workoutUsesDemo(workout)) ensureDemoMusic();

  document.getElementById('timer-workout-name').textContent = workout.name;
  document.getElementById('timer-round-label').textContent = roundLabel(workout, 0);
  renderIntervalDots(workout.exercises.length);
  setCircleProgress(0);
  setCircleColor('work');

  updateExerciseLabel('В ожидании', 'idle');
  document.getElementById('circle-time').textContent = '▶';
  document.getElementById('circle-sub').textContent = 'нажми чтобы начать';
  document.getElementById('prep-overlay').style.display = 'none';

  showScreen('screen-timer');
  setTimeout(() => {
    document.getElementById('circle-tap').classList.add('hint');
    setTimeout(() => document.getElementById('circle-tap').classList.remove('hint'), 5000);
  }, 600);
}

/** Остановить тренировку досрочно и привести таймер в исходное состояние. */
function abortWorkout() {
  const wasRunning = timer.workout && timer.phase !== 'idle' && timer.phase !== 'done';
  if (wasRunning) {
    track('workout_abort', { phase: timer.phase, elapsed_sec: Math.round(timer.totalElapsed) });
  }
  timer.session++;
  clearInterval(timer.intervalId);
  timer.intervalId = null;
  timer.phase = 'idle';
  timer.paused = false;
  timer.starting = false;
  timer.log = [];
  timer.workout = null;
  releaseWakeLock();
  hideSkipBtn();
  stopPhaseMusic();
  document.getElementById('circle-pulse').classList.remove('beat');
  document.getElementById('circle-tap').classList.remove('hint');
  document.getElementById('prep-overlay').style.display = 'none';
}

function renderIntervalDots(count) {
  const track = document.getElementById('intervals-track');
  track.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const dot = document.createElement('div');
    dot.className = 'interval-dot';
    dot.id = `dot-${i}`;
    track.appendChild(dot);
  }
}

function updateDots(currentRound) {
  const total = timer.workout.exercises.length;
  for (let i = 0; i < total; i++) {
    const dot = document.getElementById(`dot-${i}`);
    if (!dot) continue;
    if (i < currentRound) {
      dot.classList.add('done');
      dot.classList.remove('active');
    } else if (i === currentRound) {
      dot.classList.add('active');
      dot.classList.remove('done');
    } else {
      dot.classList.remove('active', 'done');
    }
  }
}

function setCircleProgress(fraction) {
  // fraction: 0 = empty, 1 = full
  const offset = CIRCUMFERENCE * (1 - fraction);
  document.getElementById('circle-progress').style.strokeDashoffset = offset;
}

function setCircleColor(phase) {
  const el = document.getElementById('circle-progress');
  const pulse = document.getElementById('circle-pulse');
  const colors = {
    work: 'var(--work-color)',
    rest: 'var(--rest-color)',
    prep: 'var(--prep-color)',
  };
  el.style.stroke = colors[phase] || 'var(--work-color)';
  pulse.style.stroke = colors[phase] || 'var(--work-color)';
}

function updateExerciseLabel(name, phase) {
  const exName = document.getElementById('exercise-name');
  const badge = document.getElementById('phase-badge');
  exName.textContent = name || '';
  badge.className = 'phase-badge';

  const labels = { work: 'РАБОТА', rest: 'ОТДЫХ', cooldown: 'ЗАМИНКА', prep: 'ГОТОВЬСЯ', idle: 'ОЖИДАНИЕ' };
  badge.textContent = labels[phase] || '';
  if (phase !== 'work') badge.classList.add(phase);
}

function flashCircle() {
  const c = document.getElementById('circle-tap');
  c.classList.remove('flash');
  void c.offsetWidth;
  c.classList.add('flash');
  setTimeout(() => c.classList.remove('flash'), 600);
}

function tickTime() {
  const timeEl = document.getElementById('circle-time');
  timeEl.classList.remove('tick');
  void timeEl.offsetWidth;
  timeEl.classList.add('tick');
}

// Main tap handler
document.getElementById('circle-tap').addEventListener('click', handleTap);
document.getElementById('circle-tap').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleTap(); }
});
// Экран подготовки лежит поверх круга — тап по нему тоже пауза/продолжить
document.getElementById('prep-overlay').addEventListener('click', () => {
  if (timer.phase === 'prep') togglePause();
});

function handleTap() {
  unlockAudioSync();
  if (timer.phase === 'idle') {
    if (timer.starting || !timer.workout) return;   // второй тап, пока ждём аудио
    timer.starting = true;
    const session = timer.session;
    // Wait for both AudioContext.resume() and beep buffers before starting prep
    Promise.all([_ctxResumePromise, _beepBuffersPromise]).then(() => {
      // Пока ждали, тренировку могли остановить или запустить заново
      if (session !== timer.session) return;
      timer.starting = false;
      if (timer.phase === 'idle' && timer.workout) beginPrep();
    });
  } else if (timer.phase === 'done') {
    // do nothing, results screen handles it
  } else {
    togglePause();
  }
}

function togglePause() {
  timer.paused = !timer.paused;
  const sub = document.getElementById('circle-sub');
  const pulse = document.getElementById('circle-pulse');
  const prepLabel = document.querySelector('#prep-overlay .prep-label');
  if (timer.paused) {
    // В подготовке круг закрыт оверлеем — подпись под ним только просвечивает
    sub.textContent = timer.phase === 'prep' ? '' : 'пауза · тап продолжить';
    if (prepLabel) prepLabel.textContent = 'ПАУЗА · ТАП ПРОДОЛЖИТЬ';
    pulse.classList.remove('beat');
    clearInterval(timer.intervalId);
    pausePhaseMusic();
  } else {
    if (prepLabel) prepLabel.textContent = 'ГОТОВЬСЯ';
    if (timer.phase === 'prep') { sub.textContent = ''; runPrepTick(); return; }
    sub.textContent = phaseSubLabel(timer.phase);
    pulse.classList.add('beat');
    resumePhaseMusic();
    runTick();
  }
}

function phaseSubLabel(phase) {
  const labels = { work: 'работай!', rest: 'отдыхай', prep: 'готовься' };
  return labels[phase] || '';
}

function prepSignal(count) {
  // Beep only in last 3 seconds
  if (count <= 3) { beepTick(); vibrate([30]); } else { vibrate([10]); }
}

function beginPrep() {
  track('timer_start', { exercises: timer.workout.exercises.length });
  timer.phase = 'prep';
  timer.paused = false;
  timer.startTs = Date.now();
  document.getElementById('circle-time').textContent = '';
  document.getElementById('circle-sub').textContent = '';

  const overlay = document.getElementById('prep-overlay');
  const countEl = document.getElementById('prep-count');
  const prepLabel = overlay.querySelector('.prep-label');
  if (prepLabel) prepLabel.textContent = 'ГОТОВЬСЯ';
  overlay.style.display = 'flex';
  setCircleColor('prep');

  timer.prepLeft = timer.workout.prepTime || 3;
  countEl.textContent = timer.prepLeft;
  prepSignal(timer.prepLeft);
  runPrepTick();
}

// Отсчёт подготовки идёт на том же timer.intervalId, что и рабочие фазы:
// стоп и пауза гасят его одним clearInterval, ничего не остаётся висеть.
function runPrepTick() {
  clearInterval(timer.intervalId);
  const countEl = document.getElementById('prep-count');
  timer.intervalId = setInterval(() => {
    timer.prepLeft--;
    if (timer.prepLeft <= 0) {
      clearInterval(timer.intervalId);
      document.getElementById('prep-overlay').style.display = 'none';
      beepGo();
      vibrate([60]);
      startRound(0);
    } else {
      countEl.textContent = timer.prepLeft;
      prepSignal(timer.prepLeft);
    }
  }, 1000);
}

let _skipShowTimeout = null;

function showSkipBtn() {
  clearTimeout(_skipShowTimeout);
  const wrap = document.getElementById('timer-skip-wrap');
  if (!wrap) return;
  wrap.style.display = 'flex';
  // force reflow then fade in after 2s
  _skipShowTimeout = setTimeout(() => {
    wrap.classList.add('skip-visible');
  }, 2000);
}

function hideSkipBtn() {
  clearTimeout(_skipShowTimeout);
  const wrap = document.getElementById('timer-skip-wrap');
  if (!wrap) return;
  wrap.classList.remove('skip-visible');
  wrap.style.display = 'none';
}

function startRound(roundIdx) {
  timer.currentRound = roundIdx;
  timer.paused = false;

  const workout = timer.workout;
  const exCount = workout.exercises.length;
  if (!exCount) { finishWorkout(); return; }
  const exIdx = roundIdx % exCount;
  const setIdx = Math.floor(roundIdx / exCount);
  timer.currentExIdx = exIdx;

  document.getElementById('timer-round-label').textContent = roundLabel(workout, roundIdx);

  updateDots(exIdx);
  setCircleColor('work');
  updateExerciseLabel((workout.exercises[exIdx] || {}).name || '—', 'work');
  document.getElementById('circle-pulse').classList.add('beat');

  timer.phase = 'work';
  const exDur = exDuration(workout, workout.exercises[exIdx]);
  timer.timeLeft = exDur;
  timer.phaseTotal = exDur;
  timer.log.push({ round: exIdx + 1, set: setIdx + 1, exercise: workout.exercises[exIdx].name, phase: 'work', duration: exDur });

  vibrate([50, 30, 50]);
  beepGo();
  playPhaseMusic(workout.id, 'work');
  flashCircle();
  showSkipBtn();
  runTick();
}

function runTick() {
  clearInterval(timer.intervalId);
  const phaseStartTime = performance.now();
  const phaseStartLeft = timer.timeLeft;
  renderTimer();

  timer.intervalId = setInterval(() => {
    const elapsed = Math.floor((performance.now() - phaseStartTime) / 1000);
    const newLeft = Math.max(0, phaseStartLeft - elapsed);
    const ticked = timer.timeLeft - newLeft;
    if (ticked > 0) {
      timer.totalElapsed += ticked;
      timer.timeLeft = newLeft;
      renderTimer();
    }
    if (timer.timeLeft <= 0) {
      clearInterval(timer.intervalId);
      onPhaseEnd();
    }
  }, 250);
}

function renderTimer() {
  const workout = timer.workout;
  if (!workout) return;
  if (timer.phase !== 'work' && timer.phase !== 'rest') return;
  const total = timer.phaseTotal || 0;

  const timeEl = document.getElementById('circle-time');
  timeEl.textContent = fmtSec(timer.timeLeft);
  tickTime();

  const fraction = total > 0 ? timer.timeLeft / total : 0;
  setCircleProgress(fraction);

  // Last 3 seconds warning beeps (but not on very short intervals)
  if (timer.timeLeft > 0 && timer.timeLeft <= 3 && total > 4) {
    beepWarn();
  }

  document.getElementById('circle-sub').textContent = phaseSubLabel(timer.phase);
}

function onPhaseEnd() {
  const workout = timer.workout;
  if (!workout) return;
  flashCircle();
  beepEnd();
  vibrate([80]);

  if (timer.phase === 'work') {
    // Was working → go to rest
    const { rest, betweenSets } = restAfterRound(workout, timer.currentRound);
    if (rest > 0) {
      const n = workout.exercises.length;
      timer.phase = 'rest';
      timer.timeLeft = rest;
      timer.phaseTotal = rest;
      setCircleColor('rest');
      updateExerciseLabel(betweenSets
        ? `Дальше подход ${Math.floor(timer.currentRound / n) + 2}/${workoutSets(workout)}`
        : (workout.exercises[timer.currentExIdx] || {}).name || '—', 'rest');
      timer.log.push({ round: timer.currentExIdx + 1, set: Math.floor(timer.currentRound / n) + 1,
        exercise: betweenSets ? 'Отдых между подходами' : 'Отдых', phase: 'rest', duration: rest });
      beepGo();
      playPhaseMusic(workout.id, 'rest');
      showSkipBtn();
      runTick();
    } else {
      afterRest();
    }
  } else if (timer.phase === 'rest') {
    afterRest();
  }
}

function afterRest() {
  const workout = timer.workout;
  const nextRound = timer.currentRound + 1;

  if (nextRound >= totalRounds(workout)) {
    finishWorkout();
  } else {
    startRound(nextRound);
  }
}

function finishWorkout() {
  clearInterval(timer.intervalId);
  track('workout_complete', { duration_sec: Math.round(timer.totalElapsed) });
  timer.phase = 'done';
  releaseWakeLock();
  hideSkipBtn();
  playPhaseMusic(timer.workout.id, 'fin');
  document.getElementById('circle-pulse').classList.remove('beat');
  vibrate([100, 50, 100, 50, 200]);

  showResults();
}

/* ===== RESULTS ===== */
function showResults() {
  const workout = timer.workout;

  document.getElementById('results-subtitle').textContent = workout.name;
  document.getElementById('res-time').textContent = fmtMin(timer.totalElapsed);
  document.getElementById('res-exercises').textContent = totalRounds(workout);
  const withSets = workoutSets(workout) > 1;

  const logEl = document.getElementById('results-log');
  logEl.innerHTML = '';
  timer.log.forEach(entry => {
    const row = document.createElement('div');
    row.className = 'log-entry';
    row.innerHTML = `
      <span class="log-name">${withSets && entry.set ? `Подход ${entry.set} · ` : ''}Упражнение ${entry.round} · ${escHtml(entry.exercise)}</span>
      <span class="log-time">${fmtSec(entry.duration)}</span>
    `;
    logEl.appendChild(row);
  });

  // Save history to localStorage
  const history = loadHistory();
  history.unshift({
    id: Date.now(),
    workoutId: workout.id,
    workoutName: workout.name,
    icon: workout.icon || 'zap',
    rounds: totalRounds(workout),
    totalTime: timer.totalElapsed,
    exercises: totalRounds(workout),
    log: [...timer.log],
    date: new Date().toISOString(),
  });
  saveHistory(history);

  showScreen('screen-results');
  spawnConfetti();
}

function spawnConfetti() {
  const area = document.getElementById('confetti-area');
  area.innerHTML = '';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#7c6fff', '#ff6f84', '#ffd166', '#4ecdc4', '#a8ff78', '#f7971e'];
  for (let i = 0; i < 80; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    const size = 6 + Math.random() * 10;
    piece.style.cssText = `
      left: ${Math.random() * 100}%;
      width: ${size}px;
      height: ${size}px;
      background: ${colors[Math.floor(Math.random() * colors.length)]};
      border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
      animation-duration: ${1.5 + Math.random() * 2.5}s;
      animation-delay: ${Math.random() * 0.8}s;
    `;
    area.appendChild(piece);
  }
  // Clean up after animation
  setTimeout(() => { area.innerHTML = ''; }, 5000);
}

/* ===== STOP TIMER ===== */
document.getElementById('btn-stop-timer').addEventListener('click', handleBack);

document.getElementById('btn-skip-phase').addEventListener('click', () => {
  if (timer.phase !== 'work' && timer.phase !== 'rest') return;
  if (timer.paused) togglePause();
  clearInterval(timer.intervalId);
  vibrate([30]);
  hideSkipBtn();
  onPhaseEnd();
});

/* ===== RESULTS BACK ===== */
document.getElementById('btn-results-home').addEventListener('click', handleBack);

/** «Повторить»: та же тренировка сначала. Берём свежую копию из списка — на случай,
 *  если её успели отредактировать в другой вкладке. */
document.getElementById('btn-results-repeat').addEventListener('click', () => {
  const done = timer.workout;
  if (!done) { handleBack(); return; }
  const w = state.workouts.find(x => String(x.id) === String(done.id)) || done;
  stopPhaseMusic();
  renderHome();
  track('workout_repeat', { exercises: w.exercises.length });
  startWorkout(w);
});

/* ===== STEPPERS ===== */
document.querySelectorAll('.step-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.target;
    const dir = parseInt(btn.dataset.dir) * parseInt(btn.dataset.step || '1');
    const mins = { intervals: 1, prepTime: LIMITS.prepTime.min, sets: LIMITS.sets.min, setRest: LIMITS.setRest.min };
    const maxs = { intervals: 30, prepTime: LIMITS.prepTime.max, sets: LIMITS.sets.max, setRest: LIMITS.setRest.max };

    formSettings[target] = Math.max(mins[target], Math.min(maxs[target], formSettings[target] + dir));
    updateStepperDisplay();
    vibrate([10]);
  });
});

/* ===== SETTINGS SHEET ===== */
function openSettingsSheet() {
  const overlay = document.getElementById('settings-overlay');
  const sheet = document.getElementById('settings-sheet');
  overlay.style.display = 'flex';
  void sheet.offsetWidth;
  sheet.classList.add('sheet-open');
}

function closeSettingsSheet() {
  const sheet = document.getElementById('settings-sheet');
  const overlay = document.getElementById('settings-overlay');
  sheet.classList.remove('sheet-open');
  setTimeout(() => { overlay.style.display = 'none'; }, 300);
}

function exportWorkout(workout) {
  const { blob, filename } = workoutExportFile(workout);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Отзывать сразу нельзя: часть браузеров начинает скачивание асинхронно
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function importWorkouts(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data || !Array.isArray(data.workouts)) throw new Error('bad format');
      const incoming = data.workouts.map(w => sanitizeWorkout(w)).filter(Boolean);
      if (incoming.length === 0) throw new Error('no workouts');
      // Merge: skip duplicates by id
      const existingIds = new Set(state.workouts.map(w => String(w.id)));
      const seen = new Set();
      const newOnes = incoming.filter(w => {
        const id = String(w.id);
        if (existingIds.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      state.workouts = [...newOnes, ...state.workouts];
      saveWorkouts();
      renderHome();
      closeSettingsSheet();
      vibrate([30, 30, 30]);
      if (newOnes.length === 0) showToast('Эти тренировки уже есть');
      else showToast(`Добавлено: ${plural(newOnes.length, 'тренировка', 'тренировки', 'тренировок')}`);
    } catch (err) {
      showAlert('Не удалось импортировать: файл не похож на тренировку ОДИН·ДВА');
    }
  };
  reader.onerror = () => { showAlert('Не удалось прочитать файл'); };
  reader.readAsText(file);
}

document.getElementById('settings-cancel').addEventListener('click', closeSettingsSheet);
document.getElementById('settings-overlay').addEventListener('click', (e) => {
  if (e.target === document.getElementById('settings-overlay')) closeSettingsSheet();
});
document.getElementById('settings-new-workout').addEventListener('click', () => {
  closeSettingsSheet();
  openCreateScreen();
});
document.getElementById('settings-import').addEventListener('click', () => {
  document.getElementById('settings-import-file').click();
});
document.getElementById('settings-import-file').addEventListener('change', (e) => {
  importWorkouts(e.target.files[0]);
  e.target.value = '';
});

document.getElementById('btn-back-progress').addEventListener('click', handleBack);

/* ===== WIRE UP BUTTONS ===== */
document.getElementById('btn-open-create').addEventListener('click', openSettingsSheet);
document.getElementById('btn-back-create').addEventListener('click', handleBack);
document.getElementById('btn-add-exercise').addEventListener('click', () => addExercise());
document.getElementById('btn-save-workout').addEventListener('click', saveWorkout);

/* ===== UTILS ===== */
function fmtSec(s) {
  if (s == null || isNaN(s)) return '0:00';
  const m = Math.floor(Math.abs(s) / 60);
  const sec = Math.abs(s) % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function fmtMin(s) {
  s = Number(s) || 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** Склонение: pluralWord(3, 'сессия', 'сессии', 'сессий') → 'сессии'. */
function pluralWord(n, one, few, many) {
  n = Math.abs(Math.round(Number(n) || 0));
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}
function plural(n, one, few, many) {
  n = Math.abs(Math.round(Number(n) || 0));
  return `${n} ${pluralWord(n, one, few, many)}`;
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

// Music disabled toggle
document.getElementById('music-disabled-toggle').addEventListener('change', (e) => {
  formMusicDisabled = e.target.checked;
  updateMusicDisabledUI();
});

/* ===== ORPHANED MUSIC BLOBS CLEANUP ===== */
async function cleanOrphanedMusicBlobs() {
  try {
    const db = await openMusicDB();
    const allKeys = await new Promise((resolve, reject) => {
      const tx = db.transaction(MUSIC_STORE, 'readonly');
      const req = tx.objectStore(MUSIC_STORE).getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = reject;
    });
    const validIds = new Set(state.workouts.map(w => String(w.id)));
    validIds.add('_demo');
    for (const key of allKeys) {
      const str = String(key);
      let workoutId = null;
      for (const phase of ['_work', '_rest', '_fin']) {
        if (str.endsWith(phase)) {
          workoutId = str.slice(0, -phase.length);
          break;
        }
      }
      if (workoutId && !validIds.has(workoutId)) {
        const phase = str.slice(workoutId.length + 1);
        deleteMusicBlob(workoutId, phase);
      }
    }
  } catch (e) { /* best-effort */ }
}

/* ===== INSTALL BANNER ===== */
let _installPrompt = null;
let _installSource = 'browser';

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  _installPrompt = e;
  if (!localStorage.getItem('odindva_install_dismissed')) {
    document.getElementById('install-banner').style.display = 'flex';
  }
});

document.getElementById('install-btn').addEventListener('click', () => {
  if (!_installPrompt) return;
  _installPrompt.prompt();
  _installPrompt.userChoice.then((choice) => {
    // Саму установку считаем один раз, в appinstalled — он срабатывает и после
    // баннера, и после меню браузера. Здесь только запоминаем, откуда пришли:
    // согласие в промпте ещё не означает, что установка дошла до конца.
    if (choice && choice.outcome === 'accepted') _installSource = 'banner';
    _installPrompt = null;
    document.getElementById('install-banner').style.display = 'none';
    localStorage.setItem('odindva_install_dismissed', '1');
  });
});

window.addEventListener('appinstalled', () => track('pwa_install', { source: _installSource }));

document.getElementById('install-dismiss').addEventListener('click', () => {
  document.getElementById('install-banner').style.display = 'none';
  localStorage.setItem('odindva_install_dismissed', '1');
});

/* ===== INIT ===== */
function init() {
  // Демо-музыка и бипы грузятся не здесь: бипы — при первом жесте (AudioContext
  // на iOS создаётся только внутри обработчика жеста, см. unlockAudioSync),
  // демо — когда открыта тренировка, которой она нужна (ensureDemoMusic).
  loadWorkouts();
  cleanOrphanedMusicBlobs();
  initExerciseDragDrop();
  renderHome();

  // После перезагрузки на вложенном экране мы снова на главной — запись истории
  // от прошлой сессии больше ничему не соответствует
  if (history.state && history.state.odindva) {
    try { history.replaceState(null, ''); } catch {}
  }

  handleShareLink();

  // Register service worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
