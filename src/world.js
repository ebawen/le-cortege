import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function findGroupName(obj) {
  const keys = ['Relief_Terrain', 'Doubs_Eau', 'Batiments', 'Fortifications', 'Remparts_Vauban', 'Ponts', 'Reperes_16_Monuments'];
  let o = obj;
  while (o) {
    if (keys.includes(o.name)) return o.name;
    o = o.parent;
  }
  return obj.name || '';
}

function smokeTexture(inner = 'rgba(235,232,210,0.65)', outer = 'rgba(210,205,180,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grd.addColorStop(0, inner); grd.addColorStop(0.55, inner.replace(/[\d.]+\)$/, '0.28)')); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  constructor(scene, renderer, nav) {
    this.scene = scene;
    this.renderer = renderer;
    this.nav = nav;
    this.waterUniforms = { uTime: { value: 0 } };
    this.terrainUniforms = { tPav: { value: null } };
    this.time = 0;

    this.hemi = new THREE.HemisphereLight(0xdce4ef, 0x5a5045, 0.95);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d6, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 20; this.sun.shadow.camera.far = 420;
    const S = 85;
    this.sun.shadow.camera.left = -S; this.sun.shadow.camera.right = S;
    this.sun.shadow.camera.top = S; this.sun.shadow.camera.bottom = -S;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.8;
    scene.add(this.sun); scene.add(this.sun.target);

    this.scene.fog = new THREE.FogExp2(0xd9d2c5, 0.0018);
    const horizonPlane = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), new THREE.MeshLambertMaterial({ color: 0xbeb5a3 }));
    horizonPlane.rotation.x = -Math.PI / 2; horizonPlane.position.y = -3.5;
    scene.add(horizonPlane);

    this.gasGroup = new THREE.Group(); scene.add(this.gasGroup);
    this.fireGroup = new THREE.Group(); scene.add(this.fireGroup);
    this.barricadeGroup = new THREE.Group(); scene.add(this.barricadeGroup);
    this.projGroup = new THREE.Group(); scene.add(this.projGroup);
    this.pickupGroup = new THREE.Group(); scene.add(this.pickupGroup);

    this._smokeTex = smokeTexture('rgba(232,228,205,0.72)', 'rgba(210,206,190,0)');
    this._fireTex = smokeTexture('rgba(255,190,60,0.95)', 'rgba(255,60,0,0)');
    this._buildEffectPools();
    this._buildObjectiveMarker();
  }

  async load() {
    const loader = new THREE.TextureLoader();
    const load = (n, srgb) => new Promise(res => loader.load('textures/' + n, t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8; res(t);
    }, undefined, () => res(new THREE.Texture())));
    const [stone, stoneN, plaster, plasterN, roof, roofN, roofSlate, pav, horiz, facades] = await Promise.all([
      load('stone_ashlar.jpg', true), load('stone_ashlar_normal.jpg', false),
      load('plaster_bes.jpg', true), load('plaster_bes_normal.jpg', false),
      load('roof_tiles.jpg', true), load('roof_tiles_normal.jpg', false),
      load('roof_slate.jpg', true), load('paving_bes.jpg', true),
      load('horizon_bes.png', true),
      fetch('data/facades.json').then(r => r.json()).catch(() => ({ wins: [] })),
    ]);
    this.terrainUniforms.tPav.value = pav;

    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    terrainMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.terrainUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocalPos; varying float vUpY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalPos = position; vUpY = normalize(mat3(modelMatrix) * objectNormal).y;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tPav; varying vec3 vLocalPos; varying float vUpY;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 pavT = texture2D(tPav, vLocalPos.xz * 0.065).rgb;
          vec3 pavC = pow(max(pavT, vec3(0.0)), vec3(1.6));
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.6, pavC * 1.35, 0.88 * smoothstep(0.70, 0.92, vUpY));
        `);
    };

    const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x1d626b, roughness: 0.2, metalness: 0.05, clearcoat: 0.8 });
    waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.waterUniforms.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vWPos;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float w1 = sin(vWPos.x * 0.09 + uTime * 1.1) * cos(vWPos.z * 0.08 - uTime * 0.8);
          normal = normalize(normal + vec3(w1 * 0.08, w1 * 0.05, 0.0));`);
    };

    const makeStone = (stoneOnly) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.tStone = { value: stone }; sh.uniforms.tPlaster = { value: plaster };
        sh.uniforms.tRoof = { value: roof }; sh.uniforms.tRoofSlate = { value: roofSlate };
        sh.uniforms.tStoneN = { value: stoneN }; sh.uniforms.tRoofN = { value: roofN };
        sh.uniforms.uStoneOnly = { value: stoneOnly ? 1.0 : 0.0 };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos; varying vec3 vTriN;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vTriN = normalize(mat3(modelMatrix) * objectNormal);');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform sampler2D tStone, tPlaster, tRoof, tRoofSlate, tStoneN, tRoofN;
            uniform float uStoneOnly; varying vec3 vTriPos; varying vec3 vTriN;`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 nW = normalize(vTriN);
            float upness = clamp(nW.y, 0.0, 1.0);
            float wallM = 1.0 - smoothstep(0.45, 0.72, upness);
            float wx = smoothstep(0.38, 0.62, abs(nW.x) / max(0.001, abs(nW.x) + abs(nW.z)));
            vec2 wuv = mix(vTriPos.xy, vTriPos.zy, wx) * vec2(0.185, 0.205);
            float bh = fract(sin(dot(floor(vTriPos.xz / 34.0), vec2(12.9898, 78.233))) * 43758.5453);
            vec3 wallCol = mix(texture2D(tStone, wuv).rgb * 1.1, texture2D(tPlaster, wuv * 2.1).rgb * vec3(1.18, 1.12, 1.0), step(0.68, bh) * (1.0 - uStoneOnly));
            vec3 roofCol = mix(texture2D(tRoof, vTriPos.xz * 0.13).rgb, texture2D(tRoofSlate, vTriPos.xz * 0.16).rgb, step(0.64, bh));
            diffuseColor.rgb = mix(roofCol, wallCol, wallM) * (0.65 + diffuseColor.rgb * 0.58);`);
      };
      return m;
    };

    const stoneMat = makeStone(false), bridgeMat = makeStone(true);
    horiz.wrapS = THREE.RepeatWrapping; horiz.wrapT = THREE.ClampToEdgeWrapping;
    this.horizonRing = new THREE.Mesh(new THREE.CylinderGeometry(4600, 4600, 920, 96, 1, true),
      new THREE.MeshBasicMaterial({ map: horiz, transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, opacity: 0.65 }));
    this.horizonRing.position.set(0, 185, 0); this.horizonRing.renderOrder = -5;
    this.scene.add(this.horizonRing);

    const gltf = await new Promise((res, rej) => new GLTFLoader().load('model/boucle_besancon.glb', res, undefined, rej));
    const root = gltf.scene || gltf.scenes[0];
    const meshes = [];
    root.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const m of meshes) {
      const gn = findGroupName(m);
      if (gn === 'Reperes_16_Monuments') { m.visible = false; continue; }
      m.castShadow = gn !== 'Doubs_Eau';
      m.receiveShadow = true;
      if (gn === 'Relief_Terrain') m.material = terrainMat;
      else if (gn === 'Doubs_Eau') { m.material = waterMat; m.castShadow = false; m.receiveShadow = false; }
      else if (gn === 'Ponts') m.material = bridgeMat;
      else m.material = stoneMat;
    }
    this.cityRoot = root;
    this.scene.add(root);

    this._buildWindowsAndAwnings(facades);
    this._buildStreetProps();
    this._buildPrefectureGrille();
    return this;
  }

  _buildWindowsAndAwnings(facades) {
    const wins = facades.wins || [];
    // Fenêtres sombres réfléchissantes groupées en bacs spatiaux 180m pour le frustum culling
    const buckets = new Map();
    for (const w of wins) {
      const bx = Math.floor(w[0] / 180), bz = Math.floor(w[2] / 180);
      const k = bx + ',' + bz;
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(w);
    }
    const geo = new THREE.PlaneGeometry(2.4, 3.4);
    const mat = new THREE.MeshStandardMaterial({ color: 0x1f2832, roughness: 0.25, metalness: 0.45 });
    const d = new THREE.Object3D();
    for (const [, list] of buckets) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        const yaw = w[3];
        const nx = Math.sin(yaw), nz = Math.cos(yaw);
        d.position.set(w[0] + nx * 0.3, w[1], w[2] + nz * 0.3);
        d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      this.scene.add(im);
    }
    // Auvents de commerces au rez-de-chaussée
    const awnings = [];
    for (let i = 0; i < wins.length; i += 3) {
      const w = wins[i];
      const gy = this.nav.groundY(w[0], w[2]);
      if (w[1] - gy > 6 && w[1] - gy < 28) awnings.push(w);
    }
    const cols = [0x9c2f24, 0x2d5a45, 0x2c4468, 0xb98935];
    const awnGeo = new THREE.BoxGeometry(8.5, 0.5, 4.6);
    const awBuckets = new Map();
    for (const w of awnings) {
      const k = Math.floor(w[0] / 200) + ',' + Math.floor(w[2] / 200);
      if (!awBuckets.has(k)) awBuckets.set(k, []);
      awBuckets.get(k).push(w);
    }
    // 4 couleurs => 4 InstancedMesh (4 draw calls au lieu de ~1500 Mesh individuels)
    const byCol = [[], [], [], []];
    let colCursor = 0;
    for (const [, list] of awBuckets) {
      list.slice(0, 120).forEach((w) => { byCol[(colCursor++) % 4].push(w); });
    }
    const dummyA = new THREE.Object3D();
    byCol.forEach((arr, ci) => {
      if (!arr.length) return;
      const imA = new THREE.InstancedMesh(awnGeo, new THREE.MeshStandardMaterial({ color: cols[ci], roughness: 0.85 }), arr.length);
      imA.castShadow = false; imA.receiveShadow = true;
      for (let i = 0; i < arr.length; i++) {
        const w = arr[i];
        const nx = Math.sin(w[3]), nz = Math.cos(w[3]);
        dummyA.position.set(w[0] + nx * 2.2, w[1] - 3.2, w[2] + nz * 2.2);
        dummyA.rotation.set(0.22 * Math.cos(w[3]), w[3], -0.22 * Math.sin(w[3]));
        dummyA.scale.set(1, 1, 1); dummyA.updateMatrix();
        imA.setMatrixAt(i, dummyA.matrix);
      }
      imA.instanceMatrix.needsUpdate = true;
      this.scene.add(imA);
    });
  }

  _buildStreetProps() {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x22342a, roughness: 0.6, metalness: 0.35 });
    const globeMat = new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd084, emissiveIntensity: 0.9, roughness: 0.35 });
    const spots = [];
    for (let x = -620; x <= 230; x += 30) {
      for (let z = -560; z <= 300; z += 30) {
        if (!this.nav.isWalkable(x, z, false)) continue;
        if (this.nav.isWalkable(x + 5, z, false)) continue;
        spots.push([x + 2.4, z]);
      }
    }
    const n = Math.min(360, spots.length);
    const d = new THREE.Object3D();
    const imPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 9.5, 6), poleMat, n);
    const imGlobe = new THREE.InstancedMesh(new THREE.SphereGeometry(0.72, 8, 8), globeMat, n);
    for (let i = 0; i < n; i++) {
      const [lx, lz] = spots[i], gy = this.nav.groundY(lx, lz);
      d.position.set(lx, gy + 4.75, lz); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); imPole.setMatrixAt(i, d.matrix);
      d.position.set(lx, gy + 9.8, lz); d.updateMatrix(); imGlobe.setMatrixAt(i, d.matrix);
    }
    imPole.instanceMatrix.needsUpdate = true; imGlobe.instanceMatrix.needsUpdate = true;
    this.scene.add(imPole); this.scene.add(imGlobe);

    // Poubelles vertes du décor (identifiables, réutilisables visuellement)
    this.binSpots = [];
    for (let i = 0; i < 260; i++) {
      const bx = -600 + ((i * 79) % 800), bz = -560 + ((i * 131) % 860);
      if (this.nav.isWalkable(bx, bz, false)) this.binSpots.push([bx, bz]);
    }
    const binGeo = new THREE.CylinderGeometry(1.0, 0.86, 2.7, 10);
    const binMat = new THREE.MeshStandardMaterial({ color: 0x2d5238, roughness: 0.55, metalness: 0.3 });
    const imBin = new THREE.InstancedMesh(binGeo, binMat, this.binSpots.length);
    for (let i = 0; i < this.binSpots.length; i++) {
      const [bx, bz] = this.binSpots[i];
      d.position.set(bx, this.nav.groundY(bx, bz) + 1.35, bz);
      d.rotation.set(0, (i * 0.7) % 6.28, 0); d.updateMatrix();
      imBin.setMatrixAt(i, d.matrix);
    }
    imBin.instanceMatrix.needsUpdate = true;
    this.scene.add(imBin);
  }

  _buildPrefectureGrille() {
    // Grille imposante de la Préfecture à (-407.5, 258), orientée est-ouest face au parvis
    const gx = -407.5, gz = 258, gy = this.nav.groundY(gx, gz);
    const g = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.45, metalness: 0.7 });
    const stone = new THREE.MeshStandardMaterial({ color: 0xc5bba8, roughness: 0.85 });
    const barGeo = new THREE.CylinderGeometry(0.09, 0.09, 6.8, 5);
    for (let x = -26; x <= 26; x += 1.3) {      if (Math.abs(x) < 3.5) continue; // ouverture centrale entrebâillée
      const b = new THREE.Mesh(barGeo, iron); b.position.set(x, 3.4, 0); g.add(b);
    }
    for (const y of [1.2, 3.6, 6.2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(52, 0.22, 0.25), iron);
      rail.position.set(0, y, 0); g.add(rail);
    }
    for (const x of [-26.5, -14, 14, 26.5]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8.4, 2.2), stone);
      p.position.set(x, 4.2, 0); p.castShadow = true; g.add(p);
    }
    // Barbelés au sommet (anneaux métalliques)
    const torGeo = new THREE.TorusGeometry(0.55, 0.05, 4, 10);
    for (let x = -25; x <= 25; x += 1.1) {
      const t = new THREE.Mesh(torGeo, iron); t.position.set(x, 7.2, 0); t.rotation.y = Math.PI / 2.4; g.add(t);
    }
    g.position.set(gx, gy, gz);
    this.scene.add(g);
    this.grilleMesh = g;
  }

  _buildEffectPools() {
    // Gaz : sphères transparentes volumétriques + sprites de fumée (14 zones max)
    this.gasMeshes = [];
    const sphereGeo = new THREE.SphereGeometry(1, 18, 14);
    for (let i = 0; i < 14; i++) {
      const grp = new THREE.Group();
      const sm = new THREE.MeshBasicMaterial({ color: 0xe8e4c4, transparent: true, opacity: 0.11, depthWrite: false });
      const sphere = new THREE.Mesh(sphereGeo, sm);
      sphere.scale.set(1, 0.62, 1);
      grp.add(sphere);
      const sprites = [];
      for (let s = 0; s < 5; s++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._smokeTex, transparent: true, opacity: 0.34, depthWrite: false }));
        sprites.push(sp); grp.add(sp);
      }
      grp.visible = false;
      this.gasGroup.add(grp);
      this.gasMeshes.push({ grp, sphere, sprites });
    }

    // Feux (12 max)
    this.fireMeshes = [];
    for (let i = 0; i < 12; i++) {
      const grp = new THREE.Group();
      const l = new THREE.PointLight(0xff7a1a, 0, 40, 1.6); l.position.y = 2.5; grp.add(l);
      const sprites = [];
      for (let s = 0; s < 3; s++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._fireTex, transparent: true, opacity: 0.85, depthWrite: false }));
        grp.add(sp); sprites.push(sp);
      }
      grp.visible = false; this.fireGroup.add(grp);
      this.fireMeshes.push({ grp, l, sprites });
    }

    // Projectiles volants (pool)
    this.projMeshes = [];
    const mats = {
      mortar: new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.4, metalness: 0.5 }),
      stone: new THREE.MeshStandardMaterial({ color: 0x7f7b72, roughness: 0.9 }),
      bottle: new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 0.2, metalness: 0.2 }),
      bin: new THREE.MeshStandardMaterial({ color: 0x2d5238, roughness: 0.55, metalness: 0.4 }),
    };
    this._projMats = mats;
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), mats.stone);
      m.visible = false; m.castShadow = true;
      this.projGroup.add(m); this.projMeshes.push(m);
    }

    // Pickups (sérum physiologique = flacon blanc/bleu, masque = petit boîtier sombre, matériel barricade)
    this.pickupMeshes = [];
    for (let i = 0; i < 20; i++) {
      const grp = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.8, 1.0), new THREE.MeshStandardMaterial({ color: 0xe8f4ff, emissive: 0x2a7fff, emissiveIntensity: 0.25, roughness: 0.4 }));
      grp.add(box);
      const ringGeo = new THREE.RingGeometry(2.2, 2.7, 24); ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x62d8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }));
      ring.position.y = -1.3; grp.add(ring);
      grp.visible = false; this.pickupGroup.add(grp);
      this.pickupMeshes.push({ grp, box, ring });
    }

    // Barricades construites (pool de 8 emplacements de meshes)
    this.barricadeVisuals = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x7a5534, roughness: 0.85 });
      const red = new THREE.MeshStandardMaterial({ color: 0xc93524, roughness: 0.6 });
      const green = new THREE.MeshStandardMaterial({ color: 0x2d5238, roughness: 0.6 });
      for (let b = 0; b < 3; b++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.5, 0.5), b === 1 ? red : wood);
        plank.position.set(0, 1.1 + b * 1.05, 0); plank.castShadow = true; g.add(plank);
      }
      for (const x of [-3.6, 3.6]) {
        const bin = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.86, 2.7, 8), green);
        bin.position.set(x, 1.2, -0.4); g.add(bin);
      }
      g.visible = false; this.barricadeGroup.add(g); this.barricadeVisuals.push(g);
    }

    // Effets d'impact ponctuels (explosions étincelles flash)
    this.impacts = [];
  }

  _buildObjectiveMarker() {
    const g = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(20, 22.2, 64); ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf2e34a, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false });
    this.objRing = new THREE.Mesh(ringGeo, ringMat); g.add(this.objRing);
    const innerGeo = new THREE.RingGeometry(1.5, 2.2, 32); innerGeo.rotateX(-Math.PI / 2);
    this.objInner = new THREE.Mesh(innerGeo, new THREE.MeshBasicMaterial({ color: 0xf2e34a, transparent: true, opacity: 0.7, depthWrite: false }));
    this.objInner.position.y = 0.2; g.add(this.objInner);
    // Faible faisceau vertical discret pour repérer la zone de loin
    const beamGeo = new THREE.CylinderGeometry(1.2, 4.5, 42, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xf2e34a, transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.y = 21; g.add(beam);
    this.objectiveMarker = g;
    this.scene.add(g);

    // Flèche directionnelle au-dessus de Sacha ? Non : compass HUD en haut de l'écran (sobre).
  }

  spawnImpact(x, y, z, color = 0xffb85a, scale = 6) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._fireTex, color, transparent: true, opacity: 0.95, depthWrite: false }));
    sp.position.set(x, y, z); sp.scale.setScalar(scale * 0.4);
    this.scene.add(sp);
    this.impacts.push({ sp, t: 0, scale });
  }

  setAtmosphere(n) {
    this.levelN = n;
    this.levelN = n;
    const presets = {
      1: { bg: 0xcfc5b2, sunC: 0xffe6bf, sunI: 2.1, hemiI: 0.95, fog: 0xcfc5b2, fogD: 0.0016, sunOff: [-70, 95, 55] },
      2: { bg: 0xd3cfa8, sunC: 0xe6e0b5, sunI: 1.25, hemiI: 0.85, fog: 0xd3cfa8, fogD: 0.0042, sunOff: [-55, 85, 40] },
      3: { bg: 0xb8c2cc, sunC: 0xdde6f0, sunI: 1.55, hemiI: 0.9, fog: 0xb8c2cc, fogD: 0.0022, sunOff: [80, 95, -30] },
      4: { bg: 0x9b8b82, sunC: 0xffb88a, sunI: 1.35, hemiI: 0.75, fog: 0x9b8b82, fogD: 0.0026, sunOff: [-85, 60, 45] },
      5: { bg: 0x7d8798, sunC: 0xbac8e0, sunI: 1.05, hemiI: 0.7, fog: 0x7d8798, fogD: 0.0025, sunOff: [-60, 75, -60] },
    };
    const p = presets[n] || presets[1];
    this.scene.background = new THREE.Color(p.bg);
    this.scene.fog.color.setHex(p.fog); this.scene.fog.density = p.fogD;
    this.sun.color.setHex(p.sunC); this.sun.intensity = p.sunI;
    this.hemi.intensity = p.hemiI;
    this._sunOff = new THREE.Vector3(...p.sunOff);
  }

  sync(sim, dt, camera) {
    this.time += dt;
    this.waterUniforms.uTime.value = this.time;
    const px = sim.player.x, pz = sim.player.z;
    const off = this._sunOff || new THREE.Vector3(-70, 95, 55);
    this.sun.position.set(px + off.x, this.nav.groundY(px, pz) + off.y, pz + off.z);
    this.sun.target.position.set(px, this.nav.groundY(px, pz), pz);

    // Objectif
    const op = sim.objectivePoint;
    if (op && !sim.ended) {
      this.objectiveMarker.visible = true;
      this.objectiveMarker.position.set(op.x, this.nav.groundY(op.x, op.z) + 0.35, op.z);
      const rScale = (op.radius || 30) / 21;
      this.objRing.scale.set(rScale, 1, rScale);
      this.objRing.material.opacity = 0.45 + 0.2 * Math.sin(this.time * 2.5);
    } else this.objectiveMarker.visible = false;

    // Gaz zones
    for (let i = 0; i < this.gasMeshes.length; i++) {
      const gm = this.gasMeshes[i], z = sim.gasZones[i];
      if (!z || z.life <= 0) { gm.grp.visible = false; continue; }
      gm.grp.visible = true;
      const gy = this.nav.groundY(z.x, z.z);
      gm.grp.position.set(z.x, gy + z.r * 0.18, z.z);
      gm.sphere.scale.set(z.r, z.r * 0.62, z.r);
      gm.sphere.material.opacity = 0.09 * Math.min(1, z.life / 8);
      for (let s = 0; s < gm.sprites.length; s++) {
        const sp = gm.sprites[s];
        const ang = s * 1.256 + this.time * 0.25 + i;
        const rr = z.r * 0.45;
        sp.position.set(Math.cos(ang) * rr, Math.sin(timeHash(i, s)) * z.r * 0.12, Math.sin(ang) * rr);
        sp.scale.setScalar(z.r * 1.15);
      }
    }
    // Brouillard de gaz sur l'écran si Sacha est dans une zone (visibilité réduite)
    const inGas = sim.playerInGas && !sim.state.maskOn;
    if (this.levelN === 2 || inGas) {
      const targetD = inGas ? 0.021 : (this.levelN === 2 ? 0.0042 : 0.0022);
      this.scene.fog.density += (targetD - this.scene.fog.density) * Math.min(1, dt * 4);
    }

    // Feux
    for (let i = 0; i < this.fireMeshes.length; i++) {
      const fm = this.fireMeshes[i], f = sim.fires[i];
      if (!f || f.life <= 0) { fm.grp.visible = false; continue; }
      fm.grp.visible = true;
      fm.grp.position.set(f.x, this.nav.groundY(f.x, f.z), f.z);
      fm.l.intensity = 14 + Math.sin(this.time * 23 + i) * 5;
      for (let s = 0; s < fm.sprites.length; s++) {
        const sp = fm.sprites[s];
        const ph = (this.time * 1.8 + s * 0.33) % 1;
        sp.position.set(Math.sin(this.time * 9 + s) * 0.8, 1 + ph * f.r * 0.7, Math.cos(this.time * 7 + s) * 0.8);
        sp.scale.setScalar(f.r * (0.9 - ph * 0.5));
      }
    }

    // Projectiles en vol
    for (let i = 0; i < this.projMeshes.length; i++) {
      const m = this.projMeshes[i], p = sim.projectiles[i];
      if (!p || !p.alive) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(p.x, p.y, p.z);
      m.rotation.set(p.spin * 4, p.spin * 3, p.spin * 5);
      if (m.userData.pType !== p.type) {
        m.userData.pType = p.type;
        if (p.type === 'mortar') { m.geometry = _geoMortar; m.material = this._projMats.mortar; m.scale.setScalar(1.15); }
        else if (p.type === 'bottle') { m.geometry = _geoBottle; m.material = this._projMats.bottle; m.scale.setScalar(1); }
        else if (p.type === 'bin') { m.geometry = _geoBin; m.material = this._projMats.bin; m.scale.setScalar(1.3); }
        else { m.geometry = _geoStone; m.material = this._projMats.stone; m.scale.setScalar(1); }
      }
    }

    // Barricades
    for (let i = 0; i < this.barricadeVisuals.length; i++) {
      const v = this.barricadeVisuals[i], b = sim.barricades[i];
      if (!b || b.hp <= 0) { v.visible = false; continue; }
      v.visible = true;
      v.position.set(b.x, this.nav.groundY(b.x, b.z), b.z);
      v.rotation.y = b.yaw;
      v.scale.y = 0.5 + 0.5 * Math.max(0.2, b.hp / b.maxHp);
    }

    // Pickups
    for (let i = 0; i < this.pickupMeshes.length; i++) {
      const pm = this.pickupMeshes[i], pk = sim.pickups[i];
      if (!pk || pk.taken) { pm.grp.visible = false; continue; }
      pm.grp.visible = true;
      pm.grp.position.set(pk.x, this.nav.groundY(pk.x, pk.z) + 2.0 + Math.sin(this.time * 3 + i) * 0.25, pk.z);
      pm.grp.rotation.y = this.time + i;
      if (pk.kind === 'mask') { pm.box.material.color.setHex(0x333940); pm.ring.material.color.setHex(0xd8e84a); }
      else { pm.box.material.color.setHex(0xe8f4ff); pm.ring.material.color.setHex(0x62d8ff); }
    }

    // Impacts
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const im = this.impacts[i]; im.t += dt;
      im.sp.scale.setScalar(im.scale * (0.4 + im.t * 5));
      im.sp.material.opacity = Math.max(0, 0.95 - im.t * 2.6);
      if (im.t > 0.45) { this.scene.remove(im.sp); im.sp.material.dispose(); this.impacts.splice(i, 1); }
    }
  }
}

const _geoStone = new THREE.BoxGeometry(0.85, 0.65, 0.75);
const _geoMortar = new THREE.SphereGeometry(0.65, 10, 8);
const _geoBottle = new THREE.CylinderGeometry(0.22, 0.28, 1.3, 8);
const _geoBin = new THREE.CylinderGeometry(1.0, 0.85, 2.6, 10);

function timeHash(i, s) { return (Math.sin(i * 12.9898 + s * 78.233) * 43758.5453) % 1; }
