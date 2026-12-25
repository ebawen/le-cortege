import * as THREE from 'three';
import { Nav } from './nav.js';
import { AudioManager } from './audio.js';
import { World } from './world.js';
import { CharacterSystem, TARGET_H } from './characters.js';
import { Simulation, PROJ_TYPES, CHOICES_DATA } from './sim.js';
import { LiveDialogueDirector } from './live_dialogues.js';
import { UIManager } from './ui.js';
import { MapView } from './mapview.js';
import { setupTouchControls } from './touch.js';

const BASE_FOV = 60; // degrés (avec masque : -30 % = 46,2°)

class GameApp {
  constructor() {
    this.mode = 'loader'; // loader | title | options | credits | transition | play | pause | gameover | ending
    this.sessionActive = false;
    this.currentLevel = 1;
    this.keys = new Set();
    this.camYaw = 0;
    this.camPitch = 0.05;
    this.camDist = 4.35;
    this.sens = 1;
    this.pointerLocked = false;
    this.dragging = false;
    this.dragStart = { x: 0, y: 0, t: 0 };
    this.dragMoved = 0;
    this._lockTime = 0;
    const touchParam = new URLSearchParams(window.location.search).get('touch');
    this.touchMode = touchParam === '1' || (touchParam !== '0' && !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches));
    this.touchMove = { f: 0, r: 0, sprint: false };
    this.qteDummy = new THREE.Vector3();

    const canvas = document.getElementById('game-canvas');
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.touchMode, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.touchMode ? 1.25 : 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rname = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      this.softwareGL = /SwiftShader|llvmpipe|Software/i.test(rname);
    } catch (e) { this.softwareGL = false; }
    if (this.softwareGL) { renderer.setPixelRatio(1); }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.4, 3000);
    const _onFsChange = () => {
      setTimeout(() => {
        if (this.camera && this.renderer) {
          this.camera.aspect = window.innerWidth / window.innerHeight;
          this.camera.updateProjectionMatrix();
          this.renderer.setSize(window.innerWidth, window.innerHeight);
        }
      }, 80);
      if (!(document.fullscreenElement || document.webkitFullscreenElement) && window.screen && screen.orientation && screen.orientation.unlock) {
        try { screen.orientation.unlock(); } catch (_) {}
      }
    };
    document.addEventListener('fullscreenchange', _onFsChange);
    document.addEventListener('webkitfullscreenchange', _onFsChange);
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
    window.addEventListener('wheel', (e) => { if (this.mode === 'play') this.camDist = Math.max(3.2, Math.min(8.5, this.camDist + e.deltaY * 0.004)); }, { passive: true });

    this.audio = new AudioManager();
    this.clock = performance.now();
    this._boot();
  }

  async _boot() {
    this.ui = new UIManager({
      onPlay: () => { this.audio.unlock(); this.startNewGame(); },
      onContinue: () => this.continueFromTransition(),
      onOptions: () => this.openOptions(),
      onCredits: () => { this.audio.unlock(); this.openCredits(); },
      onBackOptions: (prev) => this.closeOptions(prev),
      onBackCredits: () => { this.mode = 'title'; this.ui.show('title'); this._titleVoiceIfNeeded(); },
      onResume: () => this.resumeGame(),
      onPause: () => this.pauseGame(),
      onQuit: () => this.quitToTitle(),
      onCheckpoint: () => this.resumeCheckpoint(),
      onReplay: () => this.startNewGame(),
      onChoose: (opt) => this.applyChoice(opt),
      onSelectProj: (type) => { this.sim.state.selectedProj = type; },
      onUse: (what) => this.useQuickItem(what),
      onOptionChange: (key, val) => this.applyOption(key, val),
      onToggleMap: (force) => this.toggleMap(force),
      onToggleInventory: (force) => this.toggleInventory(force),
      onOpenHowto: () => this.openHowto(),
      onCloseHowto: () => this.closeHowto(),
      onToggleFullscreen: () => this.toggleFullscreen(),
    });
    this.mapView = new MapView();

    const [gameData, navBuf, routes, dlg] = await Promise.all([
      fetch('data/game_data.json').then(r => r.json()),
      fetch('data/nav.bin').then(r => r.arrayBuffer()),
      fetch('data/routes.json').then(r => r.json()),
      this.audio.load(''),
    ]);
    this.nav = new Nav(gameData, navBuf);
    this.routes = routes;

    this.ui.setProgress(18, 'Chargement de La Boucle…');
    this.world = new World(this.scene, this.renderer, this.nav);
    await this.world.load();

    this.ui.setProgress(58, 'Chargement des personnages…');
    this.chars = new CharacterSystem(this.scene, this.nav);
    await this.chars.load((done, total) => {
      this.ui.setProgress(58 + Math.round(done / total * 38), `Chargement des personnages… ${done}/${total}`);
    });

    this.sim = new Simulation({ nav: this.nav, data: this.audio.data, routes, audio: this.audio, world: this.world });
    this.liveDialogues = new LiveDialogueDirector(this.sim, this.audio);
    this.liveDialogues.load('').catch((e) => console.warn('[live-dialogues] init:', e));
    this.sim.hooks.onLevelComplete = (n) => this.onLevelComplete(n);
    this.sim.hooks.onGameOver = (why) => this.onGameOver(why);
    this.sim.hooks.onChoiceOpen = (ch) => this.onChoiceOpen(ch);
    this.sim.hooks.onChoiceClosed = () => { this.ui.closeChoice(); this.sim.pendingChoice = null; };
    this.sim.hooks.onEnding = (e) => this.onEnding(e);

    // Placer Sacha en démo sur la Place de la Révolution pour l'écran titre
    this.sim.startLevel(1);
    this._placeForTitleBackdrop();

    this._wireInputs();
    setupTouchControls(this);
    this.audio.onSubtitle = () => {};
    // Plus de texte narratif par-dessus l'écran de transition : seul le texte du niveau reste affiché.

    this.ready = true;
    window.__CORTEGE = this._exposeAPI();
    this.ui.show('title');
    this.mode = 'title';
    this._loop();
  }

  _titleVoiceIfNeeded() {
    // Menu principal volontairement silencieux en narration (aucune bulle ni voix off par-dessus les boutons).
  }

  _placeForTitleBackdrop() {
    this._placeAtSafeTitle(-292, -510);
    for (let i = 0; i < this.sim.allies.length; i++) {
      const a = this.sim.allies[i];
      const ang = a.offA, r = 6 + (i % 5) * 4;
      a.x = -295 + Math.cos(ang) * r; a.z = -515 + Math.sin(ang) * r; a.speed = 0;
    }
    for (const c of this.sim.crs) { c.x = -295; c.z = -445; c.active = false; }
  }
  _placeAtSafeTitle(x, z) { this.sim.player.x = x; this.sim.player.z = z; }

  // Cible visée par le centre de l'écran projetée sur le sol
  computeAimPoint(maxRange = 90) {
    const cam = this.camera;
    const o = cam.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    let prevT = 2;
    for (let t = 6; t < 260; t += 3) {
      const x = o.x + dir.x * t, y = o.y + dir.y * t, z = o.z + dir.z * t;
      if (y <= this.nav.groundY(x, z) + 0.5) {
        // Revenir à la distance préférée si plus loin que maxRange
        let hitX = x, hitZ = z;
        const px = this.sim.player.x, pz = this.sim.player.z;
        const d = Math.hypot(hitX - px, hitZ - pz);
        if (d > maxRange) {
          const fx = dir.x / Math.max(1e-5, Math.hypot(dir.x, dir.z)), fz = dir.z / Math.max(1e-5, Math.hypot(dir.x, dir.z));
          hitX = px + fx * maxRange; hitZ = pz + fz * maxRange;
        }
        return { x: hitX, z: hitZ };
      }
      prevT = t;
    }
    // Fallback : projection horizontale à 50 u devant Sacha
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    return { x: this.sim.player.x + fx * 55, z: this.sim.player.z + fz * 55 };
  }

  _wireInputs() {
    const canvas = this.canvas;
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
      if (this.pointerLocked) this._lockTime = performance.now();
      else if (this.mode === 'play' && !this.touchMode && performance.now() - this._lockTime > 900 && !this.sim.pendingChoice && !this.ui.isInventoryOpen() && !(this.mapView && this.mapView.openState) && !this._e2e) {
        this.pauseGame();
      }
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || this.touchMode) return;
      if (this.mode !== 'play') return;
      this.audio.unlock();
      if (e.button === 2) {
        this.sim.dodge();
        return;
      }
      if (e.button === 0) {
        this.dragging = true; this.dragMoved = 0;
        this.dragStart = { x: e.clientX, y: e.clientY, t: performance.now() };
        if (!this.pointerLocked && !this._e2e) {
          try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch' || this.touchMode) return;
      if (e.button !== 0 || !this.dragging) return;
      this.dragging = false;
      if (this.mode === 'play' && !this.sim.pendingChoice && this.dragMoved < 9) {
        const maxR = PROJ_TYPES[this.sim.state.selectedProj].range;
        const aim = this.computeAimPoint(maxR);
        this.sim.faceYaw(Math.atan2(aim.x - this.sim.player.x, aim.z - this.sim.player.z));
        this.sim.throwProjectile(this.sim.state.selectedProj, aim.x, aim.z);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || this.touchMode) return;
      if (this.mode !== 'play') return;
      if (this.pointerLocked) {
        this.camYaw -= (e.movementX || 0) * 0.0023 * this.sens;
        this.camPitch = Math.max(-0.22, Math.min(0.65, this.camPitch + (e.movementY || 0) * 0.002 * this.sens));
      } else if (this.dragging) {
        const dx = e.clientX - this.dragStart.x, dy = e.clientY - this.dragStart.y;
        this.dragMoved = Math.max(this.dragMoved, Math.hypot(dx, dy));
        if (this._lastMove) {
          this.camYaw -= (e.clientX - this._lastMove.x) * 0.0045 * this.sens;
          this.camPitch = Math.max(-0.22, Math.min(0.65, this.camPitch + (e.clientY - this._lastMove.y) * 0.0035 * this.sens));
        }
        this._lastMove = { x: e.clientX, y: e.clientY };
      }
      if (!this.dragging) this._lastMove = null;
    });

    canvas.addEventListener('wheel', (e) => {
      if (this.mode !== 'play') return;
      this.camDist = Math.max(9, Math.min(26, this.camDist + Math.sign(e.deltaY) * 1.4));
      e.preventDefault();
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (this.mode === 'transition' && e.code === 'Enter') { this.continueFromTransition(); return; }

      if (e.code === 'Tab') {
        if (this.mode === 'play') { e.preventDefault(); this.toggleInventory(); }
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        this.handleEscape();
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) { e.preventDefault(); if (this.mode === 'play' || this.mode === 'pause') this.toggleFullscreen(); return; }
      if (e.code === 'KeyM' && !e.repeat) {
        if (this.mode === 'play' || (this.mapView && this.mapView.openState)) { e.preventDefault(); this.toggleMap(); }
        return;
      }
      if (this.mode !== 'play' || e.repeat) return;

      // Choix moraux via 1 / 2
      if (this.sim.pendingChoice && (e.code === 'Digit1' || e.code === 'Numpad1')) { this.applyChoice('A'); return; }
      if (this.sim.pendingChoice && (e.code === 'Digit2' || e.code === 'Numpad2')) { this.applyChoice('B'); return; }
      if (this.sim.pendingChoice) return;

      switch (e.code) {
        case 'Space': e.preventDefault(); this.sim.qteKey(); break;
        case 'KeyE': this.sim.interact(); break;
        case 'KeyG': this.sim.toggleMask(); break;
        case 'KeyX': this.sim.useSerum(); break;
        case 'KeyR': this.sim.useBandage(); break;
        case 'KeyB': this.sim.buildBarricade(); break;
        case 'Digit3': this.sim.state.selectedProj = 'mortar'; break;
        case 'Digit4': this.sim.state.selectedProj = 'stone'; break;
        case 'Digit5': this.sim.state.selectedProj = 'bottle'; break;
        case 'Digit6': this.sim.state.selectedProj = 'bin'; break;
      }
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); });
  }

  toggleInventory(force) {
    const wantOpen = force !== undefined ? !!force : !this.ui.isInventoryOpen();
    if (wantOpen) {
      if (this.mode !== 'play' || this.sim.ended || this.sim.pendingChoice) return false;
      if (this.mapView && this.mapView.openState) return false;
      this.ui.openInventory(this.sim);
      this.sim.paused = true;
      this.keys.clear();
      if (this.touchMove) { this.touchMove.f = 0; this.touchMove.r = 0; this.touchMove.sprint = false; }
      this.audio.sfx('radio', 0.35);
    } else {
      this.ui.closeInventory();
      if (this.mode === 'play' && !this.sim.pendingChoice && !(this.mapView && this.mapView.openState)) {
        this.sim.paused = false;
      }
      this.keys.clear();
      if (this.touchMove) { this.touchMove.f = 0; this.touchMove.r = 0; this.touchMove.sprint = false; }
    }
    return wantOpen;
  }

  handleEscape() {
    if (this.mapView && this.mapView.openState) { this.toggleMap(false); return; }
    if (this.mode === 'howto') { this.closeHowto(); return; }
    if (this.ui.isInventoryOpen()) { this.toggleInventory(false); return; }
    if (this.mode === 'play') this.pauseGame();
    else if (this.mode === 'pause') this.resumeGame();
    else if (this.mode === 'options') this.closeOptions(this.ui.prevScreen);
    else if (this.mode === 'credits') { this.mode = 'title'; this.ui.show('title'); }
  }

  async toggleFullscreen() {
    const doc = document;
    const root = doc.documentElement;
    try {
      this.audio && this.audio.unlock && this.audio.unlock();
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (fsEl) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        setTimeout(() => { if (this.ui && this.ui.syncFsLabels) this.ui.syncFsLabels(); }, 120);
      } else {
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        if (!req) { this.ui.showToast('Plein écran non fourni par ce navigateur. Sur iPhone : Partager → Sur l’écran d’accueil, ou tourne en horizontal.'); return false; }
        try { await req.call(root, { navigationUI: 'hide' }); }
        catch (_) { await req.call(root); }
        const syncLater = () => { if (this.ui && this.ui.syncFsLabels) this.ui.syncFsLabels(); };
        setTimeout(syncLater, 80); setTimeout(syncLater, 350);
        // En horizontal sur mobile : garder le paysage verrouillé tant que le plein écran est actif
        if (this.touchMode && window.innerWidth > window.innerHeight && window.screen && screen.orientation && screen.orientation.lock) {
          try { await screen.orientation.lock('landscape'); } catch (_) {}
        }
      }
      if (this.camera && this.renderer) {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
      }
      return true;
    } catch (err) {
      if (this.ui && this.ui.showToast) this.ui.showToast('Plein écran refusé par le navigateur — tu peux jouer en mode horizontal.');
      return false;
    }
  }

  toggleMap(force) {
    if (!this.mapView) return;
    const openNow = force !== undefined ? !!force : !this.mapView.openState;
    if (openNow) {
      if (this.mode !== 'play' || this.sim.ended) return;
      if (this.ui.isInventoryOpen()) this.ui.closeInventory();
      this.keys.clear();
      if (this.touchMove) { this.touchMove.f = 0; this.touchMove.r = 0; this.touchMove.sprint = false; }
      this.mapView.open();
      const npEl = document.getElementById('nav-pointer'); if (npEl) npEl.classList.add('hidden');
      const caEl = document.getElementById('context-action'); if (caEl) caEl.classList.add('hidden');
      this.sim.paused = true; // consultation tactique = pause de la rue
      this.audio.sfx('radio', 0.3);
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      this.mapView.close();
      this.keys.clear();
      if (this.touchMove) { this.touchMove.f = 0; this.touchMove.r = 0; this.touchMove.sprint = false; }
      if (this.mode === 'play' && !this.sim.pendingChoice && !this.ui.isInventoryOpen()) {
        this.sim.paused = false;
        if (!this.touchMode) this._tryLockPointer();
      }
    }
  }

  openHowto() {
    this.audio.unlock();
    this._howtoPrev = (this.mode === 'pause') ? 'pause' : 'title';
    if (this.mapView && this.mapView.openState) this.mapView.close();
    this.mode = 'howto';
    this.sim.paused = true;
    this.ui.show('howto');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeHowto() {
    const prev = this._howtoPrev || 'title';
    this.mode = prev;
    if (prev === 'pause') { this.sim.paused = true; this.ui.show('pause'); }
    else { this.ui.show('title'); this._titleVoiceIfNeeded(); }
  }

  pauseGame() {
    if (this.mapView && this.mapView.openState) this.mapView.close();
    if (this.mode !== 'play') return;
    this.ui.closeInventory();
    this.keys.clear();
    if (this.touchMove) { this.touchMove.f = 0; this.touchMove.r = 0; this.touchMove.sprint = false; }
    this.mode = 'pause'; this.sim.paused = true;
    this.ui.show('pause');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resumeGame() {
    if (this.mode !== 'pause') return;
    this.mode = 'play'; this.sim.paused = false;
    this.ui.show('play');
    if (this.sim.pendingChoice) this.ui.openChoice(this.sim.pendingChoice);
    this._tryLockPointer();
  }

  openOptions() {
    if (this.mode === 'play') { this.pauseGame(); }
    this.mode = 'options';
    this.ui.show('options');
  }

  closeOptions(prev) {
    if (prev === 'pause') { this.mode = 'pause'; this.ui.show('pause'); }
    else { this.mode = 'title'; this.ui.show('title'); this._titleVoiceIfNeeded(); }
  }

  openCredits() {
    this.mode = 'credits';
    this.ui.show('credits');
  }

  _setShadows(val) {
    this.renderer.shadowMap.enabled = val;
    this.renderer.shadowMap.needsUpdate = true;
    this.scene.traverse(o => {
      if (!o.material) return;
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      arr.forEach(mt => { mt.needsUpdate = true; });
    });
  }

  applyOption(key, val) {
    if (key === 'sens') { this.sens = val; return; }
    if (key === 'shadows') { this._setShadows(!!val); return; }
    if (key === 'danger') { if (this.audio) this.audio.setDangerEnabled(!!val); return; }
    this.audio.volumes[key] = val;
    this.audio.setVolumes(this.audio.volumes);
    if (this.audio.current) this.audio.current.audio.volume = this.audio.volumes.voice * this.audio.volumes.master;
  }

  useQuickItem(what) {
    if (this.mode !== 'play') return;
    if (what === 'mask') this.sim.toggleMask();
    else if (what === 'serum') this.sim.useSerum();
    else if (what === 'bandage') this.sim.useBandage();
    else if (what === 'barricade') this.sim.buildBarricade();
  }

  _tryLockPointer() {
    if (this._e2e || this.touchMode) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }

  startNewGame() {
    this.audio.unlock();
    this.audio.stopAllVoices();
    this.audio.stopMusic();
    this.sim._resetState();
    this.sim.state.inv = { mortar: 2, stone: 10, bottle: 3, bin: 1, serum: 1, bandage: 2 };
    this.sessionActive = true;
    this.openTransition(1);
  }

  openTransition(n) {
    this._snapNext = true;
    this.currentLevel = n;
    this.mode = 'transition';
    this.sim.paused = true;
    this.ui.closeChoice();
    this.ui.closeInventory();
    const lv = this.audio.data.levels.find(l => l.n === n);
    this.ui.showTransition(lv);
    const entry = this.audio.byId.get(lv.transAudio);
    const bodyText = entry ? entry.text : lv.transition;
    this.ui.setTransitionBody(bodyText);
    this.sim.startLevel(n); // le niveau est prêt derrière l'écran
    this.sim.player.x = this.routes[n - 1].start[0]; this.sim.player.z = this.routes[n - 1].start[1];
    this.camYaw = this._initialRouteYaw(n);
    this.sim.paused = true; // startLevel remet paused=false : la transition doit rester figee
    this.audio.playTransition(n, bodyText);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _initialRouteYaw(n) {
    const r = this.routes[n - 1];
    const p0 = r.phases[0], s = r.start;
    return Math.atan2(p0[0] - s[0], p0[1] - s[1]);
  }

  continueFromTransition() {
    if (this.mode !== 'transition') return;
    this.audio.stopAllVoices();
    this.mode = 'play';
    this.sim.paused = false;
    this.sim.startLevel(this.currentLevel);
    // Placer Sacha au point de départ du niveau (startLevel le fait déjà)
    this.camYaw = this._initialRouteYaw(this.currentLevel);
    this.ui.show('play');
    this.sim.beginPlay();
    this._tryLockPointer();
      this.camYaw = Math.atan2(this.sim.objectivePoint.x - this.sim.player.x, this.sim.objectivePoint.z - this.sim.player.z);
    this._snapCameraBehindPlayer();
  }

  onLevelComplete(n) {
    this.mode = 'transition_wait';
    if (document.pointerLockElement) document.exitPointerLock();
    const sid = this.sim._sessionId;
    setTimeout(() => {
      if (this.sim.ended || sid !== this.sim._sessionId || this.mode !== 'transition_wait') return;
      this.openTransition(n + 1);
    }, 3200);
  }

  onGameOver(why) {
    this.mode = 'gameover';
    this.sim.paused = true;
    this.keys.clear();
    this.touchMove && (this.touchMove.f = 0, this.touchMove.r = 0, this.touchMove.sprint = false);
    const titles = {
      sante: ['Tu tombes sous les coups', 'Ta Santé est arrivée à 0. Reste serré contre ta foule (elle réduit les dégâts de matraque de 45 %), utilise Bandage (R) dès que ta barre descend, et appuie sur Agir pour relever tes camarades ou écarter les CRS.'],
      isole: ['Attrapé loin de ta manif', 'Ta jauge d’interpellation est montée à 100 % : les CRS t’ont serré hors de ta foule. Elle passe à l’orange quand tu t’éloignes du cortège, au rouge quand ils t’encercle. Reviens vers tes camarades pour la faire redescendre, et utilise Cri ou Esquive pour rompre le cercle.'],
      cortege: ['Le cortège se disperse', 'Ton Cortège est tombé à 0. Rallie les cercles VERTS pour faire grossir ton groupe et secours les camarades blessés avec Agir avant qu’ils ne soient dispersés par les charges.'],
    };
    const t = titles[why] || titles.cortege;
    const h = document.getElementById('gameover-title'), r = document.getElementById('gameover-reason');
    if (h) h.textContent = t[0];
    if (r) r.textContent = t[1];
    this.ui.show('gameover');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resumeCheckpoint() {
    this.audio.stopAllVoices();
    this.ui.show('play');
    this.mode = 'play';
    this.sim.resumeCheckpoint();
    this.sim.paused = false;
    this.audio.playLevelMusic(this.currentLevel);
    this._tryLockPointer();
  }

  onChoiceOpen(ch) {
    this.ui.openChoice(ch);
  }

  applyChoice(opt) {
    if (!this.sim.pendingChoice) return false;
    const r = this.sim.choose(opt);
    this.ui.closeChoice();
    if (this.mode === 'play') this._tryLockPointer();
    return r;
  }

  onEnding(ending) {
    this.mode = 'ending';
    this.sim.ended = true;
    this.ui.closeChoice();
    this.ui.showEnding(ending);
    this.audio.playEnding(ending);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  quitToTitle() {
    this.sessionActive = false;
    this.mode = 'title';
    this.sim.paused = true;
    this.sim.ended = false;
    this.audio.stopAllVoices();
    this.audio.stopMusic();
    this.ui.closeChoice(); this.ui.closeInventory();
    this.ui.show('title');
    this._placeForTitleBackdrop();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _updatePlayerMovement(dt) {
    const s = this.sim;
    if (this.mode !== 'play' || s.paused || s.pendingChoice || s.ended || this.ui.isInventoryOpen() || (this.mapView && this.mapView.openState)) return;
    let f = (this.keys.has('KeyW') || this.keys.has('KeyZ') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    let r = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyQ') || this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    if (this.touchMove && (this.touchMove.f || this.touchMove.r)) { f += this.touchMove.f; r += this.touchMove.r; }
    // Repère caméra : forward = (sin(camYaw), cos(camYaw)), right = (cos(camYaw), -sin(camYaw)) ou (-cos? vérifions)
    // Pour camYaw=0 : caméra regarde vers +Z (sin0=0, cos0=1). Droite de l'écran = +X quand on regarde vers +Z et Y haut ?
    // En Three.js main gauche +X : si forward=(0,0,1), up=(0,1,0), alors right = cross(forward, up) = (-1,0,0) !
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw); // right = cross(forward, up)
    const mx = fx * f + rx * r, mz = fz * f + rz * r;
    const mag = Math.hypot(mx, mz);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || (this.touchMove && this.touchMove.sprint);
    s.applyMove(mx, mz, sprint, dt * s.timeScale);
    if (mag > 0.01 && !this.pointerLocked && !this.dragging) {
      // Orientation douce de la caméra derrière Sacha si on ne pilote pas la souris
    }
  }

  _camTargetPosition() {
    const ps = this.sim.player;
    const gy = this.nav.groundY(ps.x, ps.z);
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw);
    const ty = gy + 1.40;
    const shoulder = 0.48;
    const cosP = Math.cos(this.camPitch), sinP = Math.sin(this.camPitch);
    const cx = ps.x - fx * this.camDist * cosP + rx * shoulder;
    const cz = ps.z - fz * this.camDist * cosP + rz * shoulder;
    const cy = ty + 0.30 + sinP * this.camDist * 0.9;
    return { cx, cy, cz, ty, rx, rz, fx, fz };
  }

  _snapCameraBehindPlayer() {
    if (!this.sim) return;
    const t = this._camTargetPosition();
    this.camera.position.set(t.cx, Math.max(this.nav.groundY(t.cx, t.cz) + 0.5, t.cy), t.cz);
    const ps = this.sim.player;
    this.camera.lookAt(ps.x + t.fx * 18, t.ty + 0.2 - this.camPitch * 18, ps.z + t.fz * 18);
    this._lastCamPX = ps.x; this._lastCamPZ = ps.z;
  }

  _updateCamera(dt) {
    if (window.__MANUAL_CAM) {
      const mc = window.__MANUAL_CAM;
      this.camera.position.set(mc.pos[0], mc.pos[1], mc.pos[2]);
      this.camera.lookAt(mc.look[0], mc.look[1], mc.look[2]);
      return;
    }
    if (this.mode === 'title' || this.mode === 'loader' || (this.mode === 'options' && this.ui.prevScreen === 'title')) {
      const t = performance.now() * 0.00012;
      const cx = -295, cz = -520, gy = this.nav.groundY(cx, cz);
      this.camera.position.set(cx + Math.cos(t) * 68, gy + 34, cz + Math.sin(t) * 68);
      this.camera.lookAt(cx, gy + 5, cz);
      if (this.camera.fov !== BASE_FOV) { this.camera.fov = BASE_FOV; this.camera.updateProjectionMatrix(); }
      return;
    }
    const ps = this.sim.player;
    if (this._lastCamPX === undefined || Math.hypot(ps.x - this._lastCamPX, ps.z - this._lastCamPZ) > 12 || this.mode === 'play' && this._snapNext) {
      this._snapNext = false;
      this._snapCameraBehindPlayer();
    }
    this._lastCamPX = ps.x; this._lastCamPZ = ps.z;
    const t = this._camTargetPosition();
    const safe = this.nav.cameraSafe(ps.x, t.ty, ps.z, t.cx, t.cy, t.cz);
    const k = Math.min(1, dt * 18);
    this.camera.position.x += (safe.x - this.camera.position.x) * k;
    this.camera.position.y += (safe.y - this.camera.position.y) * k;
    this.camera.position.z += (safe.z - this.camera.position.z) * k;
    const minY = this.nav.groundY(this.camera.position.x, this.camera.position.z) + 0.45;
    if (this.camera.position.y < minY) this.camera.position.y = minY;

    let shX = 0, shY = 0, shR = 0;
    const simT = this.sim ? this.sim.time : 0;
    const hurtT = this.sim && this.sim.player ? (this.sim.player.hurtAt !== undefined ? this.sim.player.hurtAt : -99) : -99;
    const shakeAge = simT - hurtT;
    if (shakeAge >= 0 && shakeAge < 0.3 && !(this.sim && this.sim.paused) && !window.__DISABLE_SHAKE) {
      const amp = Math.exp(-shakeAge * 11);
      shX = Math.sin(shakeAge * 95) * 0.11 * amp;
      shY = Math.cos(shakeAge * 121) * 0.09 * amp;
      shR = Math.sin(shakeAge * 83) * 0.014 * amp;
    }
    this.camera.position.x += shX * 0.35; this.camera.position.y += shY * 0.35;
    this.camera.lookAt(ps.x + t.fx * 18 + shX, t.ty + 0.2 - this.camPitch * 18 + shY, ps.z + t.fz * 18 + shX * 0.6);
    if (shR) this.camera.rotation.z += shR;
    const targetFov = this.sim.state.maskOn ? BASE_FOV * 0.7 : BASE_FOV;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) { this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12); this.camera.updateProjectionMatrix(); }
  }

  _loop() {
    if (window.__HALT_LOOP) return;
    requestAnimationFrame(() => this._loop());
    const now = performance.now();
    const dtReal = Math.min(0.05, Math.max(0.001, (now - this.clock) / 1000));
    this.clock = now;
    this._step(dtReal);
    this.renderFrame();
  }

  _step(dtReal) {
    if (this.audio) this.audio.update(dtReal);
    if (this.audio && this.sim && this.audio.updateDanger) this.audio.updateDanger(dtReal, this.sim, this.mode === 'play' && !this.sim.paused && !this.sim.ended && !this.sim.pendingChoice);
    if (this.sim) {
      if (this.mode === 'play') this.sim.update(dtReal);
      // Garde-fou absolu : aucune decision morale active ne doit rester invisible (gel silencieux)
      if (this.mode === 'play' && !this.sim.paused && this.sim.pendingChoice && !this.ui.isChoiceOpen()) { this.ui.openChoice(this.sim.pendingChoice); }
      this._updatePlayerMovement(dtReal);
      this._updateCamera(dtReal);
      const dtAnim = Math.min(0.06, dtReal * Math.min(this.sim.timeScale || 1, 2.5));
      if (this.liveDialogues && this.mode === 'play') this.liveDialogues.update(dtAnim, this.sim.time);
      this.chars.sync(this.sim, dtAnim, this.camera.position, this.audio, this.sim.time);
      this.world.sync(this.sim, dtReal, this.camera);
      if (this.mode === 'play' || this.mode === 'pause') this.ui.updateHUD(this.sim, this.camera, this.camYaw);
    }
  }

  renderFrame() {
    this.renderer.render(this.scene, this.camera);
    if (this.ui) this.ui.drawOverheadBars(this.sim, this.camera);
    if (this.mapView) this.mapView.tick(this.sim, this.mode, performance.now() / 1000);
  }

  _exposeAPI() {
    const self = this;
    return {
      get ready() { return !!self.ready; },
      get mode() { return self.mode; },
      get currentLevel() { return self.currentLevel; },
      sim: self.sim, audio: self.audio, ui: self.ui, chars: self.chars, world: self.world, camera: self.camera, nav: self.nav, _app: self,
      startNewGame: () => self.startNewGame(),
      startLevelDirect(n) {
        self.sessionActive = true; self.currentLevel = n;
        self.audio.stopAllVoices();
        self.sim.startLevel(n);
        self.mode = 'play'; self.sim.paused = false;
        self.ui.show('play');
        self.sim.beginPlay();
        self.camYaw = Math.atan2(self.sim.objectivePoint.x - self.sim.player.x, self.sim.objectivePoint.z - self.sim.player.z);
        self._snapCameraBehindPlayer();
      },
      continueTransition: () => self.continueFromTransition(),
      setTimeScale(s) { self.sim.timeScale = s; },
      setE2E(flag = true) { self._e2e = flag; },
      teleportToObjective() {
        const op = self.sim.objectivePoint;
        const p = self.sim._safePoint(op.x + 3, op.z + 3);
        self.sim.player.x = p.x; self.sim.player.z = p.z;
      },
      teleportNearGrille() {
        self.sim.player.x = -407.5; self.sim.player.z = 246; self.sim.state.grilleReached = true;
      },
      completePhase() { self.sim.completeCurrentPhase(); },
      choose(opt) { self.applyChoice(opt); },
      pressKey(code) { window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); },
      releaseKey(code) { window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); },
      spawnGasAtPlayer() { self.sim.spawnGasZone(self.sim.player.x, self.sim.player.z); },
      throwProjectile(type) {
        const aim = self.computeAimPoint(PROJ_TYPES[type].range);
        self.sim.faceYaw(Math.atan2(aim.x - self.sim.player.x, aim.z - self.sim.player.z));
        return self.sim.throwProjectile(type, aim.x, aim.z);
      },
      rendererInfo: () => ({ calls: self.renderer.info.render.calls, triangles: self.renderer.info.render.triangles }),
      softwareGL: () => self.softwareGL,
      step(dt = 0.05, doRender = false) { self._step(dt); if (doRender) self.renderFrame(); },
      renderOnce() { self.renderFrame(); },
      modelsLoaded: () => Object.keys(self.chars.templates).length,
    };
  }
}

const __appInstance = new GameApp();
if (typeof window !== 'undefined' && /(?:\?|&)e2e=1/.test(location.search)) { window.THREE = THREE; window.__GAME_APP = __appInstance; }
