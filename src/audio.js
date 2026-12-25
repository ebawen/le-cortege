// AudioManager — voix ElevenLabs pré-générées en MP3 statiques (même origine, aucune API en direct).
// Un seul canal vocal physique (<audio>) + file FIFO courte et bornée : deux voix ne peuvent jamais se chevaucher.

const CHANT_ROTATION = [
  'audio/music/chanson_on_est_la.mp3',
  'audio/music/chanson_antifasciste_rn.mp3',
  'audio/music/chanson_anticapitaliste.mp3',
  'audio/music/chanson_macron_guignols.mp3',
  'audio/music/chanson_jeunesse_rn.mp3',
  'audio/music/bella_ciao.mp3',
];
const CHANT_ROTATION_N5 = [
  'audio/music/chanson_deux_passions.mp3',
  'audio/music/chanson_antifasciste_rn.mp3',
  'audio/music/chanson_macron_guignols.mp3',
  'audio/music/chanson_anticapitaliste.mp3',
  'audio/music/chanson_on_est_la.mp3',
];

import { computeDanger } from './danger.js';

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
    this.musicUrgent = new Audio();
    this.musicUrgent.loop = true;
    this.musicUrgent.volume = 0;
    this.crowdBed = new Audio();
    this.crowdBed.loop = true;
    this.crowdBed.volume = 0;
    this._urgentTarget = 0;
    this._urgentRatio = 0;
    this._crowdBedTarget = 0;
    this.chant = new Audio();
    this.chant.loop = false;
    this.chant.volume = 0.34;
    this.chantIndex = 0;
    this.chantActive = false;
    this.cortegeUnified = false;
    this.cortegeValue = 76;
    this.levelNumMusic = 1;
    this._contextSongActive = false;
    this._contextSongCooldownAt = -1e9;
    this._lastManualSloganAt = -1e9;
    this._manualSloganSeq = 0;
    this.batucada = new Audio();
    this.batucada.loop = true;
    this.batucada.volume = 0;
    this._batucadaLoaded = false;
    this.currentLevelMusic = '';
    this.volumes = { master: 0.9, voice: 1.0, music: 0.8, sfx: 0.85 };
    this.muted = false;
    this.onSubtitle = null;
    this.dangerEnabled = true;
    this._dangerStats = { warn: 0, sting: 0, beat: 0, critBeep: 0, relief: 0, tonesPlayed: 0 };
    this._dangerLastWarnAt = -99;
    this._dangerClock = 0;
    this._dangerNextBeat = 0;
    this._dangerMode = 'ok';
    // File dédiée aux conversations A→B entre personnages (enchaînée sur l'événement 'ended' réel)
    this.convQueue = [];
    this.convActive = false;
    this._convSpeaking = false;
    this._convTimer = null;
    this._convMeta = null;
    this.onConvTurn = null;
    this.onConvEnd = null;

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
    try {
      for (const el of [this.music, this.musicUrgent, this.crowdBed]) {
        if (el && el.src && el.paused) el.play().catch(() => {});
      }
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
    if (priorityCut && (this.convActive || this.convQueue.length)) this.stopConversation();
    if (this.convActive && !priorityCut) {
      // Une réplique d'ambiance ne peut jamais s'intercaler pendant les 320 ms entre deux locuteurs d'un échange
      if (this.queue.length < 1 && !this.queue.some(q => q.id === id)) {
        this.queue.push({ id, label, text, at: performance.now(), char: entry.character || 'narr' });
      }
      return entry;
    }
    const now = performance.now();
    const ch = entry.character || 'narr';

    if (!this._playedAt) { this._playedAt = new Map(); this._charLast = new Map(); }

    // Anti-répétition d'un même MP3 : au moins 70 s avant de rejouer le même fichier (sauf maître/game over)
    const lastIdAt = this._playedAt.get(id) || 0;
    const repeatMs = (entry.character === 'foule' || opts.crowdReply || opts.manual) ? 14000 : 70000;
    if (!isMaster && now - lastIdAt < repeatMs) return null;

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
    if (opts.manual) {
      this._lastManualSloganAt = now;
      if (this.current && !this._isMasterCue(this.current.entry.id) && !/^choice_\d+$/.test(this.current.entry.id)) {
        this._stopVoiceHard();
        this.queue.length = 0;
        this._playedAt.set(id, now);
        this._playNow(entry, label, text);
        return entry;
      }
      if (this.current || this._voiceBusy) {
        this.queue = this.queue.filter(q => q.char !== 'foule');
        if (this.queue.length < 2) this.queue.push({ id, label, text, at: now, char: ch });
        return entry;
      }
      this._playedAt.set(id, now);
      this._playNow(entry, label, text);
      return entry;
    }

    const lastCharAt = this._charLast.get(ch) || 0;
    const charGap = (ch === 'foule' || opts.crowdReply) ? 2800 : 10000;
    if (now - lastCharAt < charGap) return null;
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
        this._watchdog = setTimeout(() => { if (!finished) complete(); }, Math.min(45000, ((entry.duration || dur || 6) * 1000) + 5000));
      });
    } catch (e) {
      complete();
    }
  }

  _onVoiceEnded() {
    if (!this.current) {
      this._voiceBusy = false;
      if (!this.convActive) this._scheduleNext(0);
      return;
    }
    const endedWasConv = this._convSpeaking;
    this.current = null;
    this._voiceBusy = false;
    this._convSpeaking = false;
    clearTimeout(this._watchdog);
    try { this.voiceEl.onplaying = null; } catch (e) {}
    if (this.convActive) {
      // Enchaînement A→B sur la fin réelle du MP3 précédent : courte respiration de réponse (320 ms), jamais 800 ms ni filtre 10 s/personnage
      if (!this.convQueue.length) {
        this._finishConversation();
        this._hideSubtitleSoon();
        return;
      }
      clearTimeout(this._convTimer);
      this._convTimer = setTimeout(() => {
        if (!this.convActive) return;
        if (this.muted || this.current || this._voiceBusy) { this.stopConversation(); return; }
        const next = this.convQueue.shift();
        if (!next) { this._finishConversation(); return; }
        this._playConvEntry(next);
      }, 320);
      return;
    }
    void endedWasConv;
    this._hideSubtitleSoon();
    this._scheduleNext(800);
  }

  _playConvEntry(entry) {
    this._convSpeaking = true;
    try { this.onConvTurn && this.onConvTurn(entry, this._convMeta); } catch (e) {}
    this._playNow(entry, entry.speaker || entry.character || '', entry.text || '');
  }

  _finishConversation() {
    if (!this.convActive) return;
    this.convActive = false;
    this._convSpeaking = false;
    this.convQueue.length = 0;
    clearTimeout(this._convTimer);
    const meta = this._convMeta;
    this._convMeta = null;
    try { this.onConvEnd && this.onConvEnd(meta); } catch (e) {}
    // Nettoyer la file d'ambiance en attente pour ne pas enchaîner sur une réplique isolée déconnectée de l'échange
    this.queue.length = 0;
    this._hideSubtitleSoon();
  }

  // Démarre une conversation multi-locuteurs par IDs présents dans byId. Retourne true si lancée.
  startConversation(ids, meta = {}) {
    if (this.muted || this.convActive || !Array.isArray(ids) || !ids.length) return false;
    // Ne jamais interrompre une narration maîtresse ou un choix en cours
    if (this.current && this._isMasterCue(this.current.entry.id)) return false;
    if (this.current && /^choice_\d+$/.test(this.current.entry.id)) return false;
    const entries = ids.map(id => this.byId.get(id)).filter(Boolean);
    if (!entries.length) return false;
    // Abandonner proprement une éventuelle réplique d'ambiance non prioritaire en cours
    if (this.current || this._voiceBusy) this._stopVoiceHard();
    this.queue.length = 0;
    clearTimeout(this._subHideTimer);
    this.convActive = true;
    this._convMeta = meta;
    this.convQueue = entries.slice(1);
    this._playConvEntry(entries[0]);
    return true;
  }

  stopConversation() {
    const wasActive = this.convActive || this._convSpeaking;
    const meta = this._convMeta;
    this.convActive = false;
    this._convSpeaking = false;
    this.convQueue.length = 0;
    clearTimeout(this._convTimer);
    this._convMeta = null;
    if (wasActive && this.current) this._stopVoiceHard();
    if (meta) { try { this.onConvEnd && this.onConvEnd(meta); } catch (e) {} }
    this._hideSubtitleSoon();
  }

  _scheduleNext(delayMs) {
    clearTimeout(this._gapTimer);
    this._gapTimer = setTimeout(() => {
      if (this.current || this._voiceBusy || this.convActive) return;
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
    // Aucune bulle ni sous-titre texte à l'écran : la voix et le son suffisent (zéro superposition sur le jeu).
    this.subtitleEl.classList.add('hidden');
  }

  _hideSubtitleSoon() {
    clearTimeout(this._subHideTimer);
    this._subHideTimer = setTimeout(() => {
      if (!this.current && !this.queue.length && !this.convActive && this.subtitleEl) this.subtitleEl.classList.add('hidden');
    }, 900);
  }

  _stopVoiceHard() {
    this._token++;
    clearTimeout(this._gapTimer);
    clearTimeout(this._watchdog);
    const el = this.voiceEl;
    try { el.onplaying = null; el.pause(); el.removeAttribute('src'); el.load(); } catch (e) {}
    this.current = null;
    this._voiceBusy = false;
    this._convSpeaking = false;
  }

  stopAllVoices() {
    this._stopVoiceHard();
    this.convActive = false;
    this.convQueue.length = 0;
    clearTimeout(this._convTimer);
    this._convMeta = null;
    this.queue.length = 0;
    clearTimeout(this._subHideTimer);
    if (this.subtitleEl) this.subtitleEl.classList.add('hidden');
  }

  // Appelé chaque frame de jeu : ducking fluide des musiques et chants sous les voix parlées
  update(dt) {
    const activeVoice = !!(this.current || this.queue.length || this.convActive);
    const mScale = this.muted ? 0 : 1;
    const safeVol = (v, fallback) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : (fallback || 0));
    const baseMus = (this.chantActive ? 0.11 : 0.26) * (1 - 0.55 * (Number.isFinite(this._urgentRatio) ? this._urgentRatio : 0)) * this.volumes.music * this.volumes.master;
    const baseChant = 0.30 * this.volumes.music * this.volumes.master;
    const d = activeVoice ? 0.28 : 1.0; // musique et chant baissent à 28 % sous une voix ou la file
    const tMus = safeVol(baseMus * d * mScale, 0), tChant = safeVol(baseChant * d * mScale, 0);
    const k = Math.min(1, (dt || 0.016) * 5);
    this.music.volume = safeVol(this.music.volume + (tMus - safeVol(this.music.volume, 0.2)) * k, 0.2);
    this.chant.volume = safeVol(this.chant.volume + (tChant - safeVol(this.chant.volume, 0)) * k, 0);
    if (this.musicUrgent) {
      const tU = safeVol((this._urgentTarget || 0) * d * mScale, 0);
      this.musicUrgent.volume = safeVol(this.musicUrgent.volume + (tU - safeVol(this.musicUrgent.volume, 0)) * k, 0);
    }
    if (this.crowdBed) {
      const tC = safeVol((this._crowdBedTarget || 0) * this.volumes.sfx * this.volumes.master * mScale * (activeVoice ? 0.55 : 1), 0);
      this.crowdBed.volume = safeVol(this.crowdBed.volume + (tC - safeVol(this.crowdBed.volume, 0)) * k, 0);
    }
    if (this.batucada) {
      const calmFactor = Math.max(0, Math.min(1, ((this.cortegeValue || 0) - 38) / 40));
      const hideBat = (this.chantActive || activeVoice || (this._urgentRatio || 0) > 0.3) ? 0 : 1;
      const tB = safeVol(0.11 * calmFactor * hideBat * this.volumes.music * this.volumes.master * mScale, 0);
      this.batucada.volume = safeVol(this.batucada.volume + (tB - safeVol(this.batucada.volume, 0)) * k, 0);
      if (tB === 0 && this.batucada.volume < 0.004 && !this.batucada.paused) { try { this.batucada.pause(); } catch (e) {} }
      else if (tB > 0.001 && this.batucada.paused) { this.batucada.play().catch(() => {}); }
    }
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
    name = String(name || '').replace(/^sfx_/, '');
    if (!name) return;
    const now = performance.now();
    const last = this.lastSfxAt.get(name) || 0;
    const cd = name === 'matraque' ? 210 : name === 'poubelle' ? 250 : 420;
    if (now - last < cd) return; // anti-rafale du même effet
    this.lastSfxAt.set(name, now);
    const pool = this.sfxPools.get(name) || [];
    let a = pool.find(x => x.paused || x.ended);
    if (!a) {
      const maxPool = (name === 'matraque' || name === 'poubelle' || name === 'mortier' || name === 'charge_crs') ? 4 : 2;
      if (pool.length >= maxPool) return; // instances limitées par effet sonore
      a = new Audio(this.url('audio/sfx/' + name + '.mp3'));
      pool.push(a);
      this.sfxPools.set(name, pool);
    }
    const atten = Math.max(0.15, 1 - (dist || 0) / 65);
    a.volume = Math.max(0, Math.min(0.75, vol * atten * this.volumes.sfx * this.volumes.master * (this.muted ? 0 : 1)));
    a.playbackRate = (name === 'matraque' || name === 'poubelle') ? (0.9 + Math.random() * 0.2) : 1.0;
    try { a.currentTime = 0; } catch (e) {}
    a.play().catch(() => {});
  }

  playLevelMusic(n) {
    // Une vraie bande-son instrumentale dédiée par niveau (1 à 5)
    this.levelNumMusic = Math.max(1, Math.min(5, n || 1));
    const file = `audio/music/niveau${this.levelNumMusic}.mp3`;
    if (this.batucada && !this._batucadaLoaded) {
      this._batucadaLoaded = true;
      this.batucada.src = this.url('audio/sfx/batucada.mp3');
      this.batucada.loop = true;
      this.batucada.volume = 0;
      this.batucada.play().catch(() => {});
    }
    // Précharger la nappe d'urgence en sourdine (volume piloté par updateDanger/update) pour qu'elle soit prête instantanément
    if (this.musicUrgent && !this.musicUrgent.src) {
      this.musicUrgent.src = this.url('audio/music/bo_encerclement_urgence.mp3');
      this.musicUrgent.loop = true;
      this.musicUrgent.play().catch(() => {});
    }
    if (this.crowdBed && !this.crowdBed.src) {
      this.crowdBed.src = this.url('audio/sfx/foule_tendue.mp3');
      this.crowdBed.loop = true;
      this.crowdBed.play().catch(() => {});
    }
    this._urgentRatio = this._urgentRatio || 0;
    if (this.currentLevelMusic !== file) {
      this.currentLevelMusic = file;
      this.music.src = this.url(file);
      this.music.loop = true;
      this.music.volume = 0.2 * this.volumes.music * this.volumes.master;
      this.music.play().catch(() => {});
    } else if (this.music.paused) {
      this.music.play().catch(() => {});
    }
    if (this.music && !this._musicFallbackBound) {
      this._musicFallbackBound = true;
      this.music.onerror = () => {
        if (!this._musicFallbackDone && this.currentLevelMusic && this.currentLevelMusic.indexOf('niveau') >= 0) {
          this._musicFallbackDone = true;
          this.music.src = this.url('audio/music/bo_marche_urbaine.mp3');
          this.music.play().catch(() => {});
        }
      };
    }
  }

  setCortegeUnity(cortege) {
    this.cortegeValue = Number.isFinite(cortege) ? cortege : 0;
    if (cortege > 50) this.cortegeUnified = true;
    else if (cortege < 30) this.cortegeUnified = false;
    if (this.cortegeUnified && !this.chantActive) this._startChant();
    else if (!this.cortegeUnified && this.chantActive) this._cutChant();
  }

  _chantList() { return this.levelNumMusic === 5 ? CHANT_ROTATION_N5 : CHANT_ROTATION; }

  _startChant(forceIndex) {
    const list = this._chantList();
    if (typeof forceIndex === 'number') this.chantIndex = forceIndex;
    this.chantIndex = (this.chantIndex || 0) % list.length;
    this._contextSongActive = false;
    this.chantActive = true;
    this.chant.loop = false;
    this.chant.src = this.url(list[this.chantIndex]);
    this.chant.volume = 0.30 * this.volumes.music * this.volumes.master;
    this.chant.play().catch(() => {});
  }

  _nextChant() {
    if (!this.chantActive) return;
    this._contextSongActive = false;
    this.chant.loop = false;
    const list = this._chantList();
    this.chantIndex = (this.chantIndex + 1) % list.length;
    this.chant.src = this.url(list[this.chantIndex]);
    this.chant.play().catch(() => {});
  }

  _cutChant() {
    this.chantActive = false;
    this._contextSongActive = false;
    try { this.chant.pause(); } catch (e) {}
  }

  _startChantSpecific(rel, loopIt = true) {
    this.chantActive = true;
    this._contextSongActive = false;
    this.chant.loop = loopIt;
    this.chant.src = this.url(rel);
    this.chant.volume = 0.30 * this.volumes.music * this.volumes.master;
    this.chant.play().catch(() => {});
  }

  triggerManualSlogan(levelNum = 1) {
    if (this.muted) return false;
    const now = performance.now();
    if (now - (this._lastManualSloganAt || -1e9) < 2800) return false;
    // Trois familles en rotation équilibrée sur Espace : anti-Macron/gouvernement, anti-RN/antifasciste, anticapitaliste/social
    const pools = [
      ['foule_07', 'foule_12', 'foule_11', 'foule_13', 'foule_14', 'foule_21', 'foule_17', 'foule_15', 'foule_01', 'foule_02'],
      ['foule_08', 'foule_09', 'foule_27', 'foule_28', 'foule_30', 'foule_31', 'foule_29'],
      ['foule_23', 'foule_24', 'foule_25', 'foule_26', 'foule_18', 'foule_20'],
    ];
    this._manualSloganSeq = (this._manualSloganSeq || 0) + 1;
    const famIdx = (this._manualSloganSeq - 1) % 3;
    const fam = pools[famIdx].filter(id => this.byId.get(id));
    let pick = fam.length ? fam[Math.floor(Math.random() * fam.length)] : 'foule_01';
    if (pick === this._lastManualPick && fam.length > 1) pick = fam[(fam.indexOf(pick) + 1) % fam.length];
    this._lastManualPick = pick;
    return !!this.speak(pick, { manual: true });
  }

  playContextRNChant() {
    const now = performance.now();
    if (!this.cortegeUnified || this._contextSongActive || now - (this._contextSongCooldownAt || -1e9) < 120000) return false;
    this._contextSongCooldownAt = now;
    this._contextSongActive = true;
    this.chantActive = true;
    try { this.chant.pause(); } catch (e) {}
    this.chant.loop = false;
    this.chant.src = this.url('audio/music/chanson_jeunesse_rn.mp3');
    this.chant.volume = 0.30 * this.volumes.music * this.volumes.master;
    this.chant.play().catch(() => {});
    return true;
  }

  setDangerEnabled(on) { this.dangerEnabled = !!on; }
  getDangerStats() { return Object.assign({}, this._dangerStats); }
  resetDangerState() {
    this._dangerLastWarnAt = -99; this._dangerNextBeat = 0; this._dangerMode = 'ok'; this._dangerClock = 0; this._dangerSimPrevT = 0; this._dangerPrevLevel = 0; this._dangerWarnHold = 0; this._dangerWasAlerting = false;
  }

  _dangerGain() {
    if (this.muted || !this.dangerEnabled) return 0;
    const g = (this.volumes.sfx || 0) * (this.volumes.master || 0);
    return g > 0.01 ? g : 0;
  }

  // Note douce Web Audio (oscillateur filtré + enveloppe, déconnecté automatiquement en fin de son)
  _dangerTone(fStart, fEnd, dur, type = 'triangle', gain = 0.25, delaySec = 0, lpHz = 1800) {
    const ctx = this._ctx;
    if (!ctx || ctx.state !== 'running') return false;
    try {
      const t0 = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator(), filt = ctx.createBiquadFilter(), g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fStart, t0);
      if (fEnd !== fStart) osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t0 + dur);
      filt.type = 'lowpass'; filt.frequency.setValueAtTime(lpHz, t0); filt.Q.value = 0.7;
      const peak = Math.max(0.001, gain * this._dangerGain());
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.016);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(filt); filt.connect(g); g.connect(ctx.destination);
      osc.onended = () => { try { osc.disconnect(); filt.disconnect(); g.disconnect(); } catch (e) {} };
      osc.start(t0); osc.stop(t0 + dur + 0.04);
      this._dangerStats.tonesPlayed++;
      return true;
    } catch (e) { return false; }
  }

  // Alerte orange "éloigné du cortège" : deux notes radar feutrées descendantes, distinctes des sirènes CRS
  _playWarnSignal() {
    this._dangerTone(392, 370, 0.14, 'triangle', 0.26, 0, 1400);
    this._dangerTone(294, 262, 0.20, 'triangle', 0.26, 0.17, 1400);
    this._dangerStats.warn++;
  }

  // Sting de passage en encerclement rouge : double signal urgent mais filtré (non strident)
  _playDangerSting() {
    this._dangerTone(520, 720, 0.11, 'sawtooth', 0.22, 0, 1650);
    this._dangerTone(520, 760, 0.13, 'sawtooth', 0.22, 0.15, 1750);
    this._dangerStats.sting++;
  }

  // Battement de cœur "lub-dub" audible aussi sur haut-parleur de téléphone (composante sourde 150-260 Hz + basse)
  _playHeartbeat(isCrit, pct) {
    const heavy = isCrit ? 1.0 : 0.82;
    const playOne = (off, scale) => {
      this._dangerTone(155 * scale, 95 * scale, 0.105, 'triangle', 0.30 * heavy, off, 420);
      this._dangerTone(72, 45, 0.13, 'sine', 0.42 * heavy, off, 200);
    };
    playOne(0, 1.0);
    playOne(0.155, 0.88); // second temps du doublet cardiaque
    this._dangerStats.beat++;
    if (isCrit) {
      // Bip d'alerte de capture imminente : plus court et plus aigu quand on approche de 100%
      const fTop = 880 + (pct - 55) * 4.5;
      this._dangerTone(fTop, fTop * 0.82, 0.075, 'square', 0.14, 0.01, 2400);
      this._dangerStats.critBeep++;
    }
  }

  // Retour au calme quand on retrouve sa foule (deux notes chaudes ascendantes)
  _playReliefSignal() {
    this._dangerTone(349, 392, 0.15, 'triangle', 0.24, 0, 1600);
    this._dangerTone(523, 587, 0.26, 'triangle', 0.24, 0.15, 1800);
    this._dangerStats.relief++;
  }

  // Appelé à chaque frame du jeu : joue uniquement en mode play non pausé, non fini, sans choix modal ouvert
  updateDanger(dt, sim, active = true) {
    if (!active || !sim) {
      this._urgentTarget = 0; this._urgentRatio = 0; this._crowdBedTarget = 0;
    } else {
      const uMode = computeDanger(sim).mode;
      const urg = uMode === 'crit' ? 1 : uMode === 'danger' ? 0.65 : 0;
      this._urgentTarget = 0.34 * urg * this.volumes.music;
      this._urgentRatio = urg;
      this._crowdBedTarget = 0.08;
    }
    if (!this._ctx || this._ctx.state !== 'running') return;
    if (!active || !sim) {
      // En pause/menu/modale : coupure nette des prochains battements sans rejouer le sting au retour
      this._dangerNextBeat = 0;
      return;
    }
    const stepDt = Math.min(0.12, Math.max(0, dt || 0));
    this._dangerClock += stepDt;
    if (sim.time < (this._dangerSimPrevT || 0) - 0.5 || sim.levelNum !== this._dangerPrevLevel) {
      this.resetDangerState();
    }
    this._dangerSimPrevT = sim.time; this._dangerPrevLevel = sim.levelNum;

    const dg = computeDanger(sim);
    const mode = dg.mode;
    const prevMode = this._dangerMode;
    const nowSec = this._dangerClock;
    const g = this._dangerGain();

    // Son d'apaisement unique quand on revient au vert sûr après une alerte (même en traversant l'état transitoire recover)
    if (mode === 'warn' || mode === 'danger' || mode === 'crit') this._dangerWasAlerting = true;
    if (mode === 'ok' && this._dangerWasAlerting) {
      if (g > 0) this._playReliefSignal();
      this._dangerWasAlerting = false;
      this._dangerNextBeat = 0;
    }

    if (mode === 'warn') {
      // Confirmation de 0,25 s (aucun faux bip si passage transitoire d'une frame), puis rappel rare (>= 6,5 s)
      this._dangerWarnHold = (this._dangerWarnHold || 0) + stepDt;
      const lastWarn = this._dangerLastWarnAt;
      if (this._dangerWarnHold >= 0.25 && nowSec - lastWarn >= 6.5) {
        if (g > 0) this._playWarnSignal();
        this._dangerLastWarnAt = nowSec;
      }
      this._dangerNextBeat = 0.3;
    } else if (mode === 'danger' || mode === 'crit') {
      this._dangerWarnHold = 0;
      if (mode === 'danger' && prevMode !== 'danger' && prevMode !== 'crit') {
        if (g > 0) this._playDangerSting();
        try { this.sfx('charge_crs', 0.5, 4); } catch (e) {}
        this._dangerNextBeat = 0.35;
      }
      if (mode === 'crit' && prevMode !== 'crit' && prevMode !== 'danger') {
        this._dangerNextBeat = Math.min(this._dangerNextBeat, 0.2);
      }
      const pct = dg.pct;
      const interval = mode === 'crit'
        ? Math.max(0.26, Math.min(0.62, 0.62 - ((pct - 55) / 45) * 0.34))
        : Math.max(0.62, Math.min(1.25, 1.25 - (pct / 55) * 0.6));
      this._dangerNextBeat -= stepDt;
      if (this._dangerNextBeat <= 0) {
        if (g > 0) this._playHeartbeat(mode === 'crit', pct);
        this._dangerNextBeat = interval * (0.95 + Math.random() * 0.1);
      }
    } else {
      this._dangerWarnHold = 0;
      this._dangerNextBeat = Math.min(this._dangerNextBeat, 0.3);
    }
    this._dangerMode = mode;
  }

  stopMusic() {
    try { this.music.pause(); } catch (e) {}
    if (this.musicUrgent) { try { this.musicUrgent.pause(); } catch (e) {} this.musicUrgent.src = ''; this.musicUrgent.load(); }
    if (this.crowdBed) { try { this.crowdBed.pause(); } catch (e) {} }
    if (this.batucada) { try { this.batucada.pause(); } catch (e) {} }
    this._batucadaLoaded = false;
    this._urgentTarget = 0; this._urgentRatio = 0; this._crowdBedTarget = 0;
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
    if (this._startChantSpecific) this._startChantSpecific('audio/music/internationale.mp3', true);
  }
}
