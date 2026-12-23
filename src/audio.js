// AudioManager — voix ElevenLabs pré-générées, sous-titres synchronisés, SFX, musiques et chansons partisanes.
// Aucun appel réseau vers une API : uniquement des MP3 statiques servis par le même domaine.

const CHANT_ROTATION = [
  'chanson_on_est_la', 'chanson_la_rue_est_a_nous', 'chanson_on_lache_rien',
  'chanson_resistance', 'internationale', 'bella_ciao',
];

export class AudioManager {
  constructor() {
    this.data = { voices: [], levels: [], endings: [], choices: [] };
    this.byId = new Map();
    this.current = null;          // { audio, entry, timer }
    this.queue = [];              // file d'attente courte (pas de superposition de voix)
    this.cooldowns = new Map();    // par character pour éviter le spam vocal
    this.subtitleEl = null;
    this.speakerEl = null;
    this.textEl = null;
    this.sfxPools = new Map();
    this.lastSfxAt = new Map();
    this.music = new Audio();
    this.music.loop = true;
    this.music.volume = 0.28;
    this.chant = new Audio();
    this.chant.loop = false;      // playlist cyclique gérée dans onended
    this.chant.volume = 0.42;
    this.chantIndex = 0;
    this.chantActive = false;
    this.cortegeUnified = false;
    this.currentLevelMusic = '';
    this.volumes = { master: 0.9, voice: 1.0, music: 0.8, sfx: 0.85 };
    this.muted = false;
    this.chant.onended = () => { this._nextChant(); };
    this.chant.onerror = () => { setTimeout(() => this._nextChant(), 600); };
  }

  async load(baseUrl = '') {
    this.baseUrl = baseUrl;
    const res = await fetch(baseUrl + 'data/dialogues.json');
    this.data = await res.json();
    for (const v of this.data.voices) this.byId.set(v.id, v);
    this.subtitleEl = document.getElementById('subtitle-box');
    this.speakerEl = document.getElementById('subtitle-speaker');
    this.textEl = document.getElementById('subtitle-text');
    this.onSubtitle = null; // callback(text, speakerLabel)
    return this.data;
  }

  url(rel) { return (this.baseUrl || '') + rel; }

  unlock() {
    // Déblocage navigateur : petit buffer muet via Web Audio + volume Audio
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !this._ctx) { this._ctx = new AC(); }
      if (this._ctx && this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
    } catch (e) {}
  }

  setVolumes(v) {
    Object.assign(this.volumes, v || {});
    this.music.volume = 0.28 * this.volumes.music * this.volumes.master * (this.muted ? 0 : 1);
    this.chant.volume = 0.42 * this.volumes.music * this.volumes.master * (this.muted ? 0 : 1);
  }

  setMuted(m) {
    this.muted = !!m;
    this.setVolumes({});
    if (this.muted && this.current) { try { this.current.audio.pause(); } catch (e) {} }
  }

  // Lit une entrée du catalogue par son identifiant. Renvoie l'entrée.
  speak(id, opts = {}) {
    const entry = this.byId.get(id);
    if (!entry) return null;
    const priority = !!opts.priority;
    const label = opts.speakerLabel || entry.speaker;
    const showText = opts.subtitleText || entry.text;

    if (this.current) {
      if (priority || this.queue.length >= 2) {
        this._stopCurrent();
      } else if (!this._isSameChar(entry.character)) {
        // On laisse finir une courte réplique en cours ; on place la nouvelle en file (max 2)
        this.queue.push({ id, label, text: showText });
        this._renderSubtitle(label, showText, true);
        return entry;
      } else {
        this._stopCurrent();
      }
    }
    this._playNow(entry, label, showText);
    return entry;
  }

  // Sous-titre pour un texte affiché dont on lit l'audio personnalisé (ex: option de choix)
  speakCustom(text, audioRel, label = 'Sacha', duration = 3.0, opts = {}) {
    if (this.current) this._stopCurrent();
    const entry = { id: 'custom_' + Math.random(), character: 'narr', duration, audio: audioRel, text };
    this._playNow(entry, label, text, opts);
  }

  _isSameChar(ch) { return this.current && this.current.entry.character === ch; }

  _playNow(entry, label, text, opts = {}) {
    const a = new Audio(this.url(entry.audio));
    a.volume = Math.min(1, this.volumes.voice * this.volumes.master * (this.muted ? 0 : 1));
    this.current = { audio: a, entry };
    this.cooldowns.set(entry.character, performance.now());
    this._renderSubtitle(label, text, false);
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      if (this.current && this.current.audio === a) this.current = null;
      if (this.queue.length && !(opts && opts.holdSubtitle)) {
        const nxt = this.queue.shift();
        const e2 = this.byId.get(nxt.id);
        if (e2) this._playNow(e2, nxt.label, nxt.text);
      } else if (!this.queue.length) {
        this._clearSubtitleLater();
      }
    };
    a.onended = finish;
    a.onerror = () => { finish(); };
    a.play().catch(() => {
      // Autoplay refusé avant interaction : le sous-titre reste visible la durée réelle
      setTimeout(finish, Math.min(6000, (entry.duration || 3) * 1000));
    });
    const ms = Math.max(1200, (entry.duration || 3.2) * 1000 + 350);
    this._subTimer = setTimeout(() => { finish(); }, ms);
  }

  _renderSubtitle(speakerLabel, text, queued) {
    clearTimeout(this._subTimer);
    clearTimeout(this._subHideTimer);
    if (!this.subtitleEl) return;
    this.subtitleEl.classList.remove('hidden');
    this.subtitleEl.classList.toggle('queued', !!queued);
    this.speakerEl.textContent = speakerLabel || '';
    this.textEl.textContent = text || '';
    this.onSubtitle && this.onSubtitle(text, speakerLabel);
  }

  _clearSubtitleLater() {
    clearTimeout(this._subTimer);
    this._subTimer = setTimeout(() => {
      if (!this.current && !this.queue.length && this.subtitleEl) this.subtitleEl.classList.add('hidden');
    }, 450);
  }

  _stopCurrent() {
    if (this.current) {
      try { this.current.audio.pause(); this.current.audio.src = ''; } catch (e) {}
      this.current = null;
    }
    clearTimeout(this._subTimer);
  }

  stopAllVoices() {
    this._stopCurrent();
    this.queue.length = 0;
    if (this.subtitleEl) this.subtitleEl.classList.add('hidden');
  }

  // Déclenchement contextuel : évite de répéter un personnage en boucle
  speakCooldown(id, minGapSec = 20, opts = {}) {
    const entry = this.byId.get(id);
    if (!entry) return false;
    const last = this.cooldowns.get(entry.character) || 0;
    const lastId = this.cooldowns.get('id_' + id) || 0;
    const now = performance.now();
    if (now - last < minGapSec * 1000 || now - lastId < 60 * 1000) return false;
    this.cooldowns.set('id_' + id, now);
    this.speak(id, opts);
    return true;
  }

  sfx(name, vol = 1, dist = 0) {
    const now = performance.now();
    const last = this.lastSfxAt.get(name) || 0;
    if (now - last < 120) return; // anti-empilement du même bruit dans la même frame
    this.lastSfxAt.set(name, now);
    const pool = this.sfxPools.get(name) || [];
    let a = pool.find(x => x.paused || x.ended);
    if (!a) {
      if (pool.length >= 4) return;
      a = new Audio(this.url('audio/sfx/' + name + '.mp3'));
      pool.push(a);
      this.sfxPools.set(name, pool);
    }
    const atten = Math.max(0.12, 1 - (dist || 0) / 180);
    a.volume = Math.max(0, Math.min(1, vol * atten * this.volumes.sfx * this.volumes.master * (this.muted ? 0 : 1)));
    try { a.currentTime = 0; } catch (e) {}
    a.play().catch(() => {});
  }

  playLevelMusic(n) {
    const file = `audio/music/niveau${n}.mp3`;
    if (this.currentLevelMusic !== file) {
      this.currentLevelMusic = file;
      this.music.src = this.url(file);
      this.music.loop = true;
      this.music.volume = 0.28 * this.volumes.music * this.volumes.master;
      this.music.play().catch(() => {});
    } else if (this.music.paused) {
      this.music.play().catch(() => {});
    }
  }

  // Chansons partisanes en boucle quand le cortège est uni, coupées quand il se disperse.
  setCortegeUnity(cortege) {
    const wasUnified = this.cortegeUnified;
    if (cortege >= 55) this.cortegeUnified = true;
    else if (cortege < 45) this.cortegeUnified = false;

    if (this.cortegeUnified && !this.chantActive) {
      this._startChant(wasUnified ? null : this.chantIndex);
    } else if (!this.cortegeUnified && this.chantActive) {
      this._cutChant();
    }
  }

  _startChant(forceIndex) {
    if (typeof forceIndex === 'number') this.chantIndex = forceIndex;
    this.chantActive = true;
    const playCurrent = () => {
      if (!this.chantActive) return;
      this.chant.src = this.url('audio/music/' + CHANT_ROTATION[this.chantIndex % CHANT_ROTATION.length] + '.mp3');
      this.chant.volume = 0.42 * this.volumes.music * this.volumes.master;
      this.chant.play().catch(() => {});
      this.music.volume = 0.14 * this.volumes.music * this.volumes.master; // léger ducking sous le chant
    };
    playCurrent();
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
    this.music.volume = 0.28 * this.volumes.music * this.volumes.master;
  }

  stopMusic() {
    try { this.music.pause(); } catch (e) {}
    this._cutChant();
    this.currentLevelMusic = '';
  }

  // Pour écran de transition : texte + voix off + musique du niveau
  playTransition(n, text) {
    this.stopAllVoices();
    this.stopMusic();
    this.playLevelMusic(n);
    const lv = this.data.levels.find(l => l.n === n);
    const aid = lv ? lv.transAudio : null;
    if (aid && this.byId.get(aid)) {
      const e = this.byId.get(aid);
      this.speak(aid, { priority: true, subtitleText: text || e.text });
    }
  }

  playEnding(ending) {
    this.stopAllVoices();
    this.stopMusic();
    this.playLevelMusic(5);
    const map = { 'La Rue': 'fin_rue', 'La Préfecture': 'fin_prefecture', 'Le Pont': 'fin_pont' };
    const aid = map[ending.title] || ending.audio || 'fin_rue';
    this.speak(aid, { priority: true, subtitleText: (this.byId.get(aid) || {}).text || ending.full });
  }
}
