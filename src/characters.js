import * as THREE from 'three';
import { WardrobeSystem, CIVIL_OUTFITS } from './wardrobe.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadAvatar, loadClipSet, AvatarAnimator } from 'rocketbox-threejs';

export const TARGET_H = 1.78;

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
const CRS_KEYS = ['Police_Male_03.low', 'Police_Male_02.low', 'Police_Male_03.low', 'Police_Male_02.low'];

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
    this.wardrobe = new WardrobeSystem(scene);
  }

  _initSharedProps() {
    this.matHelmet = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.28, metalness: 0.35 });
    this.matVisor = new THREE.MeshStandardMaterial({ color: 0xb8d8f8, transparent: true, opacity: 0.24, roughness: 0.08, metalness: 0.15, depthWrite: false, side: THREE.DoubleSide });
    this.matShield = new THREE.MeshStandardMaterial({ color: 0xd6e6ff, transparent: true, opacity: 0.24, roughness: 0.12, metalness: 0.08, depthWrite: false, side: THREE.DoubleSide });
    this.matShieldFrame = new THREE.MeshStandardMaterial({ color: 0x242a33, roughness: 0.5 });
    this.matBaton = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.42, metalness: 0.25 });
    this.matMask = new THREE.MeshStandardMaterial({ color: 0x2b2f34, roughness: 0.55 });
    this.matFilter = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.4, metalness: 0.4 });
    this.matArmbandRed = new THREE.MeshBasicMaterial({ color: 0xd42b22 });
    this.matArmbandYellow = new THREE.MeshBasicMaterial({ color: 0xe6ff1a });
    this.texShieldLabel = signBoardTexture(['CRS'], 'rgba(235,240,248,0.85)', '#17202c', 160, 56);
    this.matShieldLabel = new THREE.MeshBasicMaterial({ map: this.texShieldLabel, transparent: true });

    this.matVisor.side = THREE.DoubleSide;
    this.geoHelmet = new THREE.SphereGeometry(0.124, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.54);
    this.geoVisor = new THREE.CylinderGeometry(0.142, 0.148, 0.125, 16, 1, true, -Math.PI * 0.46, Math.PI * 0.92);
    this.geoShield = new THREE.BoxGeometry(0.62, 1.14, 0.03);
    this.geoShieldFrame = new THREE.BoxGeometry(0.66, 1.19, 0.024);
    this.geoShieldTop = new THREE.BoxGeometry(0.62, 0.065, 0.038);
    this.geoBaton = new THREE.CylinderGeometry(0.016, 0.021, 0.58, 8);
    this.geoMask = new THREE.BoxGeometry(0.135, 0.12, 0.085);
    this.geoFilter = new THREE.CylinderGeometry(0.03, 0.03, 0.07, 10);
    this.geoFilter.rotateZ(Math.PI / 2);
    this.geoArmband = new THREE.CylinderGeometry(0.068, 0.068, 0.085, 12);
    this.geoBackpack = new THREE.BoxGeometry(0.31, 0.42, 0.17);
    this.blobGeo = new THREE.CircleGeometry(0.30, 16);
    this.blobMat = new THREE.MeshBasicMaterial({ color: 0x0c0d0f, transparent: true, opacity: 0.24, depthWrite: false });
  }

  _makeMaskGroup() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(this.geoMask, this.matMask); g.add(m);
    const f1 = new THREE.Mesh(this.geoFilter, this.matFilter); f1.position.set(0.078, -0.01, 0.03); g.add(f1);
    return g;
  }

  _makeCRSProps(holder, captain) {
    const props = new THREE.Group();
    // Casque et visière dans un sous-groupe positionné sur l'os tête animé à chaque tick de sync
    const helmetGroup = new THREE.Group();
    const helmet = new THREE.Mesh(this.geoHelmet, captain ? new THREE.MeshStandardMaterial({ color: 0x24385c, roughness: 0.32 }) : this.matHelmet);
    helmet.position.set(0, 0.098, 0.004);
    helmetGroup.add(helmet);
    const visor = new THREE.Mesh(this.geoVisor, this.matVisor);
    visor.position.set(0, 0.015, 0.012);
    // visière non ajoutée : le visage texturé Rocketbox reste visible sous le casque
    props.add(helmetGroup);

    // Bouclier polycarbonate avec cadre noir tenu à 35 cm devant le corps (bas à ~5 cm du sol)
    const shGroup = new THREE.Group();
    const frame = new THREE.Mesh(this.geoShieldFrame, this.matShieldFrame); frame.position.z = -0.005; shGroup.add(frame);
    const sh = new THREE.Mesh(this.geoShield, this.matShield); sh.position.z = 0.012; shGroup.add(sh);
    const top = new THREE.Mesh(this.geoShieldTop, this.matShieldFrame); top.position.set(0, 0.54, 0.016); shGroup.add(top);
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.105), this.matShieldLabel);
    lbl.position.set(0, 0.30, 0.03); shGroup.add(lbl);
    shGroup.position.set(-0.25, 0.68, 0.26);
    props.add(shGroup);

    // Matraque 58 cm tenue à droite
    const baton = new THREE.Mesh(this.geoBaton, this.matBaton);
    baton.position.set(0.29, 0.88, 0.18);
    baton.rotation.x = -0.22;
    props.add(baton);

    props.scale.setScalar(1);
    holder.add(props);
    return { props, shield: shGroup, helmetGroup, baton };
  }


  _makeCivilDress(holder, kind) {
    const g = new THREE.Group();
    if (kind === 'sacha') {
      const bp = new THREE.Mesh(this.geoBackpack, new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.85 }));
      bp.position.set(0, 1.19, -0.22); g.add(bp);
      const band = new THREE.Mesh(this.geoArmband, this.matArmbandYellow);
      band.position.set(0.20, 1.27, 0); band.rotation.z = 0.15; g.add(band);
    }
    const mask = this._makeMaskGroup();
    mask.position.set(0, 1.555, 0.105);
    mask.visible = false;
    g.add(mask);
    g.scale.setScalar(1);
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
      else if (i < 5) { spec = ALLY_KEYS[(i + 1) % ALLY_KEYS.length]; role = 'piou'; }
      const a = this.spawnActor(spec, role === 'rene' ? 1.77 : TARGET_H, role === 'camille' ? 'camille' : role === 'rene' ? 'rene' : '');
      a.dress.mask.visible = false;
      a.role = role;
      a.holder.visible = false;
      this.root.add(a.holder);
      this.allSlots.push(a);
    }

    // Pool CRS (28 skinnés équipés)
    for (let i = 0; i < 28; i++) {
      const isCap = i === 0;
      const spec = CRS_KEYS[0];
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
      if (!a.bodyPivot) {
        a.bodyPivot = new THREE.Group();
        a.bodyPivot.position.set(0, 0.92, 0);
        a.holder.add(a.bodyPivot);
        a.bodyPivot.add(a.av.scene);
      }
      a.dress.group.visible = false;
      a.holder.visible = false;
      this.root.add(a.holder);
      this.woundedSlots.push(a);
    }

    this._buildDistantCrowd();
    // Habillage 3D Blender : vrais vêtements en volume sur les os Rocketbox + équipement CRS complet
    try {
      await this.wardrobe.load(loader);
      this._apply3DWardrobe();
    } catch (e) {
      console.warn('[characters] garde-robe 3D non appliquée:', e);
    }
    return this;
  }

  _apply3DWardrobe() {
    const w = this.wardrobe;
    // Sacha : M65 kaki + sac à dos réaliste (on retire le sac à dos procédural, on garde le masque anti-gaz géré par maskOn)
    const pa = this.player;
    if (pa && pa.dress && pa.dress.group) {
      const mask = pa.dress.mask;
      pa.dress.group.clear();
      pa.dress.group.add(mask);
      w.dressActor(pa, [['Torso_M65', 0x4b5238], ['Back_Rucksack', 0x2b3038]]);
    }
    // Manifestants proches : tenues variées (dont 4 tenues gilet jaune fluo à bandes réfléchissantes)
    this.allSlots.forEach((a, i) => {
      if (i === 0) {
        // Camille : manteau camel, foulard crème, sac de coursier
        w.dressActor(a, [['Torso_Coat', 0x8f7352], ['Neck_Scarf', 0xd8d0c2], ['Back_Rucksack', 0x3d3a36]]);
        return;
      }
      if (i === 1) {
        // Le Grand René : caban marine épais, bonnet sombre
        w.dressActor(a, [['Torso_Caban', 0x222c3d], ['Head_Beanie', 0x1f232c], ['Neck_Scarf', 0x7d262b]]);
        return;
      }
      const outfit = CIVIL_OUTFITS[(i + 3) % CIVIL_OUTFITS.length];
      const specs = [];
      if (outfit.torso) specs.push(outfit.torso);
      if (outfit.head) specs.push(outfit.head);
      if (outfit.neck) specs.push(outfit.neck);
      if (outfit.ruck) specs.push(['Back_Rucksack', 0x3f4a34]);
      w.dressActor(a, specs);
    });
    // CRS : gilet pare-balles skinné + casque à visière, bouclier et matraque détaillés dans les groupes suivis par sync()
    this.crsSlots.forEach((slot, idx) => {
      w.dressActor(slot, [['CRS_ArmorVest']]);
      const cp = slot.crsProps;
      if (!cp) return;
      const capHex = idx === 0 ? 0x253c6b : null;
      const h = w.staticMeshCentered('CRS_Helmet', 0.27, 0.088, -0.008);
      if (h) {
        // vider le casque sphère procédural mais conserver helmetGroup pour le positionnement sur headBone
        cp.helmetGroup.clear();
        cp.helmetGroup.add(h);
      }
      const sh = w.staticMeshCentered('CRS_Shield', 1.16, 0, 0.015);
      if (sh) {
        // garder l'étiquette CRS au-dessus du polycarbonate réaliste
        cp.shield.clear();
        cp.shield.add(sh);
      }
      const bt = w.staticMeshCentered('CRS_Baton', 0.56, -0.07, 0, true);
      if (bt) {
        // aligner le bâton le long de l'axe local Y (même orientation que l'ancienne matraque cylindrique)
        cp.baton.clear();
        cp.baton.add(bt);
        cp.baton.rotation.set(-0.22, 0, 0);
      }
    });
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
    av.scene.rotation.y = 0;
    const pivotY = 0.92;
    av.scene.position.y = -t.minY * s - pivotY;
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
    const bodyPivot = new THREE.Group();
    bodyPivot.position.set(0, pivotY, 0);
    holder.add(bodyPivot); bodyPivot.add(av.scene);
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
    holder.userData.hScale = 1;
    let headBone = null, leftHand = null, rightHand = null;
    const bones = {};
    av.scene.traverse(o => {
      if (!o.isBone) return;
      const k = o.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!headBone && /head/i.test(o.name)) headBone = o;
      if (!leftHand && /(bip01_l_hand|left.*hand|_l_hand|l hand)/i.test(o.name)) leftHand = o;
      if (!rightHand && /(bip01_r_hand|right.*hand|_r_hand|r hand)/i.test(o.name)) rightHand = o;
      if (!bones.neck && k.endsWith('neck')) bones.neck = o;
      if (!bones.spine && k.endsWith('spine')) bones.spine = o;
      if (!bones.pelvis && k.endsWith('pelvis')) bones.pelvis = o;
      if (!bones.rUpArm && k.includes('rupperarm')) bones.rUpArm = o;
      if (!bones.rForeArm && k.includes('rforearm')) bones.rForeArm = o;
      if (!bones.lUpArm && k.includes('lupperarm')) bones.lUpArm = o;
      if (!bones.lForeArm && k.includes('lforearm')) bones.lForeArm = o;
      if (!bones.rThigh && k.includes('rthigh')) bones.rThigh = o;
      if (!bones.rCalf && k.includes('rcalf')) bones.rCalf = o;
      if (!bones.lThigh && k.includes('lthigh')) bones.lThigh = o;
      if (!bones.lCalf && k.includes('lcalf')) bones.lCalf = o;
    });
    bones.rHand = rightHand; bones.lHand = leftHand; bones.head = headBone;
    const blob = new THREE.Mesh(this.blobGeo, this.blobMat);
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.03;
    holder.add(blob);
    const dress = this._makeCivilDress(holder, dressKind || '');
    const meshes = []; av.scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    const actor = { av, holder, bodyPivot, bones, headBone, leftHand, rightHand, animator, animMap: this.animCache[spec], animName: '', dress, gender, h: targetH, _meshes: meshes, _fallT: 0, _lastDownState: false };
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
    const bodyGeo = new THREE.BoxGeometry(0.46, 1.44, 0.28); bodyGeo.translate(0, 0.72, 0);
    const headGeo = new THREE.SphereGeometry(0.115, 8, 6); headGeo.translate(0, 1.60, 0);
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
    this.flagCount = 5;
    const poleGeo = new THREE.CylinderGeometry(0.016, 0.016, 2.7, 5); poleGeo.translate(0, 1.35, 0);
    this.flagPoles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x9b8464 }), this.flagCount);
    const flagGeo = new THREE.PlaneGeometry(1.2, 0.74, 14, 8); flagGeo.translate(0.6, 2.22, 0);
    this._flagUniforms = { uFlagTime: { value: 0 } };
    const fc = document.createElement('canvas'); fc.width = 256; fc.height = 160;
    const fg = fc.getContext('2d');
    fg.fillStyle = '#a3241f'; fg.fillRect(0, 0, 256, 160);
    fg.fillStyle = 'rgba(255,255,255,0.04)'; for (let y = 0; y < 160; y += 4) fg.fillRect(0, y, 256, 1);
    fg.fillStyle = '#f2efe9'; fg.beginPath(); fg.arc(112, 80, 46, 0, Math.PI * 2); fg.fill();
    fg.fillStyle = '#181818';
    fg.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 === 0 ? 31 : 13, a = -Math.PI / 2 + i * Math.PI / 5; const px = 112 + Math.cos(a) * r, py = 80 + Math.sin(a) * r; if (i === 0) fg.moveTo(px, py); else fg.lineTo(px, py); }
    fg.closePath(); fg.fill();
    fg.fillStyle = '#d8b13b'; fg.fillRect(6, 0, 8, 160);
    const fTex = new THREE.CanvasTexture(fc); fTex.colorSpace = THREE.SRGBColorSpace;
    const flagMat = new THREE.MeshStandardMaterial({ map: fTex, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0 });
    flagMat.onBeforeCompile = (sh) => {
      sh.uniforms.uFlagTime = this._flagUniforms.uFlagTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uFlagTime;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nfloat fxN = clamp(position.x / 1.2, 0.0, 1.0); float wN = fxN * 8.5 - uFlagTime * 6.2 + instanceMatrix[3].x * 0.7; objectNormal = normalize(objectNormal + vec3(-cos(wN) * 0.9 * fxN, 0.0, 0.0));')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fxW = clamp(position.x / 1.2, 0.0, 1.0); float waveA = fxW * 8.5 - uFlagTime * 6.2 + instanceMatrix[3].x * 0.7; transformed.z += sin(waveA) * 0.24 * fxW + sin(fxW * 17.0 - uFlagTime * 9.0) * 0.035 * fxW; transformed.y -= fxW * fxW * 0.13; ');
    };
    this.flagCloths = new THREE.InstancedMesh(flagGeo, flagMat, this.flagCount);
    this.flagPoles.frustumCulled = false; this.flagCloths.frustumCulled = false;
    this.root.add(this.flagPoles); this.root.add(this.flagCloths);
    this._dummy = new THREE.Object3D();
  }

  // Oriente un os (pointé vers son os enfant) vers une direction MONDE précise — robuste quels que soient les axes locaux Bip01
  _aimBoneWorld(bone, child, dirWorld) {
    if (!bone || !child || !dirWorld) return false;
    bone.updateWorldMatrix(true, true);
    const p1 = this._aimA || (this._aimA = new THREE.Vector3());
    const p2 = this._aimB || (this._aimB = new THREE.Vector3());
    const cur = this._aimC || (this._aimC = new THREE.Vector3());
    const dir = this._aimD || (this._aimD = new THREE.Vector3());
    const qD = this._aimQ1 || (this._aimQ1 = new THREE.Quaternion());
    const qP = this._aimQ2 || (this._aimQ2 = new THREE.Quaternion());
    const qL = this._aimQ3 || (this._aimQ3 = new THREE.Quaternion());
    p1.setFromMatrixPosition(bone.matrixWorld);
    p2.setFromMatrixPosition(child.matrixWorld);
    cur.subVectors(p2, p1);
    if (cur.lengthSq() < 1e-8) return false;
    cur.normalize(); dir.copy(dirWorld).normalize();
    if (dir.lengthSq() < 1e-8) return false;
    qD.setFromUnitVectors(cur, dir);
    if (bone.parent) bone.parent.getWorldQuaternion(qP); else qP.identity();
    qL.copy(qP).invert().multiply(qD).multiply(qP);
    bone.quaternion.premultiply(qL);
    bone.updateMatrixWorld(true);
    return true;
  }

  // Réaction physique aux coups (encaissement du torse et de la tête dans le sens opposé au choc) et aux bousculades/collisions
  _applyReactionPose(slot, ent, now, mult = 1) {
    const b = slot.bones;
    if (!b || !slot.bodyPivot) return;
    const spine = b.spine || slot.av.scene.getObjectByName('Bip01 Spine'), spineChild = b.neck || slot.headBone;
    const hAge = now - (ent.hurtAt !== undefined ? ent.hurtAt : -99);
    const bAge = now - (ent.bumpAt !== undefined ? ent.bumpAt : -99);
    const up = new THREE.Vector3(0, 1, 0);
    if (hAge >= 0 && hAge < 0.44) {
      const pw = (ent.hurtPower || 1) * (hAge < 0.09 ? (0.55 + 0.45 * (hAge / 0.09)) : Math.max(0, 1 - (hAge - 0.09) / 0.35));
      const tilt = Math.min(1.05, 0.58 * pw * mult);
      const dx = ent.hurtDirX || 0, dz = ent.hurtDirZ || 1;
      const back = new THREE.Vector3(dx, 0, dz); if (back.lengthSq() < 0.001) back.set(0, 0, -1); back.normalize();
      const dSpine = up.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(back, Math.sin(tilt));
      if (spine && spineChild) this._aimBoneWorld(spine, spineChild, dSpine);
      const dHead = up.clone().multiplyScalar(Math.cos(tilt * 1.25)).addScaledVector(back, Math.sin(tilt * 1.25));
      if (b.neck && slot.headBone) this._aimBoneWorld(b.neck, slot.headBone, dHead);
      slot.bodyPivot.position.x += back.x * 0.085 * pw; slot.bodyPivot.position.z += back.z * 0.085 * pw;
    } else if (bAge >= 0 && bAge < 0.34) {
      const k = bAge < 0.08 ? (bAge / 0.08) : Math.max(0, 1 - (bAge - 0.08) / 0.26);
      const pw = k * (ent.bumpPower || 0.8) * mult;
      const tilt = 0.36 * pw;
      const back = new THREE.Vector3(ent.bumpDirX || 0, 0, ent.bumpDirZ || 0); if (back.lengthSq() < 0.001) back.set(0, 0, -1); back.normalize();
      const dSpine = up.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(back, Math.sin(tilt));
      if (spine && spineChild) this._aimBoneWorld(spine, spineChild, dSpine);
      if (b.neck && slot.headBone) {
        const dHead = up.clone().multiplyScalar(Math.cos(tilt * 1.2)).addScaledVector(back, Math.sin(tilt * 1.2));
        this._aimBoneWorld(b.neck, slot.headBone, dHead);
      }
      slot.bodyPivot.position.x += back.x * 0.05 * pw; slot.bodyPivot.position.z += back.z * 0.05 * pw;
    }
  }

  // Geste visible de Sacha quand il écarte un CRS (bras qui s'extensoit vivement en avant)
  _applyPlayerPushPose(slot, ps, now) {
    const age = now - (ps.pushAnimAt !== undefined ? ps.pushAnimAt : -99);
    if (age < 0 || age >= 0.32 || !slot.bones) return;
    const s = age < 0.07 ? age / 0.07 : Math.max(0, 1 - (age - 0.07) / 0.25);
    if (s <= 0.01) return;
    const yaw = slot.holder.rotation.y;
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const b = slot.bones;
    const dUp = fwd.clone().multiplyScalar(0.55 + 0.4 * s).addScaledVector(up, 0.05 + 0.12 * s).normalize();
    const dFore = fwd.clone().multiplyScalar(0.92).addScaledVector(up, -0.05 + 0.15 * s).normalize();
    this._aimBoneWorld(b.rUpArm, b.rForeArm || slot.rightHand, dUp);
    this._aimBoneWorld(b.rForeArm, slot.rightHand, dFore);
    if (b.lUpArm) {
      const lUp = fwd.clone().multiplyScalar(0.35 + 0.4 * s).addScaledVector(up, 0.1).normalize();
      this._aimBoneWorld(b.lUpArm, b.lForeArm || slot.leftHand, lUp);
    }
  }

  // Geste complet de matraque : (0 -> 0.52) levée au-dessus de l'épaule, (0.52 -> 0.64) abattage violent vers la cible, (0.64 -> 1) récupération
  // Retourne la direction MONDE le long de laquelle la matraque doit pointer
  _applyCRSSwingPose(slot, c, now) {
    const b = slot.bones;
    if (!b || !b.rUpArm || !b.rForeArm || !slot.rightHand) return null;
    const swingAt = c.swingAt;
    if (swingAt === undefined || swingAt < -50) return null;
    const el = now - swingAt, dur = c.swingDur || 0.72;
    if (el < 0 || el > dur) return null;
    const u = el / dur;
    const yaw = c.yaw;
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = new THREE.Vector3(0, 1, 0);

    const dRestUp = fwd.clone().multiplyScalar(0.52).addScaledVector(up, 0.18).addScaledVector(right, 0.22).normalize();
    const dTopUp = up.clone().multiplyScalar(0.90).addScaledVector(right, 0.25).addScaledVector(fwd, -0.32).normalize();
    const dHitUp = fwd.clone().multiplyScalar(0.92).addScaledVector(right, 0.1).addScaledVector(up, -0.32).normalize();

    const fRestFore = fwd.clone().multiplyScalar(0.75).addScaledVector(up, 0.42).normalize();
    const fTopFore = up.clone().multiplyScalar(0.72).addScaledVector(fwd, 0.48).addScaledVector(right, -0.12).normalize();
    const fHitFore = fwd.clone().multiplyScalar(0.96).addScaledVector(up, -0.28).normalize();

    const matTop = up.clone().multiplyScalar(0.90).addScaledVector(fwd, 0.4).normalize();
    const matHit = fwd.clone().multiplyScalar(0.97).addScaledVector(up, -0.22).normalize();
    const matOut = new THREE.Vector3();

    if (u < 0.46) {
      const t = u / 0.46, k = 1 - (1 - t) * (1 - t);
      this._aimBoneWorld(b.rUpArm, b.rForeArm, dRestUp.clone().lerp(dTopUp, k).normalize());
      this._aimBoneWorld(b.rForeArm, slot.rightHand, fRestFore.clone().lerp(fTopFore, k).normalize());
      matOut.copy(up.clone().multiplyScalar(0.62).addScaledVector(fwd, 0.5).normalize()).lerp(matTop, k).normalize();
    } else if (u < 0.68) {
      // Matraque tenue au-dessus de l'épaule (0.46..0.52), puis abattage franc et lisible sur 0.52..0.68 (impact exact à u=0.68)
      const k = u <= 0.52 ? 0 : (u - 0.52) / 0.16;
      const kk = k * (0.45 + 0.55 * k); // descend dès la 1re frame d'abattage, sans pic tardif à 25 ms
      this._aimBoneWorld(b.rUpArm, b.rForeArm, dTopUp.clone().lerp(dHitUp, kk).normalize());
      this._aimBoneWorld(b.rForeArm, slot.rightHand, fTopFore.clone().lerp(fHitFore, kk).normalize());
      matOut.copy(matTop).lerp(matHit, kk).normalize();
    } else {
      const k = (u - 0.68) / 0.32;
      this._aimBoneWorld(b.rUpArm, b.rForeArm, dHitUp.clone().lerp(dRestUp, k).normalize());
      this._aimBoneWorld(b.rForeArm, slot.rightHand, fHitFore.clone().lerp(fRestFore, k).normalize());
      matOut.copy(matHit).lerp(matTop, k).normalize();
    }
    slot._lastMatDir = matOut.clone();
    return matOut;
  }

  // Vraie chute physique jusqu'au sol : genoux qui lâchent, bascule sur le dos en ~0.78 s avec micro-rebond d'impact,
  // bassin descendant de 0.92 m à 0.135 m au-dessus du bitume, membres allongés sur le bitume.
  _applyFallenPose(slot, fallSec, ent) {
    const bp = slot.bodyPivot;
    if (!bp) return;
    const b = slot.bones || {};
    const T = 0.78;
    const u = Math.max(0, Math.min(1, fallSec / T));
    let py, rx;
    if (u < 0.24) {
      const k = u / 0.24;
      py = 0.92 - 0.44 * (0.45 * k + 0.55 * k * k);
      rx = -0.50 * k;
    } else {
      const k = (u - 0.24) / 0.76;
      const e = Math.min(1, k * k * 1.12);
      py = 0.48 - (0.48 - 0.135) * e;
      rx = -0.50 + (-Math.PI / 2 + 0.50) * e;
      if (k > 0.86) {
        const rb = (k - 0.86) / 0.14;
        const bump = Math.sin(rb * Math.PI) * Math.max(0, 1 - rb) * 0.055;
        rx += bump; py += bump * 0.35;
      }
    }
    if (slot._fallSeed === undefined) slot._fallSeed = ((Math.abs(Math.sin(slot.holder.rotation.y * 12.9898 + (slot.holder.id || 1) * 1.37) * 43758.5453)) % 1);
    let yawOff = (slot._fallSeed - 0.5) * 0.55;
    const yaw = slot.holder.rotation.y;
    if (ent && ent.hurtDirX !== undefined) {
      const localSide = (ent.hurtDirX * Math.cos(yaw) - ent.hurtDirZ * Math.sin(yaw)) || 0;
      yawOff = Math.max(-0.65, Math.min(0.65, -localSide * 0.45 + (slot._fallSeed - 0.5) * 0.35));
    }
    bp.position.set(0, py, 0);
    bp.rotation.set(0, 0, 0);
    bp.rotateX(rx);
    bp.rotateY(yawOff);

    if (u > 0.55) {
      const settle = Math.min(1, (u - 0.55) / 0.3);
      const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const up = new THREE.Vector3(0, 1, 0);
      const lerpDir = (base, target) => base.clone().lerp(target, settle).normalize();
      this._aimBoneWorld(b.rUpArm, b.rForeArm, lerpDir(up.clone(), right.clone().multiplyScalar(0.88).addScaledVector(fwd, -0.15).addScaledVector(up, 0.06).normalize()));
      this._aimBoneWorld(b.rForeArm, slot.rightHand, lerpDir(up.clone(), right.clone().multiplyScalar(0.88).addScaledVector(fwd, 0.22).addScaledVector(up, 0.03).normalize()));
      this._aimBoneWorld(b.lUpArm, b.lForeArm, lerpDir(up.clone(), right.clone().multiplyScalar(-0.88).addScaledVector(fwd, -0.2).addScaledVector(up, 0.06).normalize()));
      this._aimBoneWorld(b.lForeArm, slot.leftHand, lerpDir(up.clone(), right.clone().multiplyScalar(-0.88).addScaledVector(fwd, 0.18).addScaledVector(up, 0.03).normalize()));
      this._aimBoneWorld(b.lThigh, b.lCalf, lerpDir(up.clone(), fwd.clone().multiplyScalar(0.97).addScaledVector(right, -0.18).addScaledVector(up, 0.05).normalize()));
      this._aimBoneWorld(b.lCalf, b.lCalf && b.lCalf.children[0], lerpDir(up.clone(), fwd.clone().multiplyScalar(0.99).addScaledVector(right, -0.12).addScaledVector(up, 0.02).normalize()));
      this._aimBoneWorld(b.rThigh, b.rCalf, lerpDir(up.clone(), fwd.clone().multiplyScalar(0.97).addScaledVector(right, 0.2).addScaledVector(up, 0.05).normalize()));
      this._aimBoneWorld(b.rCalf, b.rCalf && b.rCalf.children[0], lerpDir(up.clone(), fwd.clone().multiplyScalar(0.99).addScaledVector(right, 0.12).addScaledVector(up, 0.02).normalize()));
    }
  }

  // Effets d'impact 3D courts et nets (point lumineux de choc + éclats projetés) — pool préalloué
  _syncImpactFX(sim, dt) {
    if (!this._fxPool) {
      this._fxGroup = new THREE.Group();
      this.root.add(this._fxGroup);
      this._fxPool = [];
      const coreGeo = new THREE.IcosahedronGeometry(0.11, 0);
      const shardGeo = new THREE.TetrahedronGeometry(0.045, 0);
      const shardDirs = [
        new THREE.Vector3(1, 0.4, 0.2), new THREE.Vector3(-0.9, 0.6, -0.3), new THREE.Vector3(0.2, 0.9, 0.7),
        new THREE.Vector3(-0.4, 0.5, 0.9), new THREE.Vector3(0.8, -0.1, -0.6), new THREE.Vector3(-0.7, -0.2, 0.6),
        new THREE.Vector3(0.1, 1, -0.5),
      ];
      for (let i = 0; i < 12; i++) {
        const g = new THREE.Group(); g.visible = false;
        const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.95, depthWrite: false });
        const core = new THREE.Mesh(coreGeo, coreMat); g.add(core);
        const shards = [];
        for (const d of shardDirs) {
          const m = new THREE.Mesh(shardGeo, coreMat);
          m.userData.dir = d.clone().normalize(); g.add(m); shards.push(m);
        }
        this._fxGroup.add(g);
        this._fxPool.push({ g, core, coreMat, shards });
      }
    }
    const fx = (sim.fxImpacts || []).filter(f => {
      const age = sim.time - f.t;
      return age >= -0.05 && age < (f.kind === 'baton' ? 0.26 : 0.32);
    }).slice(-12);
    for (let i = 0; i < this._fxPool.length; i++) {
      const slot = this._fxPool[i];
      const imp = fx[i];
      if (!imp) { slot.g.visible = false; continue; }
      const age = Math.max(0, sim.time - imp.t);
      const dur = imp.kind === 'baton' ? 0.26 : 0.32;
      const k = Math.min(1, age / dur);
      slot.g.visible = true;
      slot.g.position.set(imp.x, imp.y, imp.z);
      const isHeavy = imp.kind === 'baton' || imp.kind === 'push';
      slot.coreMat.color.setHex(isHeavy ? 0xffe08a : 0xd8d8d8);
      slot.coreMat.opacity = Math.max(0, 0.95 * (1 - k));
      slot.core.scale.setScalar(Math.max(0.05, (0.9 + Math.sin(k * Math.PI) * 1.1) * (isHeavy ? 1 : 0.6)));
      for (const sh of slot.shards) {
        sh.visible = isHeavy;
        const d = sh.userData.dir;
        sh.position.set(d.x * (0.12 + k * 0.75), d.y * (0.12 + k * 0.75) - 0.8 * age * age, d.z * (0.12 + k * 0.75));
        sh.scale.setScalar(Math.max(0.05, 1 - k));
      }
    }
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
    if (pa.dress.mask.visible && pa.headBone) {
      pa.holder.updateMatrixWorld(true);
      const mp = this._mpTmp || (this._mpTmp = new THREE.Vector3());
      pa.headBone.getWorldPosition(mp); pa.holder.worldToLocal(mp);
      pa.dress.mask.position.set(mp.x, mp.y - 0.02, mp.z + 0.115);
    }
    if (ps.speed > 0.35) this.setAnim(pa, 'walk', ps.dodging ? 2.4 : Math.max(0.7, Math.min(2.3, ps.speed / 3.3)));
    else if (sim.dialoguePose && sim.dialoguePose.player && sim.dialoguePose.player.until > time) {
      pa.holder.rotation.y = sim.dialoguePose.player.yaw;
      this.setAnim(pa, sim.dialoguePose.player.anim || 'talk', 1);
    }
    else if (sim._playerTalkUntil && sim._playerTalkUntil > time) this.setAnim(pa, 'talk', 1);
    else this.setAnim(pa, 'idle', 1);
    pa.holder.rotation.x = 0; pa.holder.rotation.z = 0;
    pa.bodyPivot.position.set(0, 0.92, 0); pa.bodyPivot.rotation.set(0, 0, 0);
    pa._lastDownState = false;
    if (pa.animator.update) pa.animator.update(dt);
    this._applyReactionPose(pa, ps, time, 1.0);
    this._applyPlayerPushPose(pa, ps, time);
    pa.holder.updateMatrixWorld(true);

    // Manifestants alliés proches (slots 0..33 mappés sur sim.allies)
    const speakingChar = audio && audio.current ? audio.current.entry.character : '';
    const charToSlotRole = { camille: 'camille', rene: 'rene', piou: 'piou' };
    for (let i = 0; i < this.allSlots.length; i++) {
      const slot = this.allSlots[i];
      const a = sim.allies[i];
      if (!a || a.removed) { slot.holder.visible = false; continue; }
      slot.holder.visible = true;
      const isDown = a.state === 'down' || a.hp <= 0;
      slot.holder.position.set(a.x, sim.groundY(a.x, a.z), a.z);
      slot.holder.rotation.set(0, a.yaw, 0);
      if (isDown && !slot._lastDownState) slot._fallT = 0;
      slot._lastDownState = isDown;
      if (!isDown) slot._fallT = 0; else slot._fallT += dt;
      const dpA = sim.dialoguePose && sim.dialoguePose.allies && sim.dialoguePose.allies[i];
      let baseAnim = isDown ? 'idle' : (a.anim === 'wave' || a.anim === 'throw' ? 'wave' : a.speed > 0.5 ? 'walk' : (a.anim === 'talk' ? 'talk' : 'idle'));
      if (dpA && dpA.until > time && a.speed < 0.65 && !isDown) {
        slot.holder.rotation.y = dpA.yaw;
        baseAnim = dpA.anim || 'listen';
      }
      this.setAnim(slot, baseAnim, isDown ? 0 : (a.speed > 0.5 ? Math.max(0.65, Math.min(2.3, a.speed / 3.2)) : 1));
      slot.bodyPivot.position.set(0, 0.92, 0); slot.bodyPivot.rotation.set(0, 0, 0);
      slot.animator.update(isDown ? 0 : dt);
      if (isDown) this._applyFallenPose(slot, slot._fallT, a);
      else this._applyReactionPose(slot, a, time, 1.0);
      slot.holder.updateMatrixWorld(true);
      if (slot.dress.mask) slot.dress.mask.visible = false;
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
      const isDown = c.state === 'down' || c.hp <= 0;
      slot.holder.position.set(c.x, gy, c.z);
      slot.holder.rotation.set(0, c.yaw, 0);
      if (isDown && !slot._lastDownState) slot._fallT = 0;
      slot._lastDownState = isDown;
      if (!isDown) slot._fallT = 0; else slot._fallT += dt;
      const dpC = sim.dialoguePose && sim.dialoguePose.crs && sim.dialoguePose.crs[i];
      let anim = isDown ? 'idle' : c.speed > 0.4 ? 'walk' : 'idle';
      if (dpC && dpC.until > time && c.speed < 0.6 && !isDown) {
        slot.holder.rotation.y = dpC.yaw;
        anim = dpC.anim || 'talk';
      }
      this.setAnim(slot, anim, isDown ? 0 : (c.speed > 0.4 ? Math.max(0.6, Math.min(2.4, c.speed / 3.2)) : 1));
      slot.bodyPivot.position.set(0, 0.92, 0); slot.bodyPivot.rotation.set(0, 0, 0);
      slot.animator.update(isDown ? 0 : dt);
      let matDirWorld = null;
      if (isDown) this._applyFallenPose(slot, slot._fallT, c);
      else {
        this._applyReactionPose(slot, c, time, 1.0);
        matDirWorld = this._applyCRSSwingPose(slot, c, time);
      }
      slot.holder.updateMatrixWorld(true);
      if (slot.headBone && slot.crsProps.helmetGroup) {
        slot.holder.updateMatrixWorld(true);
        const hp = this._hpTmp || (this._hpTmp = new THREE.Vector3());
        slot.headBone.getWorldPosition(hp);
        slot.holder.worldToLocal(hp);
        slot.crsProps.helmetGroup.position.set(hp.x, hp.y, hp.z + 0.004);
      }
      if (slot.leftHand) {
        const lp = this._lpTmp || (this._lpTmp = new THREE.Vector3());
        slot.leftHand.getWorldPosition(lp); slot.holder.worldToLocal(lp);
        slot.crsProps.shield.position.set(lp.x + 0.035, lp.y + 0.05, lp.z + 0.165);
      }
      if (slot.rightHand) {
        const rp = this._rpTmp || (this._rpTmp = new THREE.Vector3());
        slot.rightHand.getWorldPosition(rp); slot.holder.worldToLocal(rp);
        const md = this._mdTmp || (this._mdTmp = new THREE.Vector3());
        if (matDirWorld) md.copy(matDirWorld);
        else md.set(Math.sin(c.yaw) * 0.42, 0.85, Math.cos(c.yaw) * 0.42).normalize();
        const lDir = this._ldTmp || (this._ldTmp = new THREE.Vector3());
        lDir.copy(md);
        const wx = rp.x, wy = rp.y, wz = rp.z;
        const wr = this._wrTmp || (this._wrTmp = new THREE.Vector3(lDir.x, lDir.y, lDir.z));
        const qHI = this._qHI || (this._qHI = new THREE.Quaternion());
        slot.holder.getWorldQuaternion(qHI).invert();
        wr.applyQuaternion(qHI).normalize();
        slot.crsProps.baton.position.set(rp.x + wr.x * 0.13, rp.y + wr.y * 0.13, rp.z + wr.z * 0.13);
        const qW = this._qB1 || (this._qB1 = new THREE.Quaternion());
        qW.setFromUnitVectors(new THREE.Vector3(0, 1, 0), md);
        slot.crsProps.baton.quaternion.copy(qHI.multiply(qW));
      }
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
      slot.holder.position.set(w.x, sim.groundY(w.x, w.z), w.z);
      slot.holder.rotation.set(0, w.yaw || 0.4, 0);
      slot.bodyPivot.position.set(0, 0.92, 0); slot.bodyPivot.rotation.set(0, 0, 0);
      this.setAnim(slot, 'idle', 0);
      slot.animator.update(0);
      this._applyFallenPose(slot, 10, null);
      slot.holder.updateMatrixWorld(true);
    }

    this._syncImpactFX(sim, dt);

    // Synchroniser la visibilité des vêtements skinnés (attachés au squelette mais rendus hors du holder)
    const syncWardrobeVis = (slot) => {
      const list = slot && slot._wardrobeMeshes;
      if (list) for (const sm of list) sm.visible = !!(slot.holder && slot.holder.visible);
    };
    if (this.player) syncWardrobeVis(this.player);
    for (const s of this.allSlots) syncWardrobeVis(s);
    for (const s of this.crsSlots) syncWardrobeVis(s);

    // Foule lointaine instanciée : essaim dense en mouvement autour du centroïde du cortège (ou zone)
    this._syncDistant(sim, time);
  }

  _syncDistant(sim, time) {
    if (this._flagUniforms) this._flagUniforms.uFlagTime.value = time;
    // Plus aucune silhouette géométrique factice : uniquement les modèles humains articulés.
    if (this.distBodies && this.distBodies.visible) { this.distBodies.visible = false; this.distHeads.visible = false; }
    const d = this._dummy;
    const carriers = sim.allies.filter(a => a && !a.removed && a.state !== 'down').slice(2, 2 + this.flagCount);
    for (let i = 0; i < this.flagCount; i++) {
      const a = carriers[i];
      if (!a) {
        d.position.set(0, -500, 0); d.scale.setScalar(0.0001); d.rotation.set(0, 0, 0); d.updateMatrix();
        this.flagPoles.setMatrixAt(i, d.matrix); this.flagCloths.setMatrixAt(i, d.matrix);
        continue;
      }
      // Hampe tenue sur le flanc gauche du manifestant, drapeau au-dessus du cortège
      const lx = Math.cos(a.yaw) * -0.26, lz = -Math.sin(a.yaw) * -0.26;
      const px = a.x + lx, pz = a.z + lz, gy = this.simGroundY(a.x, a.z);
      d.position.set(px, gy, pz);
      d.rotation.set(0, a.yaw + Math.sin(time * 1.8 + i) * 0.14, 0.06);
      d.scale.setScalar(1); d.updateMatrix();
      this.flagPoles.setMatrixAt(i, d.matrix);
      // Tissu en haut de hampe
      d.position.set(px, gy, pz); d.updateMatrix();
      this.flagCloths.setMatrixAt(i, d.matrix);
    }
    this.flagPoles.instanceMatrix.needsUpdate = true;
    this.flagCloths.instanceMatrix.needsUpdate = true;
  }


  simGroundY(x, z) { return this.nav.groundY(x, z); }
}
