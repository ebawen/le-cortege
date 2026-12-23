import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadAvatar, loadClipSet, AvatarAnimator } from 'rocketbox-threejs';

export const TARGET_H = 5.05;

export const MODEL_SPECS = [
  'Business_Female_02.mid', 'Male_Adult_05.mid', 'Male_Adult_06.mid', 'Male_Adult_20.mid',
  'Male_Adult_02.low', 'Male_Adult_04.low', 'Female_Adult_01.low', 'Female_Adult_07.low',
  'Male_Adult_12.low', 'Male_Adult_13.low',
  'Police_Male_02.low', 'Police_Male_03.low', 'Police_Male_06.low', 'Police_Female_01.low',
];

const ALLY_KEYS = [
  'Male_Adult_02.low', 'Female_Adult_01.low', 'Male_Adult_04.low', 'Female_Adult_07.low',
  'Male_Adult_02.low', 'Male_Adult_13.low', 'Female_Adult_07.low', 'Male_Adult_04.low',
];
const CRASH_KEYS = ['Male_Adult_12.low', 'Male_Adult_13.low'];
const CRS_KEYS = ['Police_Male_02.low', 'Police_Male_03.low', 'Police_Male_06.low', 'Police_Female_01.low'];

export function findWalkPoint(nav, x, z, rMax = 90) {
  if (nav.isWalkable(x, z, false)) return { x, z };
  for (let r = 4; r <= rMax; r += 4) {
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2, nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
      if (nav.isWalkable(nx, nz, false)) return { x: nx, z: nz };
    }
  }
  return { x, z };
}

function signBoardTexture(lines, bg, fg, w = 256, h = 140) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg; ctx.lineWidth = 5; ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px Arial, sans-serif';
  lines.forEach((t, i) => ctx.fillText(t, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 38));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CharacterSystem {
  constructor(scene, nav) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.nav = nav;
    this.templates = {};
    this.animCache = {};
    this.dressedCache = {};
    this.allSlots = [];    // manifestants proches skinnés (Rocketbox)
    this.crsSlots = [];    // CRS skinnés avec casque + bouclier + matraque
    this.woundedSlots = []; // manifestants blessés au sol (6 max)
    this.player = null;
    this._animNames = ['idle', 'walk', 'talk', 'listen', 'wave'];
    this._initSharedProps();
  }

  _initSharedProps() {
    this.matHelmet = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.28, metalness: 0.35 });
    this.matVisor = new THREE.MeshPhysicalMaterial({ color: 0x9cc8ff, transparent: true, opacity: 0.32, roughness: 0.06 });
    this.matShield = new THREE.MeshPhysicalMaterial({ color: 0xcfe2ff, transparent: true, opacity: 0.32, roughness: 0.12, metalness: 0.05, side: THREE.DoubleSide });
    this.matShieldFrame = new THREE.MeshStandardMaterial({ color: 0x242a33, roughness: 0.5 });
    this.matBaton = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.6 });
    this.matMask = new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.55 });
    this.matFilter = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.4, metalness: 0.4 });
    this.matArmbandRed = new THREE.MeshBasicMaterial({ color: 0xd42b22 });
    this.matArmbandYellow = new THREE.MeshBasicMaterial({ color: 0xe6ff1a });
    this.texShieldLabel = signBoardTexture(['CRS'], 'rgba(235,240,248,0.85)', '#17202c', 160, 56);
    this.matShieldLabel = new THREE.MeshBasicMaterial({ map: this.texShieldLabel, transparent: true });

    this.geoHelmet = new THREE.SphereGeometry(0.54, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
    this.geoVisor = new THREE.BoxGeometry(0.72, 0.28, 0.08);
    this.geoShield = new THREE.BoxGeometry(2.05, 3.1, 0.09);
    this.geoShieldTop = new THREE.BoxGeometry(1.85, 0.5, 0.12);
    this.geoBaton = new THREE.CylinderGeometry(0.06, 0.07, 2.4, 6);
    this.geoMask = new THREE.CylinderGeometry(0.24, 0.28, 0.3, 10);
    this.geoMask.rotateX(Math.PI / 2);
    this.geoFilter = new THREE.CylinderGeometry(0.13, 0.13, 0.26, 8);
    this.geoFilter.rotateZ(Math.PI / 2);
    this.geoArmband = new THREE.CylinderGeometry(0.32, 0.32, 0.28, 10);
    this.geoBackpack = new THREE.BoxGeometry(1.15, 1.45, 0.52);
  }

  _makeMaskGroup() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(this.geoMask, this.matMask); g.add(m);
    const f1 = new THREE.Mesh(this.geoFilter, this.matFilter); f1.position.set(0.25, -0.02, 0.04); g.add(f1);
    return g;
  }

  _makeCRSProps(holder, captain) {
    const props = new THREE.Group();
    const helmet = new THREE.Mesh(this.geoHelmet, this.matHelmet);
    helmet.position.set(0, 4.48, 0.02);
    if (captain) helmet.material = new THREE.MeshStandardMaterial({ color: 0xd8dce3, roughness: 0.3 });
    props.add(helmet);
    const visor = new THREE.Mesh(this.geoVisor, this.matVisor);
    visor.position.set(0, 4.42, 0.47); props.add(visor);
    const shGroup = new THREE.Group();
    const sh = new THREE.Mesh(this.geoShield, this.matShield); shGroup.add(sh);
    const top = new THREE.Mesh(this.geoShieldTop, this.matShield); top.position.set(0, 0.95, 0.02); shGroup.add(top);
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.36), this.matShieldLabel);
    lbl.position.set(0, 0.85, 0.08); shGroup.add(lbl);
    shGroup.position.set(0.28, 2.05, 1.38);
    props.add(shGroup);
    const baton = new THREE.Mesh(this.geoBaton, this.matBaton);
    baton.position.set(-1.05, 2.35, 0.85); baton.rotation.x = 0.65; props.add(baton);
    holder.add(props);
    return { props, shield: shGroup, baton };
  }

  _makeCivilDress(holder, kind) {
    const g = new THREE.Group();
    if (kind === 'sacha') {
      const bp = new THREE.Mesh(this.geoBackpack, new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.85 }));
      bp.position.set(0, 2.95, -0.82); g.add(bp);
      const band = new THREE.Mesh(this.geoArmband, this.matArmbandYellow);
      band.position.set(0.92, 3.35, 0); band.rotation.z = 0.12; g.add(band);
    } else if (kind === 'camille') {
      // foulard rouge syndical
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.13, 6, 14), new THREE.MeshStandardMaterial({ color: 0xc82020, roughness: 0.8 }));
      scarf.rotation.x = Math.PI / 2; scarf.position.set(0, 3.95, 0); g.add(scarf);
    } else if (kind === 'rene') {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.22, 12), new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.85 }));
      cap.position.set(0, 4.75, 0); g.add(cap);
    }
    const mask = this._makeMaskGroup();
    mask.position.set(0, 4.22, 0.46);
    mask.visible = false;
    g.add(mask);
    holder.add(g);
    return { group: g, mask };
  }

  async load(onProgress) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    let done = 0;
    const total = MODEL_SPECS.length + 2;
    const tick = () => { done++; onProgress && onProgress(done, total); };
    const [m, f] = await Promise.all([
      loadClipSet('avatars/anim/rocketbox-anims-male.glb', { loader }),
      loadClipSet('avatars/anim/rocketbox-anims-female.glb', { loader }),
    ]);
    this.clipMale = m; this.clipFemale = f;
    tick(); tick();

    await Promise.all(MODEL_SPECS.map(async spec => {
      const dot = spec.lastIndexOf('.');
      const id = spec.slice(0, dot), lod = spec.slice(dot + 1);
      try {
        const av = await loadAvatar(`avatars/models/${id}.${lod}.glb`, { loader });
        av.scene.traverse(o => { if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = true; } });
        av.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(av.scene);
        this.templates[spec] = { av, rawH: (box.max.y - box.min.y) || 1.75, minY: box.min.y };
      } catch (e) {
        console.warn('Avatar load failed', spec, e);
      }
      tick();
    }));

    // Héros joueur : Sacha
    this.player = this.spawnActor('Male_Adult_06.mid', TARGET_H, 'sacha');
    this.player.dress.mask.visible = false;
    this.player.holder.name = 'Sacha';
    this.root.add(this.player.holder);

    // Pool de manifestants proches (34 skinnés)
    const roles = ['camille', 'rene', 'piou', 'piou', 'piou'];
    for (let i = 0; i < 34; i++) {
      let spec = ALLY_KEYS[i % ALLY_KEYS.length], role = 'civil';
      if (i === 0) { spec = 'Business_Female_02.mid'; role = 'camille'; }
      else if (i === 1) { spec = 'Male_Adult_20.mid'; role = 'rene'; }
      else if (i < 5) { spec = CRASH_KEYS[(i - 2) % CRASH_KEYS.length]; role = 'piou'; }
      const a = this.spawnActor(spec, role === 'rene' ? 4.95 : TARGET_H, role === 'camille' ? 'camille' : role === 'rene' ? 'rene' : '');
      if (role === 'piou') {
        a.dress.mask.visible = true;
      }
      a.role = role;
      a.holder.visible = false;
      this.root.add(a.holder);
      this.allSlots.push(a);
    }

    // Pool CRS (28 skinnés équipés)
    for (let i = 0; i < 28; i++) {
      const isCap = i === 0;
      const spec = CRS_KEYS[i % CRS_KEYS.length];
      const a = this.spawnActor(spec, TARGET_H + (isCap ? 0.06 : 0), '');
      a.crsProps = this._makeCRSProps(a.holder, isCap);
      a.role = isCap ? 'captain' : 'crs';
      a.holder.visible = false;
      this.root.add(a.holder);
      this.crsSlots.push(a);
    }

    // Blessés au sol (6 slots)
    for (let i = 0; i < 6; i++) {
      const spec = i % 2 === 0 ? 'Female_Adult_01.low' : 'Male_Adult_04.low';
      const a = this.spawnActor(spec, TARGET_H, '');
      a.bodyPivot = new THREE.Group();
      a.bodyPivot.add(a.av.scene);
      a.holder.remove(a.av.scene);
      a.holder.add(a.bodyPivot);
      a.dress.group.visible = false;
      a.holder.visible = false;
      this.root.add(a.holder);
      this.woundedSlots.push(a);
    }

    this._buildDistantCrowd();
    return this;
  }

  spawnActor(spec, targetH, dressKind) {
    const t = this.templates[spec];
    if (!t) {
      // Fallback sûr sur un modèle présent
      const fallbackKey = Object.keys(this.templates)[0];
      return this.spawnActor(fallbackKey, targetH, dressKind);
    }
    const baseKey = spec + '|' + (dressKind || '');
    let baseAv = this.dressedCache[baseKey];
    if (!baseAv) { baseAv = t.av.clone(); this.dressedCache[baseKey] = baseAv; }
    const av = baseAv.clone();
    av.scene.position.set(0, 0, 0); av.scene.rotation.set(0, 0, 0);
    const s = targetH / t.rawH;
    av.scene.scale.setScalar(s);
    av.scene.position.y = -t.minY * s;
    av.scene.updateMatrixWorld(true);

    const gender = spec.startsWith('Female') || spec.startsWith('Business_Female') || spec.startsWith('Police_Female') ? 'f' : 'm';
    if (!this.animCache[spec]) {
      const cs = gender === 'f' ? this.clipFemale : this.clipMale;
      const map = {};
      for (const n of this._animNames) {
        const c = cs && (cs.clipFor(n, t.av) || cs.get(n));
        if (c) map[n] = c;
      }
      this.animCache[spec] = map;
    }
    const animator = new AvatarAnimator(av, { fade: 0.24, inPlace: true, warnUnmatched: false });
    const holder = new THREE.Group();
    holder.add(av.scene);
    av.scene.traverse(o => {
      if (o.isSkinnedMesh) {
        o.castShadow = true; o.receiveShadow = true;
        if (o.geometry) {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          o.geometry.boundingSphere && (o.geometry.boundingSphere.radius = Math.max(o.geometry.boundingSphere.radius, 1.6));
        }
        o.frustumCulled = true;
      }
    });
    const dress = this._makeCivilDress(holder, dressKind || '');
    const meshes = []; av.scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const actor = { av, holder, animator, animMap: this.animCache[spec], animName: '', dress, gender, h: targetH, _meshes: meshes };
    actor._phase = Math.random();
    return actor;
  }

  setAnim(actor, name, ts = 1) {
    if (!actor.animMap[name]) name = 'walk' === name ? 'idle' : 'idle';
    if (!actor.animMap[name]) return;
    try {
      const prev = actor.animName;
      actor.animName = name;
      if (prev !== name) {
        actor.animator.play(actor.animMap[name], { fade: 0.22, timeScale: ts });
      }
      const acts = actor.animator.playing ? actor.animator.playing() : [];
      for (const act of acts) {
        const clip = act.getClip();
        if (!actor._phased.has || !actor._phased.has(clip.uuid)) {
          actor._phased = actor._phased || new Set();
          actor._phased.add(clip.uuid);
          act.time = (actor._phase * clip.duration) % (clip.duration || 1);
        }
        if (act.isRunning()) act.timeScale = ts;
      }
    } catch (e) {}
  }

  _buildDistantCrowd() {
    // Silhouettes lointaines instanciées : donne l'ampleur d'un cortège de ~200 personnes avec 4 draw calls.
    this.distCount = 200;
    const bodyGeo = new THREE.CylinderGeometry(0.42, 0.52, 2.8, 7);
    bodyGeo.translate(0, 1.55, 0);
    const headGeo = new THREE.SphereGeometry(0.33, 7, 6);
    headGeo.translate(0, 3.25, 0);
    this.distBodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), this.distCount);
    this.distHeads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0xc8a58b, roughness: 0.8 }), this.distCount);
    const palette = [0x3b4658, 0x7d2d26, 0x2e4a39, 0x8a7c61, 0x222831, 0x9e3b2d, 0x43566e, 0xc2b8a3];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.distCount; i++) {
      this.distBodies.setColorAt(i, new THREE.Color(palette[i % palette.length]));
      dummy.position.set(0, -50, 0); dummy.updateMatrix();
      this.distBodies.setMatrixAt(i, dummy.matrix);
      this.distHeads.setMatrixAt(i, dummy.matrix);
    }
    this.distBodies.frustumCulled = false; this.distHeads.frustumCulled = false;
    this.root.add(this.distBodies); this.root.add(this.distHeads);

    // Banderoles et drapeaux rouges du cortège
    this.flagCount = 14;
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 6.8, 5); poleGeo.translate(0, 3.4, 0);
    this.flagPoles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x9b8464 }), this.flagCount);
    const flagGeo = new THREE.PlaneGeometry(3.2, 1.9); flagGeo.translate(1.6, 6.0, 0);
    this.flagCloths = new THREE.InstancedMesh(flagGeo, new THREE.MeshStandardMaterial({ color: 0xc9231b, side: THREE.DoubleSide, roughness: 0.75 }), this.flagCount);
    this.flagPoles.frustumCulled = false; this.flagCloths.frustumCulled = false;
    this.root.add(this.flagPoles); this.root.add(this.flagCloths);
    this._dummy = new THREE.Object3D();
  }

  // Synchronise le rendu avec l'état de la simulation.
  sync(sim, dt, camPos, audio, time) {
    const ps = sim.player;
    // Sacha
    const pa = this.player;
    pa.holder.visible = !sim.ended;
    pa.holder.position.set(ps.x, sim.groundY(ps.x, ps.z), ps.z);
    pa.holder.rotation.y = ps.yaw;
    pa.dress.mask.visible = !!sim.state.maskOn;
    if (ps.speed > 0.5) this.setAnim(pa, 'walk', ps.dodging ? 2.9 : Math.min(2.8, ps.speed / 10));
    else if (sim._playerTalkUntil && sim._playerTalkUntil > time) this.setAnim(pa, 'talk', 1);
    else this.setAnim(pa, 'idle', 1);
    if (pa.animator.update) pa.animator.update(dt);

    // Manifestants alliés proches (slots 0..33 mappés sur sim.allies)
    const speakingChar = audio && audio.current ? audio.current.entry.character : '';
    const charToSlotRole = { camille: 'camille', rene: 'rene', piou: 'piou' };
    for (let i = 0; i < this.allSlots.length; i++) {
      const slot = this.allSlots[i];
      const a = sim.allies[i];
      if (!a || a.removed) { slot.holder.visible = false; continue; }
      slot.holder.visible = true;
      slot.holder.position.set(a.x, sim.groundY(a.x, a.z), a.z);
      slot.holder.rotation.y = a.yaw;
      const baseAnim = a.anim === 'wave' || a.anim === 'throw' ? 'wave' : a.speed > 1.2 ? 'walk' : (a.anim === 'talk' ? 'talk' : 'idle');
      this.setAnim(slot, baseAnim, a.speed > 1.2 ? Math.min(2.6, a.speed / 9.5) : 1);
      slot.animator.update(dt);
      if (slot.dress.mask) slot.dress.mask.visible = (slot.role === 'piou' || sim.state.maskOn);
      // Ombres uniquement pour les plus proches (optimisation GPU)
      const near = Math.hypot(a.x - camPos.x, a.z - camPos.z) < 55;
      for (const m of slot._meshes) m.castShadow = near;
    }

    // CRS
    for (let i = 0; i < this.crsSlots.length; i++) {
      const slot = this.crsSlots[i];
      const c = sim.crs[i];
      if (!c || !c.active) { slot.holder.visible = false; continue; }
      slot.holder.visible = true;
      const gy = sim.groundY(c.x, c.z);
      slot.holder.position.set(c.x, gy, c.z);
      slot.holder.rotation.y = c.yaw;
      if (c.state === 'down') {
        // CRS neutralisé au sol (assis ou allongé, fatigué)
        slot.holder.position.y = gy - 1.25;
        slot.holder.rotation.x = -0.95;
      } else {
        slot.holder.rotation.x = 0;
      }
      const anim = c.state === 'down' ? 'idle' : c.speed > 1.0 ? 'walk' : (c.state === 'defensive' ? 'idle' : 'walk');
      this.setAnim(slot, anim, c.speed > 1.0 ? Math.min(2.7, c.speed / 9.5) : 1);
      slot.animator.update(dt);
      slot.crsProps.shield.visible = c.state === 'defensive' || c.state === 'charge';
      slot.crsProps.shield.rotation.x = c.state === 'charge' ? 0.15 : 0;
      const speakingCRS = speakingChar === 'crs';
      if (speakingCRS && c.state !== 'down') slot.setMouth && slot.setMouth(0.3 + 0.3 * Math.sin(time * 22));
      const near = Math.hypot(c.x - camPos.x, c.z - camPos.z) < 60;
      for (const m of slot._meshes) m.castShadow = near;
    }

    // Blessés au sol
    for (let i = 0; i < this.woundedSlots.length; i++) {
      const slot = this.woundedSlots[i];
      const w = sim.wounded[i];
      if (!w || w.rescued) { slot.holder.visible = false; continue; }
      slot.holder.visible = true;
      slot.holder.position.set(w.x, sim.groundY(w.x, w.z) + 0.55, w.z);
      slot.holder.rotation.y = w.yaw || 0.4;
      slot.bodyPivot.rotation.x = -Math.PI / 2 + 0.18; // allongé sur le dos
      this.setAnim(slot, 'idle', 0.5);
      slot.animator.update(dt);
    }

    // Foule lointaine instanciée : essaim dense en mouvement autour du centroïde du cortège (ou zone)
    this._syncDistant(sim, time);
  }

  _syncDistant(sim, time) {
    const d = this._dummy;
    const cx = sim.crowdCenter.x, cz = sim.crowdCenter.z;
    const spread = sim.state.cortege < 30 ? 85 : 42;
    const move = sim.cortegeUnified ? time * 0.4 : time * 0.12;
    for (let i = 0; i < this.distCount; i++) {
      const golden = i * 2.399963;
      const rad = Math.sqrt((i + 0.5) / this.distCount) * spread;
      const drift = (i % 7 === 0) ? (time * 3.2 + i * 11) % 60 : (time * 0.6) % 20;
      let x = cx + Math.cos(golden + time * 0.04) * rad;
      let z = cz + Math.sin(golden + time * 0.04) * rad - drift * 0.4;
      const wp = this.nav.isWalkable(x, z, false) ? { x, z } : { x: cx, z: cz };
      const bob = Math.abs(Math.sin(time * 5 + i)) * 0.18;
      d.position.set(wp.x, this.simGroundY(wp.x, wp.z) + bob, wp.z);
      d.rotation.set(0, Math.atan2(sim.objectivePoint.x - wp.x, sim.objectivePoint.z - wp.z), 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.distBodies.setMatrixAt(i, d.matrix);
      this.distHeads.setMatrixAt(i, d.matrix);
    }
    this.distBodies.instanceMatrix.needsUpdate = true;
    this.distHeads.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.flagCount; i++) {
      const ang = (i / this.flagCount) * Math.PI * 2 + 0.4;
      const rad = 12 + (i % 3) * 14;
      const fx = cx + Math.cos(ang + time * 0.03) * rad;
      const fz = cz + Math.sin(ang + time * 0.03) * rad;
      d.position.set(fx, this.simGroundY(fx, fz), fz);
      d.rotation.set(0, time * 0.1 + i, Math.sin(time * 2.2 + i) * 0.06);
      d.updateMatrix();
      this.flagPoles.setMatrixAt(i, d.matrix);
      this.flagCloths.setMatrixAt(i, d.matrix);
    }
    this.flagPoles.instanceMatrix.needsUpdate = true;
    this.flagCloths.instanceMatrix.needsUpdate = true;
  }

  simGroundY(x, z) { return this.nav.groundY(x, z); }
}
