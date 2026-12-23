// AudioManager — voix ElevenLabs pré-générées en MP3 statiques (même origine, aucune API en direct).
// Un seul canal vocal physique (<audio>) + file FIFO courte et bornée : deux voix ne peuvent jamais se chevaucher.

const CHANT_ROTATION = [
  'chanson_on_est_la', 'chanson_la_rue_est_a_nous', 'chanson_on_lache_rien',
  'chanson_resistance', 'internationale', 'bella_ciao',
];

export class AudioManager {
  constructor() {
    this.data = { voices: [], levels: [], endings: [], choices: [] };
    this.byId = new Map();
    this.current = null;            // { entry, token } — piste vocale actuellement lue sur this.voiceEl
    this.queue = [];                // file FIFO { id, label, text, at, priority }
    this.cooldowns = new Map();     // dernier déclenchement par personnage / identifiant (ms)
    this.voiceEl = new Audio();     // UNIQUE balise audio vocale partagée
    this.voiceEl.preload = 'auto';
    this._token = 0;
    this._voiceBusy = false;
    this._gapTimer = null;
    this._watchdog = null;
    this.subtitleEl = null;
    this.speakerEl = null;
    this.textEl = null;
    this.sfxPools = new Map();
    this.lastSfxAt = new Map();
    this.music = new Audio();
    this.music.loop = true;
    this.music.volume = 0.2;
    this.chant = new Audio();
    this.chant.loop = false;
    this.chant.volume = 0.34;
    this.chantIndex = 0;
    this.chantActive = false;
    this.cortegeUnified = false;
    this.currentLevelMusic = '';
    this.volumes = { master: 0.9, voice: 1.0, music: 0.8, sfx: 0.85 };
    this.muted = false;
    this.onSubtitle = null;

    this.voiceEl.addEventListener('ended', () => this._onVoiceEnded());
    this.voiceEl.addEventListener('error', () => this._onVoiceEnded());
    this.chant.onended = () => { this._nextChant(); };
    this.chant.onerror = () => { setTimeout(() => { if (this.chantActive) this._nextChant(); }, 700); };
  }

  async load(baseUrl = '') {
    this.baseUrl = baseUrl;
    const res = await fetch(baseUrl + 'data/dialogues.json');
    this.data = await res.json();
    for (const v of this.data.voices) this.byId.set(v.id, v);
    this.subtitleEl = document.getElementById('subtitle-box');
    this.speakerEl = document.getElementById('subtitle-speaker');
    this.textEl = document.getElementById('subtitle-text');
    return this.data;
  }

  get activeVoiceCount() { return (this.current && !this.voiceEl.paused) ? 1 : 0; }

  url(rel) { return (this.baseUrl || '') + rel; }

  unlock() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !this._ctx) this._ctx = new AC();
      if (this._ctx && this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
    } catch (e) {}
    if (!this.voiceEl.paused) return;
  }

  setVolumes(v) {
    Object.assign(this.volumes, v || {});
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.muted) {
      try { this.voiceEl.muted = true; } catch (e) {}
    } else {
      try { this.voiceEl.muted = false; } catch (e) {}
    }
  }

  // Règles strictes de parole : une seule voix à la fois, sous-titre = texte exact du MP3 joué,
  // seules les grandes voix narratives ou un choix qui vient de s'ouvrir prennent la parole immédiatement.
  _isMasterCue(id) {
    return /^(narr_trans_\d|narr_obj_\d|narr_gameover|narr_respawn|fin_)/.test(id);
  }

  speak(id, opts = {}) {
    const entry = this.byId.get(id);
    if (!entry) return null;
    if (this.muted) return entry;
    const label = opts.speakerLabel || entry.speaker || entry.character || '';
    const text = entry.text; // Toujours le texte exact du fichier MP3
    const isMaster = this._isMasterCue(id);
    const isChoice = /^choice_\d+$/.test(id);
    const priorityCut = (isMaster || isChoice || (opts.priority && (isMaster || isChoice)));
    const now = performance.now();
    const ch = entry.character || 'narr';

    if (!this._playedAt) { this._playedAt = new Map(); this._charLast = new Map(); }

    // Anti-répétition d'un même MP3 : au moins 70 s avant de rejouer le même fichier (sauf maître/game over)
    const lastIdAt = this._playedAt.get(id) || 0;
    if (!isMaster && now - lastIdAt < 70000) return null;

    // Déjà en cours de lecture ou en attente : ne jamais doubler
    if ((this.current && this.current.entry.id === id) || this.queue.some(q => q.id === id)) return entry;

    // Prise de parole immédiate et propre (objectif, transition, respawn, fin, ouverture d'un choix)
    if (priorityCut) {
      // Un choix ne coupe jamais une réplique qui vient à peine de commencer (< 3,5 s) :
      // on place le choix en tête de file et on le laisse suivre immédiatement après.
      if (this.current && this._playedAt) {
        const curStart = this._playedAt.get(this.current.entry.id) || 0;
        const protectMs = id.indexOf('choice_') === 0 ? 3500 : 1200;
        if (now - curStart < protectMs) {
          this.queue.length = 0;
          this.queue.push({ id, label, text, at: now, char: ch });
          return entry;
        }
      }
      if (this.current || this._voiceBusy) this._stopVoiceHard();
      this.queue.length = 0; // on repart sur une narration propre sans restes d'ambiance
      this._playedAt.set(id, now);
      this._playNow(entry, label, text);
      return entry;
    }

    // Voix d'ambiance ou de personnage : JAMAIS de coupure de la voix en cours
    // Intervalle minimum entre deux prises de parole d'un même personnage : 10 s à l'écoute
    const lastCharAt = this._charLast.get(ch) || 0;
    if (now - lastCharAt < 10000) return null;
    // Une réplique du même personnage est déjà en attente dans la file -> on n'empile pas
    if (this.queue.some(q => q.char === ch)) return null;

    if (this.current || this._voiceBusy) {
      // Au plus 1 réplique d'attente non prioritaire (expiration 9 s)
      if (this.queue.length >= 1) return null;
      this.queue.push({ id, label, text, at: now, char: ch });
      return entry;
    }

    // Canal libre : on démarre tout de suite
    this._playNow(entry, label, text);
    return entry;
  }

  speakCustom(text, audioRel, label = 'Sacha', duration = 3.0, opts = {}) {
    const entry = { id: 'custom_' + Math.round(performance.now()), character: 'narr', speaker: label, duration, audio: audioRel, text };
    if (this.current || this._voiceBusy) {
      this._stopVoiceHard();
    }
    this._playNow(entry, label, text);
  }

  _interruptAndPlay(entry, label, text) {
    this._stopVoiceHard();
    this._playNow(entry, label, text);
  }

  _playItem(item) {
    const entry = this.byId.get(item.id);
    if (!entry) { this._scheduleNext(50); return; }
    this._playNow(entry, item.label, item.text);
  }

  _playNow(entry, label, text) {
    this._token++;
    const token = this._token;
    clearTimeout(this._gapTimer);
    clearTimeout(this._watchdog);
    const el = this.voiceEl;
    this._voiceBusy = true;
    this.current = { entry, token };
    if (!this._playedAt) { this._playedAt = new Map(); this._charLast = new Map(); }
    this._playedAt.set(entry.id, performance.now());
    this._charLast.set(entry.character || 'narr', performance.now());
    el.src = this.url(entry.audio);
    el.volume = Math.min(1, this.volumes.voice * this.volumes.master);
    el.muted = this.muted;

    let finished = false;
    const complete = () => {
      if (finished) return;
      finished = true;
      if (token !== this._token) return;
      this._onVoiceEnded();
    };
    this._activeComplete = complete;

    // Sous-titre affiché uniquement quand la piste courante démarre réellement
    const showSub = () => {
      if (token !== this._token) return;
      this._showSubtitle(label, text);
    };
    el.onplaying = showSub;

    clearTimeout(this._watchdog);
    // Garde-fou de sécurité : au maximum durée+3s (ou 14s max), on passe à la suite
    const dur = (entry.duration && entry.duration > 0.4) ? entry.duration : 4;
    this._watchdog = setTimeout(() => { if (!finished) complete(); }, Math.min(20000, dur * 1000 + 3000));

    try {
      const p = el.play();
      showSub(); // l'afficher sans délai pour la synchronisation perceptuelle (fichier local immédiat)
      if (p && p.catch) p.catch(() => {
        // Autoplay refusé : on garde le sous-titre lisible la durée de la réplique puis on enchaîne proprement
        this._watchdog = setTimeout(() => { if (!finished) complete(); }, Math.min(7000, dur * 1000));
      });
    } catch (e) {
      complete();
    }
  }

  _onVoiceEnded() {
    if (!this.current) { this._voiceBusy = false; this._scheduleNext(0); return; }
    this.current = null;
    this._voiceBusy = false;
    clearTimeout(this._watchdog);
    try { this.voiceEl.onplaying = null; } catch (e) {}
    // Respiration de 550 ms entre deux répliques + remise à zéro de la balise partagée
    this._hideSubtitleSoon();
    this._scheduleNext(800);
  }

  _scheduleNext(delayMs) {
    clearTimeout(this._gapTimer);
    this._gapTimer = setTimeout(() => {
      if (this.current || this._voiceBusy) return;
      const now = performance.now();
      // Nettoyage strict : toute réplique restée plus de 9 s en attente est abandonnée (plus de propos hors contexte)
      while (this.queue.length && now - this.queue[0].at > 9000) this.queue.shift();
      const next = this.queue.shift();
      if (next) {
        const e = this.byId.get(next.id);
        if (e) { this._playNow(e, next.label, next.text); return; }
      }
      this._hideSubtitleSoon();
    }, delayMs);
  }

  _showSubtitle(speakerLabel, text) {
    clearTimeout(this._subHideTimer);
    if (!this.subtitleEl) return;
    this.subtitleEl.classList.remove('hidden');
    this.subtitleEl.classList.remove('queued');
    this.speakerEl.textContent = speakerLabel || '';
    this.textEl.textContent = text || '';
    this.onSubtitle && this.onSubtitle(text, speakerLabel);
  }

  _hideSubtitleSoon() {
    clearTimeout(this._subHideTimer);
    this._subHideTimer = setTimeout(() => {
      if (!this.current && !this.queue.length && this.subtitleEl) this.subtitleEl.classList.add('hidden');
    }, 650);
  }

  _stopVoiceHard() {
    this._token++;
    clearTimeout(this._gapTimer);
    clearTimeout(this._watchdog);
    const el = this.voiceEl;
    try { el.onplaying = null; el.pause(); el.removeAttribute('src'); el.load(); } catch (e) {}
    this.current = null;
    this._voiceBusy = false;
  }

  stopAllVoices() {
    this._stopVoiceHard();
    this.queue.length = 0;
    clearTimeout(this._subHideTimer);
    if (this.subtitleEl) this.subtitleEl.classList.add('hidden');
  }

  // Appelé chaque frame de jeu : ducking fluide des musiques et chants sous les voix parlées
  update(dt) {
    const activeVoice = !!(this.current || this.queue.length);
    const mScale = this.muted ? 0 : 1;
    const baseMus = (this.chantActive ? 0.11 : 0.21) * this.volumes.music * this.volumes.master;
    const baseChant = 0.34 * this.volumes.music * this.volumes.master;
    const d = activeVoice ? 0.28 : 1.0; // musique et chant baissent à 28 % sous une voix ou la file
    const tMus = baseMus * d * mScale, tChant = baseChant * d * mScale;
    const k = Math.min(1, (dt || 0.016) * 5);
    this.music.volume += (tMus - this.music.volume) * k;
    this.chant.volume += (tChant - this.chant.volume) * k;
  }

  speakCooldown(id, minGapSec = 20, opts = {}) {
    const entry = this.byId.get(id);
    if (!entry) return false;
    const now = performance.now();
    const lastChar = this.cooldowns.get('char_' + entry.character) || 0;
    if (now - lastChar < Math.max(25, minGapSec) * 1000) return false;
    if (!opts.priority && this.queue.length >= 1) return false;
    const res = this.speak(id, opts);
    if (res) this.cooldowns.set('char_' + entry.character, now);
    return !!res;
  }

  sfx(name, vol = 1, dist = 0) {
    const now = performance.now();
    const last = this.lastSfxAt.get(name) || 0;
    if (now - last < 450) return; // anti-rafale du même effet
    this.lastSfxAt.set(name, now);
    const pool = this.sfxPools.get(name) || [];
    let a = pool.find(x => x.paused || x.ended);
    if (!a) {
      if (pool.length >= 2) return; // 2 instances max par effet sonore
      a = new Audio(this.url('audio/sfx/' + name + '.mp3'));
      pool.push(a);
      this.sfxPools.set(name, pool);
    }
    const atten = Math.max(0.15, 1 - (dist || 0) / 65);
    a.volume = Math.max(0, Math.min(0.75, vol * atten * this.volumes.sfx * this.volumes.master * (this.muted ? 0 : 1)));
    try { a.currentTime = 0; } catch (e) {}
    a.play().catch(() => {});
  }

  playLevelMusic(n) {
    const file = `audio/music/niveau${n}.mp3`;
    if (this.currentLevelMusic !== file) {
      this.currentLevelMusic = file;
      this.music.src = this.url(file);
      this.music.loop = true;
      this.music.volume = 0.2 * this.volumes.music * this.volumes.master;
      this.music.play().catch(() => {});
    } else if (this.music.paused) {
      this.music.play().catch(() => {});
    }
  }

  setCortegeUnity(cortege) {
    const wasUnified = this.cortegeUnified;
    if (cortege >= 55) this.cortegeUnified = true;
    else if (cortege < 45) this.cortegeUnified = false;
    if (this.cortegeUnified && !this.chantActive) this._startChant(wasUnified ? null : this.chantIndex);
    else if (!this.cortegeUnified && this.chantActive) this._cutChant();
  }

  _startChant(forceIndex) {
    if (typeof forceIndex === 'number') this.chantIndex = forceIndex;
    this.chantActive = true;
    this.chant.src = this.url('audio/music/' + CHANT_ROTATION[this.chantIndex % CHANT_ROTATION.length] + '.mp3');
    this.chant.volume = 0.34 * this.volumes.music * this.volumes.master;
    this.chant.play().catch(() => {});
  }

  _nextChant() {
    if (!this.chantActive) return;
    this.chantIndex = (this.chantIndex + 1) % CHANT_ROTATION.length;
    this.chant.src = this.url('audio/music/' + CHANT_ROTATION[this.chantIndex] + '.mp3');
    this.chant.play().catch(() => {});
  }

  _cutChant() {
    this.chantActive = false;
    try { this.chant.pause(); } catch (e) {}
  }

  stopMusic() {
    try { this.music.pause(); } catch (e) {}
    this._cutChant();
    this.currentLevelMusic = '';
  }

  playTransition(n, text) {
    this.stopAllVoices();
    this.stopMusic();
    this.playLevelMusic(n);
    const lv = this.data.levels.find(l => l.n === n);
    const aid = lv ? lv.transAudio : null;
    if (aid && this.byId.get(aid)) {
      this.speak(aid, { subtitleText: (this.byId.get(aid)).text });
    }
  }

  playEnding(ending) {
    this.stopAllVoices();
    this.stopMusic();
    this.playLevelMusic(5);
    const map = { 'La Rue': 'fin_rue', 'La Préfecture': 'fin_prefecture', 'Le Pont': 'fin_pont' };
    const aid = map[ending.title] || ending.audio || 'fin_rue';
    const entry = this.byId.get(aid);
    this.speak(aid, { subtitleText: (entry && entry.text) || ending.full });
  }
}
