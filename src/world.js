import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { moveActorCollide, resolveWallCircle } from './collisions.js';

const GLSL_BUMP = `
  float gPuddle = 0.0;
  float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float vnoise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y); }
  vec3 bumpPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy) {
    vec3 vSigmaX = dFdx(surf_pos), vSigmaY = dFdy(surf_pos);
    vec3 R1 = cross(vSigmaY, surf_norm), R2 = cross(surf_norm, vSigmaX);
    float fDet = dot(vSigmaX, R1);
    vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
    return normalize(abs(fDet) * surf_norm - vGrad);
  }
`;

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

    this.hemi = new THREE.HemisphereLight(0xd8e6f8, 0x4e463c, 0.6);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d6, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 20; this.sun.shadow.camera.far = 420;
    const S = 55;
    this.sun.shadow.camera.left = -S; this.sun.shadow.camera.right = S;
    this.sun.shadow.camera.top = S; this.sun.shadow.camera.bottom = -S;
    this.sun.shadow.bias = -0.0002; this.sun.shadow.normalBias = 0.045;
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

    this._smokeTex = smokeTexture('rgba(228,230,222,0.98)', 'rgba(198,202,194,0)');
    this._fireTex = smokeTexture('rgba(255,190,60,0.95)', 'rgba(255,60,0,0)');
    this._buildEffectPools();
    this._buildObjectiveMarker();
    this._buildContactShadows();
  }

  async load() {
    const loader = new THREE.TextureLoader();
    const load = (n, srgb) => new Promise(res => loader.load('textures/' + n, t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8; res(t);
    }, undefined, () => res(new THREE.Texture())));
    const [stone, stoneN, plaster, plasterN, roof, roofN, roofSlate, pav, horiz, facades, routesRaw, hdri] = await Promise.all([
      load('pbr/stone_chailluz_diff.webp', true), load('pbr/stone_chailluz_nor.webp', false),
      load('pbr/plaster_clay_diff.webp', true), load('pbr/plaster_clay_nor.webp', false),
      load('pbr/slate_roof_diff.webp', true), load('pbr/slate_roof_nor.webp', false),
      load('pbr/slate_roof_diff.webp', true), load('pbr/cobble_diff.webp', true),
      load('horizon_bes.png', true),
      fetch('data/facades.json').then(r => r.json()).catch(() => ({ wins: [] })),
      fetch('data/routes.json').then(r => r.json()).catch(() => ({})),
      new Promise(res => new HDRLoader().load('textures/german_town_street_1k.hdr', t => res(t), undefined, () => res(null))),
    ]);
    this.routesData = Array.isArray(routesRaw) ? routesRaw : Object.keys(routesRaw).sort().map(k => routesRaw[k]);
    this.terrainUniforms.tPav.value = pav;
    this.envTex = null;
    if (hdri) {
      hdri.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envMap = pmrem.fromEquirectangular(hdri).texture;
      this.envTex = hdri;
      this.scene.environment = this.envMap;
      this.scene.environmentIntensity = 0.62;
      this.scene.background = new THREE.Color(0x9fb3c8);
      if (!this.hdriDome) {
        this.hdriDome = new THREE.Mesh(new THREE.SphereGeometry(2100, 48, 24), new THREE.MeshBasicMaterial({ map: hdri, side: THREE.BackSide, fog: false, depthWrite: false }));
        this.hdriDome.material.color.setScalar(0.86);
        this.hdriDome.renderOrder = -50; this.hdriDome.frustumCulled = false;
        this.scene.add(this.hdriDome);
      }
      this.scene.backgroundIntensity = 0.9;
      pmrem.dispose();
    }

    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 });
    terrainMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.terrainUniforms, this.cobbleUniforms || {});
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocalPos; varying float vUpY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalPos = position; vUpY = normalize(mat3(modelMatrix) * objectNormal).y;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D tPav, tPaveN; varying vec3 vLocalPos; varying float vUpY;
          float hash21p(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vnoisep(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash21p(i), hash21p(i+vec2(1,0)), f.x), mix(hash21p(i+vec2(0,1)), hash21p(i+vec2(1,1)), f.x), f.y); }
          float gPuddle = 0.0;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 pavT = texture2D(tPav, vLocalPos.xz * 0.52).rgb;
          float pn = vnoisep(vLocalPos.xz * 0.085) * 0.7 + vnoisep(vLocalPos.xz * 0.21) * 0.3;
          gPuddle = smoothstep(0.65, 0.75, pn) * step(0.6, vUpY);
          diffuseColor.rgb = pavT * vec3(0.94, 0.93, 0.92) * (0.86 + diffuseColor.rgb * 0.3) * (1.0 - 0.44 * gPuddle);
        `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.88, 0.08, gPuddle);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 mnP = texture2D(tPaveN, vLocalPos.xz * 0.52).xyz * 2.0 - 1.0;
          vec3 nWP = vec3(0.0, 1.0, 0.0) + vec3(mnP.x, 0.0, mnP.y) * (0.85 * (1.0 - gPuddle)) * step(0.5, vUpY);
          normal = normalize((viewMatrix * vec4(normalize(nWP), 0.0)).xyz);`);
    };

    const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x1d626b, roughness: 0.16, metalness: 0.05, clearcoat: 0.9 });
    waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.waterUniforms.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vWPos;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float w1 = sin(vWPos.x * 0.09 + uTime * 1.1) * cos(vWPos.z * 0.08 - uTime * 0.8);
          normal = normalize(normal + vec3(w1 * 0.08, w1 * 0.05, 0.0));`);
    };

    this.stoneUniforms = {
      tStoneP: { value: null }, tStonePN: { value: null },
      tPlasterP: { value: null }, tPlasterPN: { value: null },
      tPlasterGrey: { value: null }, tRoof: { value: roof }, tRoofSlate: { value: roofSlate }, tRoofN: { value: roofN },
    };
    const makeStone = (stoneOnly) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0 });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, this.stoneUniforms, { uStoneOnly: { value: stoneOnly ? 1.0 : 0.0 } });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos; varying vec3 vTriN;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vTriN = normalize(mat3(modelMatrix) * objectNormal);');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform sampler2D tStoneP, tStonePN, tPlasterP, tPlasterPN, tPlasterGrey, tRoof, tRoofSlate, tRoofN;
            uniform float uStoneOnly; varying vec3 vTriPos; varying vec3 vTriN;
            float bVarW = 0.0;`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 nW = normalize(vTriN);
            float wallM = 1.0 - smoothstep(0.48, 0.7, clamp(nW.y, 0.0, 1.0));
            float wx = smoothstep(0.38, 0.62, abs(nW.x) / max(0.001, abs(nW.x) + abs(nW.z)));
            vec2 wuv = mix(vTriPos.xy, vTriPos.zy, wx) * 0.36;
            float bVar = fract(sin(dot(floor(vTriPos.xz / 36.0), vec2(12.9898, 78.233))) * 43758.5453);
            bVarW = bVar;
            vec3 stoneC = texture2D(tStoneP, wuv).rgb * vec3(1.10, 1.03, 0.92);
            vec3 plasA = texture2D(tPlasterP, wuv * 0.72).rgb * vec3(1.08, 1.02, 0.90);
            vec3 plasB = texture2D(tPlasterGrey, wuv * 0.72).rgb * vec3(1.22, 1.17, 1.07);
            // 46 % pierre de Chailluz nue, 34 % enduit patiné chaud, 20 % enduit gris clair — façades bisontines variées
            vec3 wallCol = stoneC;
            if (uStoneOnly < 0.5) {
              wallCol = bVar < 0.46 ? stoneC : (bVar < 0.80 ? mix(stoneC * 0.55, plasA, 0.45) : mix(stoneC * 0.55, plasB, 0.45));
            }
            float vLum = dot(diffuseColor.rgb, vec3(0.333));
            wallCol *= (0.86 + 0.28 * clamp(vLum, 0.0, 1.2));
            // Toitures ardoise/gris bisontin (pas de tuile orange générique) + teinte chaude pour 1 toit sur 5
            vec2 ruv = vTriPos.xz * 0.42;
            vec3 r1 = texture2D(tRoofSlate, ruv).rgb;
            vec3 r2 = texture2D(tRoof, ruv).rgb * vec3(1.14, 1.02, 0.94);
            vec3 roofCol = mix(r1, r2, step(0.78, bVar));
            diffuseColor.rgb = mix(roofCol, wallCol, wallM);`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            float wxN = smoothstep(0.38, 0.62, abs(normal.x) / max(0.001, abs(normal.x) + abs(normal.z)));
            vec2 wuvN = mix(vTriPos.xy, vTriPos.zy, wxN) * 0.36;
            vec3 mnS = texture2D(tStonePN, wuvN).xyz * 2.0 - 1.0;
            vec3 mnP = texture2D(tPlasterPN, wuvN * 0.72).xyz * 2.0 - 1.0;
            vec3 mnW = mix(mnS, mnP, step(0.62, bVarW));
            vec3 mnR = texture2D(tRoofN, vTriPos.xz * 0.42).xyz * 2.0 - 1.0;
            vec3 tangWall = mix(vec3(mnW.x, mnW.y, 0.0), vec3(0.0, mnW.y, mnW.x), wxN);
            vec3 tangPert = mix(vec3(mnR.x, 0.0, mnR.y), tangWall, wallM);
            normal = normalize(normal + (viewMatrix * vec4(tangPert, 0.0)).xyz * 0.48);`);
      };
      return m;
    };

    const [cobD, cobN, stD, stN, plD, plN, plGD] = await Promise.all([
      load('pbr/cobble_diff.webp', true), load('pbr/cobble_nor.webp', false),
      load('pbr/stone_chailluz_diff.webp', true), load('pbr/stone_chailluz_nor.webp', false),
      load('pbr/plaster_clay_diff.webp', true), load('pbr/plaster_clay_nor.webp', false),
      load('pbr/plaster_grey_diff.webp', true),
    ]);
    for (const t of [cobD, cobN, stD, stN, plD, plN, plGD]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; }
    cobD.minFilter = cobN.minFilter = stD.minFilter = stN.minFilter = plD.minFilter = plN.minFilter = THREE.LinearMipmapLinearFilter;
    this.terrainUniforms.tPav.value = cobD; this.terrainUniforms.tPaveN = { value: cobN };
    this.cobbleUniforms = { tPav: { value: cobD }, tPaveN: { value: cobN } };
    if (this.stoneUniforms) { this.stoneUniforms.tStoneP.value = stD; this.stoneUniforms.tStonePN.value = stN; this.stoneUniforms.tPlasterP.value = plD; this.stoneUniforms.tPlasterPN.value = plN; this.stoneUniforms.tPlasterGrey.value = plGD; }
    const stoneMat = makeStone(false), bridgeMat = makeStone(true);
    horiz.wrapS = THREE.RepeatWrapping; horiz.wrapT = THREE.ClampToEdgeWrapping;
    this.horizonRing = new THREE.Mesh(new THREE.CylinderGeometry(4600, 4600, 920, 96, 1, true),
      new THREE.MeshBasicMaterial({ map: horiz, transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, opacity: 0.65 }));
    this.horizonRing.position.set(0, 185, 0); this.horizonRing.renderOrder = -5;
    this.scene.add(this.horizonRing);

    const gltf = await new Promise((res, rej) => new GLTFLoader().load('model/boucle_besancon.glb', res, undefined, rej));
    try {
      const kitGltf = await new Promise((res, rej) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('models/city/city_kit.glb', res, undefined, rej));
      this.kitScene = kitGltf.scene || kitGltf.scenes[0];
      console.info('[world] city_kit.glb chargé:', this.kitScene.children.map(c => c.name).join(','));
    } catch (e) {
      console.warn('[world] city_kit.glb indisponible, repli procédural:', e);
      this.kitScene = null;
    }
    // Vrais modèles de voitures PBR (textures WebP, vernis carrosserie, jantes alu, vitres teintées)
    this.pbrCars = {};
    try {
      const carLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const carSpecs = [
        ['sedan', 'models/cars/car_sedan.glb', 4.55],
        ['suv', 'models/cars/car_suv.glb', 4.65],
        ['van', 'models/cars/car_van.glb', 4.95],
        ['police', 'models/cars/car_police.glb', 4.8],
      ];
      await Promise.all(carSpecs.map(async ([key, url, len]) => {
        try {
          const g = await new Promise((res, rej) => carLoader.load(url, res, undefined, rej));
          const root = (g.scenes && g.scenes[0]) || g.scene;
          const parts = this._pbrCarParts(root, len);
          if (parts && parts.length) this.pbrCars[key] = parts;
        } catch (e) { console.warn('[world] voiture PBR indisponible:', key, e); }
      }));
      console.info('[world] voitures PBR prêtes:', Object.keys(this.pbrCars).join(','));
    } catch (e) { console.warn('[world] erreur chargement voitures PBR:', e); }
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
    this._initBridgeSurface();

    this._buildWindowsAndAwnings(facades);
    this._buildStreetProps();
    this.propCircles = [];
    for (const [bx, bz] of (this.binSpots || [])) this.propCircles.push({ x: bx, z: bz, r: 0.31 });
    this._buildParkedCars();
    this._loadConcreteBarriers();
    this._buildIncidentMarker();
    this._buildPrefectureGrille();
    this._buildPalmTrees();
    return this;
  }

  // Récupère les primitives d'un modèle Blender du kit avec leurs matrices locales (inclut KHR_mesh_quantization)
  _kitParts(name) {
    if (!this.kitScene) return null;
    const root = this.kitScene.getObjectByName(name);
    if (!root) return null;
    this.kitScene.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const parts = [];
    this._kitMatCache = this._kitMatCache || new Map();
    root.traverse((m) => {
      if (!m.isMesh) return;
      const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      const nm = (m.material && m.material.name) || '';
      let mat = m.material;
      if (/^Sign/.test(nm) || /Glass/i.test(nm)) {
        if (!this._kitMatCache.has(nm)) {
          const c = mat.clone();
          c.side = THREE.DoubleSide;
          if (/Glass/i.test(nm)) { c.depthWrite = false; }
          if (/^Sign/.test(nm)) { c.roughness = 0.55; c.metalness = 0.05; }
          this._kitMatCache.set(nm, c);
        }
        mat = this._kitMatCache.get(nm);
      }
      parts.push({ geo: m.geometry, mat, rel, isPaint: nm === 'CarPaintWhite' });
    });
    return parts.length ? parts : null;
  }

  _instParts(parts, mats, paintColors) {
    if (!parts || !mats.length) return [];
    const out = [];
    const tmp = new THREE.Matrix4();
    for (const p of parts) {
      const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length);
      for (let i = 0; i < mats.length; i++) {
        tmp.multiplyMatrices(mats[i], p.rel);
        im.setMatrixAt(i, tmp);
        if (paintColors && p.isPaint) im.setColorAt(i, paintColors[i]);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = !/^Sign/.test(p.mat.name || '');
      im.receiveShadow = true;
      this.scene.add(im);
      out.push(im);
    }
    return out;
  }

  _buildWindowsAndAwnings(facades) {
    this.cityRoot.updateMatrixWorld(true);
    // 1) Construire un index spatial (buckets de 12 m) des triangles des bâtiments du GLB pour des raycasts rapides (~100 ms)
    const batMeshes = [];
    this.cityRoot.traverse(o => { if (o.isMesh && findGroupName(o) === 'Batiments') batMeshes.push(o); });
    const B = 12;
    const buckets = new Map();
    const tris = [];
    let triCountTotal = 0;
    for (const mesh of batMeshes) {
      mesh.updateWorldMatrix(true, false);
      const mat = mesh.matrixWorld;
      const pos = mesh.geometry.attributes.position;
      const idx = mesh.geometry.index;
      const tc = idx ? idx.count / 3 : pos.count / 3;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let t = 0; t < tc; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(mat);
        b.fromBufferAttribute(pos, i1).applyMatrix4(mat);
        c.fromBufferAttribute(pos, i2).applyMatrix4(mat);
        const base = tris.length / 9;
        tris.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        const minX = Math.floor(Math.min(a.x, b.x, c.x) / B), maxX = Math.floor(Math.max(a.x, b.x, c.x) / B);
        const minZ = Math.floor(Math.min(a.z, b.z, c.z) / B), maxZ = Math.floor(Math.max(a.z, b.z, c.z) / B);
        for (let gx = minX; gx <= maxX; gx++) {
          for (let gz = minZ; gz <= maxZ; gz++) {
            const key = gx + ',' + gz;
            let arr = buckets.get(key);
            if (!arr) { arr = []; buckets.set(key, arr); }
            arr.push(base);
          }
        }
        triCountTotal++;
      }
    }

    // Möller–Trumbore (face non culled -> premier impact depuis la rue)
    const castRay = (ox, oy, oz, dx, dy, dz, maxDist) => {
      const cand = new Set();
      if (Math.abs(dy) > 0.9) {
        const gx = Math.floor(ox / B), gz = Math.floor(oz / B);
        for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
          const arr = buckets.get((gx + ix) + ',' + (gz + iz));
          if (arr) for (const i of arr) cand.add(i);
        }
      } else {
        const steps = Math.ceil(maxDist / 4);
        for (let s = 0; s <= steps; s++) {
          const t = (s / steps) * maxDist;
          const gx = Math.floor((ox + dx * t) / B), gz = Math.floor((oz + dz * t) / B);
          for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
            const arr = buckets.get((gx + ix) + ',' + (gz + iz));
            if (arr) for (const i of arr) cand.add(i);
          }
        }
      }
      let bestT = maxDist, hit = null;
      for (const base of cand) {
        const k = base * 9;
        const ax = tris[k], ay = tris[k + 1], az = tris[k + 2];
        const e1x = tris[k + 3] - ax, e1y = tris[k + 4] - ay, e1z = tris[k + 5] - az;
        const e2x = tris[k + 6] - ax, e2y = tris[k + 7] - ay, e2z = tris[k + 8] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-6) continue;
        const inv = 1 / det;
        const tx = ox - ax, ty = oy - ay, tz = oz - az;
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < -1e-4 || u > 1.0001) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < -1e-4 || u + v > 1.0001) continue;
        const tHit = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (tHit > 0.06 && tHit < bestT) {
          bestT = tHit;
          hit = { x: ox + dx * tHit, y: oy + dy * tHit, z: oz + dz * tHit };
        }
      }
      return hit;
    };

    this._wallBuckets = buckets; this._wallTrisF32 = new Float32Array(tris); this._wallB = B;
    this._wallStamp = new Uint32Array(tris.length / 9); this._wallQueryId = 0;

    // 2) Parcourir les rues des 5 niveaux et détecter les façades face à la chaussée
    const routes = this.routesData || [];
    const facSpots = [];
    const seen = new Set();
    for (const lv of routes) {
      const path = (lv && lv.path) || [];
      for (let k = 0; k < path.length - 1; k++) {
        const [x0, z0] = path[k], [x1, z1] = path[k + 1];
        const segLen = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.max(1, Math.ceil(segLen / 2.2));
        const tx = (x1 - x0) / (segLen || 1), tz = (z1 - z0) / (segLen || 1);
        for (let s = 0; s < steps; s++) {
          const u = s / steps;
          const px = x0 + (x1 - x0) * u, pz = z0 + (z1 - z0) * u;
          if (!this.nav.isWalkable(px, pz, false)) continue;
          const gy = this.nav.groundY(px, pz);
          for (const side of [-1, 1]) {
            const nx = -tz * side, nz = tx * side;
            const hit = castRay(px, gy + 1.35, pz, nx, 0, nz, 15);
            if (!hit) continue;
            // Normale côté rue (du mur vers le point de rue)
            const vx = px - hit.x, vz = pz - hit.z, vl = Math.hypot(vx, vz) || 1;
            const fx = vx / vl, fz = vz / vl;
            const gx = Math.floor(hit.x / 2.8), gz = Math.floor(hit.z / 2.8), go = Math.round(Math.atan2(fx, fz) / 0.6);
            const key = gx + ':' + gz + ':' + go;
            if (seen.has(key)) continue;
            seen.add(key);
            facSpots.push({ hx: hit.x, hz: hit.z, fx, fz });
          }
        }
      }
    }
    this._wallSpots = facSpots;

    // 3) Construire portes, fenêtres RDC, étages, cadres et appuis de fenêtre en InstancedMesh
    const frameMatrices = [], glassMatrices = [], frameWideMatrices = [], doorMatrices = [], doorCol = [], appuiMatrices = [];
    const d = new THREE.Object3D();
    const pushPlane = (arr, x, y, z, yaw, sx, sy) => {
      d.position.set(x, y, z); d.rotation.set(0, yaw, 0); d.scale.set(sx, sy, 1); d.updateMatrix(); arr.push(d.matrix.clone());
    };
    const doorPalette = [0x2d2823, 0x23332d, 0x232c3b, 0x3c2b24, 0x1f2428].map(c => new THREE.Color(c));
    for (let i = 0; i < facSpots.length; i++) {
      const s = facSpots[i];
      const yaw = Math.atan2(s.fx, s.fz);
      const wx = s.hx + s.fx * 0.05, wz = s.hz + s.fz * 0.05;
      const gy = this.nav.groundY(s.hx + s.fx * 0.7, s.hz + s.fz * 0.7);
      // Hauteur du toit au-dessus de l'immeuble (rayon vertical depuis 0.6m à l'intérieur du mur)
      const topHit = castRay(s.hx - s.fx * 0.6, gy + 42, s.hz - s.fz * 0.6, 0, -1, 0, 46);
      const roofH = topHit ? Math.max(0, topHit.y - gy) : 16;
      // Sol local à l'emplacement de la porte (prendre la plus basse altitude devant la façade pour ne pas enterrer la porte)
      const gyDoor = Math.min(gy, this.nav.groundY(s.hx + s.fx * 1.3, s.hz + s.fz * 1.3));

      if (i % 3 === 0) {
        // Porte de 2.2 m de haut + cadre de pierre claire 1.28 x 2.32
        pushPlane(frameWideMatrices, wx, gyDoor + 1.16, wz, yaw, 1.28, 2.32);
        pushPlane(doorMatrices, wx + s.fx * 0.025, gyDoor + 1.1, wz + s.fz * 0.025, yaw, 1.04, 2.2);
        doorCol.push(doorPalette[i % doorPalette.length]);
      } else {
        // Devanture commerçante bisontine en volume avec enseigne lisible (remplace la fenêtre RDC plane) tous les 6 emplacements
        const shopName = (i % 12 === 1) ? 'DevantureBakery' : (i % 12 === 5) ? 'DevantureCafe' : (i % 12 === 9) ? 'DevantureLibrairie' : null;
        if (shopName && this._kitParts(shopName)) {
          (this._devMatGroups || (this._devMatGroups = {}))[shopName] = (this._devMatGroups[shopName] || []);
          d.position.set(s.hx + s.fx * 0.03, gyDoor, s.hz + s.fz * 0.03);
          d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
          this._devMatGroups[shopName].push(d.matrix.clone());
        } else {
          pushPlane(frameMatrices, wx, gyDoor + 1.58, wz, yaw, 1.56, 1.78);
          pushPlane(glassMatrices, wx + s.fx * 0.065, gyDoor + 1.58, wz + s.fz * 0.065, yaw, 1.30, 1.52);
        }
      }
      const levels = [[4.6, 6.6], [7.6, 9.6], [10.6, 12.6]];
      const balcArr = (this._balconMats || (this._balconMats = []));
      const gcArr = (this._gcMats || (this._gcMats = []));
      for (const [fy, needH] of levels) {
        if (roofH < needH) continue;
        pushPlane(frameMatrices, wx, gy + fy, wz, yaw, 1.54, 2.12);
        pushPlane(glassMatrices, wx + s.fx * 0.065, gy + fy, wz + s.fz * 0.065, yaw, 1.30, 1.86);
        // Appui de fenêtre en pierre claire
        d.position.set(wx + s.fx * 0.06, gy + fy - 0.96, wz + s.fz * 0.06);
        d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
        appuiMatrices.push(d.matrix.clone());
        // Balcons filants en pierre blonde avec rambarde fer forgé (1 colonne sur 4) ou garde-corps de fenêtre
        if (i % 4 === 0) {
          d.position.set(s.hx + s.fx * 0.02, gy + fy - 1.06, s.hz + s.fz * 0.02);
          d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
          balcArr.push(d.matrix.clone());
        } else if (i % 4 === 2) {
          d.position.set(s.hx + s.fx * 0.015, gy + fy - 0.95, s.hz + s.fz * 0.015);
          d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
          gcArr.push(d.matrix.clone());
        }
      }
      if (i % 6 === 0) {
        const pcArr = (this._porteMats || (this._porteMats = []));
        d.position.set(s.hx + s.fx * 0.035, gyDoor, s.hz + s.fz * 0.035);
        d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
        pcArr.push(d.matrix.clone());
      }
    }

    const unitPlane = new THREE.PlaneGeometry(1, 1);
    const makeInst = (mats, mat, colors, geo) => {
      if (!mats.length) return;
      const im = new THREE.InstancedMesh(geo || unitPlane, mat, mats.length);
      for (let i = 0; i < mats.length; i++) { im.setMatrixAt(i, mats[i]); if (colors) im.setColorAt(i, colors[i]); }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = false; im.receiveShadow = true;
      this.scene.add(im);
    };
    const stoneFrameMat = new THREE.MeshStandardMaterial({ color: 0xc9bda6, roughness: 0.86 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x8199ab, roughness: 0.06, metalness: 0.92, envMapIntensity: 1.3 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    makeInst(frameWideMatrices, stoneFrameMat);
    makeInst(doorMatrices, doorMat, doorCol);
    makeInst(frameMatrices, stoneFrameMat, null, new THREE.BoxGeometry(1, 1, 0.075));
    makeInst(glassMatrices, glassMat);
    // Croisées de fenêtres : meneau vertical + traverse horizontale en bois peint clair
    const mullionMatrices = [];
    const d2 = new THREE.Object3D(), posM = new THREE.Vector3(), quatM = new THREE.Quaternion(), sclM = new THREE.Vector3();
    for (const gm of glassMatrices) {
      gm.decompose(posM, quatM, sclM);
      d2.position.copy(posM).add(new THREE.Vector3(0, 0, 0.065).applyQuaternion(quatM));
      d2.quaternion.copy(quatM);
      d2.scale.set(0.045, sclM.y, 1); d2.updateMatrix(); mullionMatrices.push(d2.matrix.clone());
      d2.scale.set(sclM.x, 0.04, 1); d2.position.y -= sclM.y * 0.14; d2.updateMatrix(); mullionMatrices.push(d2.matrix.clone());
    }
    const imMul = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.028), new THREE.MeshStandardMaterial({ color: 0xeae4d8, roughness: 0.62 }), mullionMatrices.length);
    for (let i = 0; i < mullionMatrices.length; i++) imMul.setMatrixAt(i, mullionMatrices[i]);
    imMul.instanceMatrix.needsUpdate = true; imMul.receiveShadow = true;
    this.scene.add(imMul);
    if (appuiMatrices.length) {
      const imA = new THREE.InstancedMesh(new THREE.BoxGeometry(1.36, 0.09, 0.12), stoneFrameMat, appuiMatrices.length);
      for (let i = 0; i < appuiMatrices.length; i++) imA.setMatrixAt(i, appuiMatrices[i]);
      imA.instanceMatrix.needsUpdate = true;
      this.scene.add(imA);
    }
    console.info('[world] façades sur murs 3D:', facSpots.length, 'portes:', doorMatrices.length, 'fenêtres:', glassMatrices.length);
    if (this.kitScene) {
      for (const nm of ['DevantureBakery', 'DevantureCafe', 'DevantureLibrairie']) {
        const arr = (this._devMatGroups || {})[nm];
        if (arr && arr.length) this._instParts(this._kitParts(nm), arr);
      }
      if (this._balconMats && this._balconMats.length) this._instParts(this._kitParts('BalconFilant'), this._balconMats);
      if (this._gcMats && this._gcMats.length) this._instParts(this._kitParts('GardeCorps'), this._gcMats);
      if (this._porteMats && this._porteMats.length) this._instParts(this._kitParts('PorteCochere'), this._porteMats);
      console.info('[world] relief façade 3D:', 'balcons', (this._balconMats || []).length, 'garde-corps', (this._gcMats || []).length, 'portes cochères', (this._porteMats || []).length);
    }
  }


  _buildStreetProps() {
    // Réverbères bisontins de 4.4 m et poubelles de 0.95 m posés sur les bords de trottoirs le long des rues
    const wallSpots = this._wallSpots || [];
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x24382d, roughness: 0.55, metalness: 0.35 });
    const globeMat = new THREE.MeshStandardMaterial({ color: 0xfff2dc, emissive: 0xffd694, emissiveIntensity: 0.95, roughness: 0.3 });
    const lampSpots = [];
    for (let i = 0; i < wallSpots.length; i += 9) {
      const s = wallSpots[i];
      const lx = s.hx + s.fx * 1.05, lz = s.hz + s.fz * 1.05;
      if (!this.nav.isWalkable(lx, lz, false)) continue;
      lampSpots.push([lx, lz]);
      if (lampSpots.length >= 420) break;
    }
    const d = new THREE.Object3D();
    const lampParts = this._kitParts('Prop_StreetLamp');
    if (lampParts) {
      const mats = lampSpots.map(([lx, lz]) => {
        d.position.set(lx, this.nav.groundY(lx, lz), lz);
        d.rotation.set(0, Math.PI * 0.5, 0); d.scale.set(1, 1, 1); d.updateMatrix();
        return d.matrix.clone();
      });
      this._instParts(lampParts, mats);
    } else {
      const n = Math.max(1, lampSpots.length);
      const imPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.068, 4.4, 8), poleMat, n);
      const imBase = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.14, 0.7, 8), poleMat, n);
      const imGlobe = new THREE.InstancedMesh(new THREE.SphereGeometry(0.19, 10, 8), globeMat, n);
      for (let i = 0; i < n; i++) {
        const [lx, lz] = lampSpots[i] || [0, -500], gy = lampSpots[i] ? this.nav.groundY(lx, lz) : -500;
        d.position.set(lx, gy + 2.2, lz); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); imPole.setMatrixAt(i, d.matrix);
        d.position.set(lx, gy + 0.35, lz); d.updateMatrix(); imBase.setMatrixAt(i, d.matrix);
        d.position.set(lx, gy + 4.48, lz); d.updateMatrix(); imGlobe.setMatrixAt(i, d.matrix);
      }
      imPole.instanceMatrix.needsUpdate = true; imBase.instanceMatrix.needsUpdate = true; imGlobe.instanceMatrix.needsUpdate = true;
      this.scene.add(imPole); this.scene.add(imBase); this.scene.add(imGlobe);
    }

    this.binSpots = [];
    for (let i = 3; i < wallSpots.length; i += 6) {
      const s = wallSpots[i];
      const bx = s.hx + s.fx * 0.62, bz = s.hz + s.fz * 0.62;
      if (!this.nav.isWalkable(bx, bz, false)) continue;
      this.binSpots.push([bx, bz]);
      if (this.binSpots.length >= 260) break;
    }
    const binParts = this._kitParts('CorbeilleFR');
    if (binParts && this.binSpots.length) {
      const mats = this.binSpots.map(([bx, bz]) => {
        d.position.set(bx, this.nav.groundY(bx, bz), bz);
        d.rotation.set(0, Math.PI, 0); d.scale.set(1, 1, 1); d.updateMatrix();
        return d.matrix.clone();
      });
      this._instParts(binParts, mats);
    } else {
      const binGeo = new THREE.CylinderGeometry(0.31, 0.27, 0.92, 10);
      const lidGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.06, 10);
      const binMat = new THREE.MeshStandardMaterial({ color: 0x2d5238, roughness: 0.55, metalness: 0.25 });
      const bn = Math.max(1, this.binSpots.length);
      const imBin = new THREE.InstancedMesh(binGeo, binMat, bn);
      const imLid = new THREE.InstancedMesh(lidGeo, new THREE.MeshStandardMaterial({ color: 0x1f3a28, roughness: 0.6 }), bn);
      for (let i = 0; i < bn; i++) {
        const [bx, bz] = this.binSpots[i] || [0, -500];
        const gy = this.binSpots[i] ? this.nav.groundY(bx, bz) : -500;
        d.position.set(bx, gy + 0.46, bz); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); imBin.setMatrixAt(i, d.matrix);
        d.position.set(bx, gy + 0.95, bz); d.updateMatrix(); imLid.setMatrixAt(i, d.matrix);
      }
      imBin.instanceMatrix.needsUpdate = true; imLid.instanceMatrix.needsUpdate = true;
      this.scene.add(imBin); this.scene.add(imLid);
    }
    // Bancs urbains lattes bois + fonte noir à 0.98 m du mur, orientés vers la rue
    const benchParts = this._kitParts('BancBisontin');
    if (benchParts) {
      const bMats = [];
      for (let i = 7; i < wallSpots.length && bMats.length < 120; i += 13) {
        const s = wallSpots[i];
        const bx = s.hx + s.fx * 1.02, bz = s.hz + s.fz * 1.02;
        if (!this.nav.isWalkable(bx, bz, false)) continue;
        // éviter de chevaucher corbeilles ou poteaux trop proches
        if (this.binSpots.some(([px, pz]) => Math.hypot(px - bx, pz - bz) < 1.4)) continue;
        d.position.set(bx, this.nav.groundY(bx, bz), bz);
        d.rotation.set(0, Math.atan2(s.fx, s.fz), 0); d.scale.set(1, 1, 1); d.updateMatrix();
        bMats.push(d.matrix.clone());
      }
      this._instParts(benchParts, bMats);
    }
  }


  _buildPrefectureGrille() {
    // Grille monumentale de la Préfecture à (-407.5, 258) : hauteur 3.3 m, ouverture 12 m encadrée de piliers
    const gx = -407.5, gz = 258, gy = this.nav.groundY(gx, gz);
    const g = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.45, metalness: 0.7 });
    const stone = new THREE.MeshStandardMaterial({ color: 0xc5bba8, roughness: 0.85 });
    const W = 26;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, 0.44, 0.38), stone);
    plinth.position.set(0, 0.03, 0); g.add(plinth);
    const barGeo = new THREE.CylinderGeometry(0.032, 0.032, 3.25, 6);
    const nBars = Math.floor(W / 0.18);
    const bars = new THREE.InstancedMesh(barGeo, iron, nBars);
    const d = new THREE.Object3D();
    let k = 0;
    for (let x = -W / 2; x < W / 2; x += 0.18) {
      d.position.set(x, 1.55, 0); d.rotation.set(0, 0, 0); d.updateMatrix();
      bars.setMatrixAt(k++, d.matrix);
    }
    bars.count = k;
    bars.instanceMatrix.needsUpdate = true;
    g.add(bars);
    for (const y of [0.25, 1.7, 3.05]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.07, 0.08), iron);
      rail.position.set(0, y, 0); g.add(rail);
    }
    for (const x of [-13.4, -6, 6, 13.4]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.0, 4.0, 1.0), stone);
      p.position.set(x, 2.0, 0); p.castShadow = true; g.add(p);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.2, 1.18), stone);
      cap.position.set(x, 4.1, 0); g.add(cap);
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
      const sm = new THREE.MeshBasicMaterial({ color: 0xc4c8be, transparent: true, opacity: 0.05, depthWrite: false });
      const sphere = new THREE.Mesh(sphereGeo, sm);
      sphere.scale.set(1, 0.62, 1);
      sphere.visible = false; // pas de dôme géométrique lisse : uniquement la fumée texturée
      grp.add(sphere);
      const sprites = [];
      for (let s = 0; s < 10; s++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._smokeTex, color: 0xb7bcb2, transparent: true, opacity: 0.75, depthWrite: false }));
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
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.2), new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.65 }));
      grp.add(box);
      const ringGeo = new THREE.RingGeometry(0.32, 0.38, 24); ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf0e2b0, side: THREE.DoubleSide, transparent: true, opacity: 0.42, depthWrite: false }));
      ring.position.y = -0.14; grp.add(ring);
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
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.2, 0.16), b === 1 ? red : wood);
        plank.position.set(0, 0.3 + b * 0.29, 0); plank.castShadow = true; g.add(plank);
      }
      for (const x of [-1.15, 1.15]) {
        const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.92, 8), green);
        bin.position.set(x, 0.46, -0.16); g.add(bin);
      }
      for (const x of [-0.95, 0.95]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), wood);
        leg.position.set(x, 0.5, 0.05); g.add(leg);
      }
      g.visible = false; this.barricadeGroup.add(g); this.barricadeVisuals.push(g);
    }

    // Effets d'impact ponctuels (explosions étincelles flash)
    this.impacts = [];
  }

  _buildObjectiveMarker() {
    const g = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(13.4, 14.0, 64); ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf2e34a, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
    this.objRing = new THREE.Mesh(ringGeo, ringMat); ringGeo && (ringMat.polygonOffset = false); g.add(this.objRing);
    this.objRing.position.y = 0.08;
    const innerGeo = new THREE.RingGeometry(0.8, 1.05, 32); innerGeo.rotateX(-Math.PI / 2);
    this.objInner = new THREE.Mesh(innerGeo, new THREE.MeshBasicMaterial({ color: 0xf2e34a, transparent: true, opacity: 0.55, depthWrite: false }));
    this.objInner.position.y = 0.1; g.add(this.objInner);
    this.objectiveMarker = g;
    this.scene.add(g);
    // Anneaux de mobilisation verte (points de ralliement des groupes de riverains)
    this.rallyGroup = new THREE.Group();
    this.rallyRings = [];
    for (let i = 0; i < 3; i++) {
      const rg = new THREE.Group();
      const rr = new THREE.Mesh(new THREE.RingGeometry(6.7, 7.4, 56).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x6ff05a, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false }));
      rr.position.y = 0.08; rg.add(rr);
      const rc = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.35, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xa8ff8e, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
      rc.position.y = 0.09; rg.add(rc);
      rg.visible = false;
      this.rallyGroup.add(rg);
      this.rallyRings.push(rg);
    }
    this.scene.add(this.rallyGroup);
  }

  spawnImpact(x, y, z, color = 0xffb85a, scale = 6) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._fireTex, color, transparent: true, opacity: 0.95, depthWrite: false }));
    sp.position.set(x, y, z); sp.scale.setScalar(scale * 0.4);
    this.scene.add(sp);
    this.impacts.push({ sp, t: 0, scale });
  }


  // Collisions publiques au metre pres
  resolveActor(x, z, r = 0.33, yFoot) { return resolveWallCircle(this, x, z, r, yFoot); }
  moveActor(x, z, dx, dz, r = 0.33) { return moveActorCollide(this, this.nav, x, z, dx, dz, r); }

  _buildIncidentMarker() {
    const grp = new THREE.Group();
    this.incBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.55, 34, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffb52e, transparent: true, opacity: 0.24, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.incBeam.position.y = 17; grp.add(this.incBeam);
    this.incRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 64),
      new THREE.MeshBasicMaterial({ color: 0xffc138, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
    this.incRing.rotation.x = -Math.PI / 2; this.incRing.position.y = 0.06; grp.add(this.incRing);
    grp.visible = false;
    this.scene.add(grp);
    this.incidentMarker = grp;
  }

  _pbrCarParts(root, targetLen) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const sz = box.getSize(new THREE.Vector3());
    const ctr = box.getCenter(new THREE.Vector3());
    const longAxisIsZ = sz.z >= sz.x;
    const maxDim = longAxisIsZ ? sz.z : sz.x;
    if (!maxDim || maxDim < 0.1) return null;
    const s = targetLen / maxDim;
    const norm = new THREE.Matrix4()
      .multiply(new THREE.Matrix4().makeScale(s, s, s))
      .multiply(new THREE.Matrix4().makeRotationY(longAxisIsZ ? Math.PI / 2 : 0))
      .multiply(new THREE.Matrix4().makeTranslation(-ctr.x, -box.min.y, -ctr.z));
    const parts = [];
    const matCache = new Map();
    root.traverse(m => {
      if (!m.isMesh) return;
      let mat = m.material;
      if (Array.isArray(mat)) mat = mat[0];
      if (!mat) return;
      const isPaint = /car_paint|carbodypaint/i.test(mat.name || '');
      const isGlass = /glass|window/i.test(mat.name || '') || (mat.transmission && mat.transmission > 0);
      if (!matCache.has(mat.uuid)) {
        let c = mat.clone();
        if (isGlass) {
          c.transmission = 0; c.transparent = false; c.opacity = 1;
          c.color.set(0x0b1018); c.roughness = 0.05; c.metalness = 0.9; c.envMapIntensity = 1.6;
        } else if (isPaint) {
          c = new THREE.MeshPhysicalMaterial({
            name: mat.name, map: c.map || null, color: (c.color ? c.color.clone() : new THREE.Color(0xffffff)),
            metalness: 0.45, roughness: 0.28, clearcoat: 0.85, clearcoatRoughness: 0.14, envMapIntensity: 1.35,
          });
        } else {
          c.envMapIntensity = 1.15;
          if (c.roughness !== undefined) c.roughness = Math.min(c.roughness, 0.45);
        }
        matCache.set(mat.uuid, c);
      }
      parts.push({ geo: m.geometry, mat: matCache.get(mat.uuid), rel: new THREE.Matrix4().multiplyMatrices(norm, m.matrixWorld), isPaint });
    });
    return parts.length ? parts : null;
  }

  _placePbrCars(spots, d) {
    if (!this.pbrCars || Object.keys(this.pbrCars).length === 0) return false;
    const chosen = spots.slice(0, 40);
    const order = ['sedan', 'suv', 'van', 'sedan', 'suv', 'sedan', 'van', 'suv'];
    const palette = [0xd4d7dc, 0x8c9198, 0x2c313a, 0x1c1e22, 0x223752, 0x4d5e74, 0x582326, 0xe8e4da, 0x6d747e, 0x3c485a]
      .map(h => new THREE.Color(h));
    const byKind = {};
    this.carObstacles = [];
    chosen.forEach((sp, i) => {
      let kind = order[i % order.length];
      if (!this.pbrCars[kind]) kind = Object.keys(this.pbrCars)[0];
      byKind[kind] = byKind[kind] || { parts: this.pbrCars[kind], mats: [], colors: [] };
      const gy = this.nav.groundY(sp.x, sp.z);
      d.position.set(sp.x, gy, sp.z); d.rotation.set(0, sp.ang, 0); d.scale.set(1, 1, 1); d.updateMatrix();
      byKind[kind].mats.push(d.matrix.clone());
      byKind[kind].colors.push(palette[(i * 7 + (kind === 'van' ? 0 : 3)) % palette.length]);
      const isVan = kind === 'van';
      this.carObstacles.push({ x: sp.x, z: sp.z, hw: isVan ? 2.42 : 2.24, hl: isVan ? 1.05 : 0.92, ang: sp.ang });
    });
    for (const k of Object.keys(byKind)) {
      this._instParts(byKind[k].parts, byKind[k].mats, byKind[k].colors);
    }
    // Ombres de contact douces sous les voitures (un seul draw call) pour un ancrage au sol réaliste même à l'ombre d'un immeuble
    if (!this._carContactMat) {
      const cc = document.createElement('canvas'); cc.width = 256; cc.height = 128;
      const cg = cc.getContext('2d');
      cg.save(); cg.translate(128, 64); cg.scale(1, 0.5);
      const grd = cg.createRadialGradient(0, 0, 8, 0, 0, 124);
      grd.addColorStop(0, 'rgba(6,7,10,0.78)'); grd.addColorStop(0.62, 'rgba(6,7,10,0.5)'); grd.addColorStop(1, 'rgba(6,7,10,0)');
      cg.fillStyle = grd; cg.beginPath(); cg.arc(0, 0, 124, 0, Math.PI * 2); cg.fill(); cg.restore();
      const ct = new THREE.CanvasTexture(cc);
      this._carContactMat = new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -2 });
      this._carContactGeo = new THREE.PlaneGeometry(5.6, 2.5); this._carContactGeo.rotateX(-Math.PI / 2);
    }
    const imShadow = new THREE.InstancedMesh(this._carContactGeo, this._carContactMat, chosen.length);
    chosen.forEach((sp, i) => {
      const gy = this.nav.groundY(sp.x, sp.z);
      // Décalage léger dans le sens de l'ombre du soleil (+x, -z)
      d.position.set(sp.x + 0.55, gy + 0.035, sp.z - 0.32); d.rotation.set(0, sp.ang - 0.3, 0); d.scale.set(1, 1, 1); d.updateMatrix();
      imShadow.setMatrixAt(i, d.matrix);
    });
    imShadow.instanceMatrix.needsUpdate = true; imShadow.frustumCulled = false;
    imShadow.renderOrder = 1;
    this.scene.add(imShadow);
    console.info('[world] voitures PBR instanciées:', chosen.length, Object.entries(byKind).map(([k, v]) => k + ':' + v.mats.length).join(' '));
    return chosen.length > 0;
  }

  _buildParkedCars() {
    const d = new THREE.Object3D();
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-2.18, 0.32); bodyShape.lineTo(-2.21, 0.62); bodyShape.quadraticCurveTo(-2.20, 0.87, -2.02, 0.91);
    bodyShape.lineTo(-1.32, 0.94); bodyShape.lineTo(1.20, 0.92); bodyShape.lineTo(2.02, 0.89);
    bodyShape.quadraticCurveTo(2.22, 0.87, 2.21, 0.60); bodyShape.lineTo(2.16, 0.32); bodyShape.lineTo(1.80, 0.26); bodyShape.lineTo(-1.80, 0.26); bodyShape.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, { depth: 1.64, bevelEnabled: true, bevelThickness: 0.055, bevelSize: 0.055, bevelSegments: 2, curveSegments: 6 });
    bodyGeo.translate(0, 0, -0.82);

    const glassShape = new THREE.Shape();
    glassShape.moveTo(-1.40, 0.90); glassShape.lineTo(-0.76, 1.40); glassShape.lineTo(0.44, 1.40); glassShape.lineTo(1.22, 0.90); glassShape.closePath();
    const glassGeo = new THREE.ExtrudeGeometry(glassShape, { depth: 1.44, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 1, curveSegments: 4 });
    glassGeo.translate(0, 0, -0.72);
    const roofGeo = new THREE.BoxGeometry(1.22, 0.055, 1.46); roofGeo.translate(-0.16, 1.425, 0);

    const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 16); wheelGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.255, 12); rimGeo.rotateX(Math.PI / 2);
    const headGeo = new THREE.BoxGeometry(0.08, 0.11, 0.32);
    const tailGeo = new THREE.BoxGeometry(0.08, 0.12, 0.34);
    const plateGeo = new THREE.BoxGeometry(0.025, 0.10, 0.46);

    const spots = [];
    const occ = new Set();
    const routes = this.routesData || [];
    const keyPts = [];
    for (const lv of routes) {
      if (lv.start) keyPts.push(lv.start);
      for (const ph of (lv.phases || [])) keyPts.push(ph);
    }
    const tryAddCar = (cx, cz, ang) => {
      const gx = Math.floor(cx / 7), gz = Math.floor(cz / 7);
      for (let ax = gx - 1; ax <= gx + 1; ax++) for (let az = gz - 1; az <= gz + 1; az++) {
        const key = ax + ',' + az;
        if (occ.has(key)) return false;
      }
      const cA = Math.cos(ang), sA = Math.sin(ang);
      for (const [lx, lz] of [[-2.2, -0.88], [-2.2, 0.88], [2.2, -0.88], [2.2, 0.88], [0, 0], [0, -0.9], [0, 0.9]]) {
        const wx = cx + lx * cA + lz * sA, wz = cz - lx * sA + lz * cA;
        if (!this.nav.isWalkable(wx, wz, false)) return false;
      }
      // Garer parallele a l'axe : la carrosserie est orientee avec local +X = longueur (localToWorld)
      occ.add(gx + ',' + gz); occ.add((gx + 1) + ',' + gz); occ.add((gx - 1) + ',' + gz);
      spots.push({ x: cx, z: cz, ang });
      return true;
    };
    // 3a) Prioritaire : voitures garées le long des chemins des niveaux (bord de chaussée +-6.4 m, couloir central libre)
    for (const lv of routes) {
      const pts = [];
      if (lv.start) pts.push(lv.start);
      for (const ph of (lv.phases || [])) pts.push(ph);
      for (let k = 0; k < pts.length - 1; k++) {
        const ax = pts[k][0], az = pts[k][1], bx = pts[k + 1][0], bz = pts[k + 1][1];
        const len = Math.hypot(bx - ax, bz - az); if (len < 5) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux;
        const yaw = Math.atan2(-uz, ux); // longueur locale +X le long de (ux,uz)
        for (let d = 7; d < len - 5 && spots.length < 76; d += 19) {
          const side = (Math.floor(d / 19) % 2 === 0) ? 1 : -1;
          const cx = ax + ux * d + nx * side * 6.4, cz = az + uz * d + nz * side * 6.4;
          tryAddCar(cx, cz, yaw);
        }
      }
    }
    // 3b) Complement le long des facades jusqu'a 76
    for (let i = 0; i < (this._wallSpots || []).length && spots.length < 76; i++) {
      const s = this._wallSpots[i];
      const cx = s.hx + s.fx * 2.42, cz = s.hz + s.fz * 2.42;
      const gx = Math.floor(cx / 8), gz = Math.floor(cz / 8), gk = gx + ',' + gz;
      if (occ.has(gk)) continue;
      if (keyPts.some(kp => Math.hypot(kp[0] - cx, kp[1] - cz) < 13)) continue;
      const tx = -s.fz, tz = s.fx;
      const ang = Math.atan2(-tz, tx);
      const cA = Math.cos(ang), sA = Math.sin(ang);
      let ok = true;
      for (const [lx, lz] of [[-2.2, -0.88], [-2.2, 0.88], [2.2, -0.88], [2.2, 0.88], [0, 0]]) {
        const wx = cx + lx * cA + lz * sA, wz = cz - lx * sA + lz * cA;
        if (!this.nav.isWalkable(wx, wz, false)) { ok = false; break; }
      }
      if (!ok) continue;
      // Ne pas chevaucher les poteaux de lampes (a 1.05 m du mur)
      const lampDist = Math.hypot(s.hx - cx, s.hz - cz);
      if (lampDist < 2.0) continue;
      occ.add(gk);
      spots.push({ x: cx, z: cz, ang, key: i });
      if (spots.length >= 76) break;
    }

    // Voitures Blender complètes : carrosserie teintée + montants A/B/C peints, pare-brise/lunette fermés, roues, jantes alu, phares/feux
    const carModels = [
      { name: 'Car_Hatch', list: spots.filter((_, i) => i % 5 < 2), parts: this._kitParts('Car_Hatch') },
      { name: 'Car_Estate', list: spots.filter((_, i) => i % 5 >= 2 && i % 5 < 4), parts: this._kitParts('Car_Estate') },
      { name: 'Car_Van', list: spots.filter((_, i) => i % 5 === 4), parts: this._kitParts('Car_Van') },
    ];
    const carCols = [0x343a40, 0xb8bdc3, 0xe3e1dc, 0x1e2c44, 0x5e1d1d, 0x1a1c1f, 0x6e7378, 0x2d4739, 0x8a8d90];
    this.carObstacles = [];
    if (this._placePbrCars(spots, d)) return;
    if (this.kitScene && carModels.some(m => m.parts)) {
      let gIdx = 0;
      for (const cm of carModels) {
        const mats = [], colors = [];
        cm.list.forEach((sp, k) => {
          const gy = this.nav.groundY(sp.x, sp.z);
          d.position.set(sp.x, gy, sp.z); d.rotation.set(0, sp.ang, 0); d.scale.set(1, 1, 1); d.updateMatrix();
          mats.push(d.matrix.clone());
          const cidx = ((sp.key || k) * 3 + gIdx) % carCols.length;
          colors.push(new THREE.Color(carCols[cidx]));
          this.carObstacles.push({ x: sp.x, z: sp.z, hw: 2.24, hl: 0.92, ang: sp.ang });
        });
        gIdx++;
        this._instParts(cm.parts, mats, colors);
      }
      console.info('[world] voitures Blender instanciées:', spots.length, 'hatch:', carModels[0].list.length, 'break:', carModels[1].list.length, 'utilitaires:', carModels[2].list.length);
      return;
    }

    const n = Math.max(1, spots.length);
    const bodyMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.52, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.11 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x283a47, metalness: 0.92, roughness: 0.06, envMapIntensity: 1.35 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x161718, roughness: 0.88, metalness: 0.02 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.26, metalness: 0.85 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf6f2df, emissive: 0xfff4cc, emissiveIntensity: 0.25, roughness: 0.2, metalness: 0.5 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xa31614, emissive: 0x80100d, emissiveIntensity: 0.35, roughness: 0.25 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xeeeff1, roughness: 0.5 });
    const roofMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.52, roughness: 0.28, clearcoat: 1.0, clearcoatRoughness: 0.11 });

    const bodyIM = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    const roofIM = new THREE.InstancedMesh(roofGeo, roofMat, n);
    const glassIM = new THREE.InstancedMesh(glassGeo, glassMat, n);
    const wheelIM = new THREE.InstancedMesh(wheelGeo, tireMat, n * 4);
    const rimIM = new THREE.InstancedMesh(rimGeo, rimMat, n * 4);
    const headIM = new THREE.InstancedMesh(headGeo, headMat, n * 2);
    const tailIM = new THREE.InstancedMesh(tailGeo, tailMat, n * 2);
    const plateIM = new THREE.InstancedMesh(plateGeo, plateMat, n * 2);

    const cols = [0x343a40, 0xb8bdc3, 0xe3e1dc, 0x1e2c44, 0x5e1d1d, 0x1a1c1f, 0x6e7378, 0x2d4739];
    const localToWorld = (bx, bz, ang, lx, lz) => [bx + lx * Math.cos(ang) + lz * Math.sin(ang), bz - lx * Math.sin(ang) + lz * Math.cos(ang)];
    this.carObstacles = [];

    for (let i = 0; i < n; i++) {
      const sp = spots[i] || { x: 0, z: -500, ang: 0 };
      const gy = spots[i] ? this.nav.groundY(sp.x, sp.z) : -500;
      d.position.set(sp.x, gy, sp.z); d.rotation.set(0, sp.ang, 0); d.scale.set(1, 1, 1); d.updateMatrix();
      bodyIM.setMatrixAt(i, d.matrix); roofIM.setMatrixAt(i, d.matrix); glassIM.setMatrixAt(i, d.matrix);
      const col = new THREE.Color(cols[i % cols.length]);
      bodyIM.setColorAt(i, col); roofIM.setColorAt(i, col);
      let wi = 0;
      for (const [lx, lz] of [[-1.40, -0.80], [-1.40, 0.80], [1.40, -0.80], [1.40, 0.80]]) {
        const [wx, wz] = localToWorld(sp.x, sp.z, sp.ang, lx, lz);
        d.position.set(wx, gy + 0.33, wz); d.updateMatrix();
        wheelIM.setMatrixAt(i * 4 + wi, d.matrix); rimIM.setMatrixAt(i * 4 + wi, d.matrix);
        wi++;
      }
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? -0.60 : 0.60;
        let [wx, wz] = localToWorld(sp.x, sp.z, sp.ang, 2.205, side);
        d.position.set(wx, gy + 0.73, wz); d.updateMatrix(); headIM.setMatrixAt(i * 2 + k, d.matrix);
        [wx, wz] = localToWorld(sp.x, sp.z, sp.ang, -2.205, side);
        d.position.set(wx, gy + 0.73, wz); d.updateMatrix(); tailIM.setMatrixAt(i * 2 + k, d.matrix);
        [wx, wz] = localToWorld(sp.x, sp.z, sp.ang, k === 0 ? 2.225 : -2.225, 0);
        d.position.set(wx, gy + 0.48, wz); d.updateMatrix(); plateIM.setMatrixAt(i * 2 + k, d.matrix);
      }
      if (spots[i]) this.carObstacles.push({ x: sp.x, z: sp.z, hw: 2.24, hl: 0.88, ang: sp.ang });
    }
    for (const im of [bodyIM, roofIM, glassIM, wheelIM, rimIM, headIM, tailIM, plateIM]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = im !== headIM && im !== tailIM && im !== plateIM;
      im.receiveShadow = true;
      this.scene.add(im);
    }
    console.info('[world] voitures garées réalistes:', spots.length);
  }

  async _loadConcreteBarriers() {
    try {
      const gltf = await new Promise(res => new GLTFLoader().load('models/concrete_road_barrier_02/concrete_road_barrier_02.gltf', res, undefined, () => res(null)));
      if (!gltf) return;
      let srcMesh = null;
      (gltf.scene || gltf.scenes[0]).traverse(o => { if (o.isMesh && !srcMesh) srcMesh = o; });
      if (!srcMesh) return;
      srcMesh.geometry.computeBoundingBox();
      const bb = srcMesh.geometry.boundingBox, sz = new THREE.Vector3(); bb.getSize(sz);
      const longDim = Math.max(sz.x, sz.z);
      const scale = 2.0 / (longDim || 2);
      // Oriente la barriere selon le grand axe
      const baseRotY = sz.z > sz.x ? 0 : Math.PI / 2;

      const spots = [];
      for (const lv of (this.routesData || [])) {
        const st = lv.start; if (!st) continue;
        const ph = (lv.phases && lv.phases[0]) || [st[0] + 20, st[1]];
        const dx = ph[0] - st[0], dz = ph[1] - st[1], l = Math.hypot(dx, dz) || 1;
        const ux = dx / l, uz = dz / l, nx = -uz, nz = ux;
        for (let k = -4; k <= 4; k++) {
          if (k === 0 || k === 3) continue; // passages ouverts
          const x = st[0] + ux * 22 + nx * k * 2.6, z = st[1] + uz * 22 + nz * k * 2.6;
          if (!this.nav.isWalkable(x, z, false)) continue;
          spots.push({ x, z, ang: Math.atan2(ux, uz) });
        }
      }
      if (!spots.length) return;
      const im = new THREE.InstancedMesh(srcMesh.geometry, srcMesh.material, spots.length);
      const d = new THREE.Object3D();
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i], gy = this.nav.groundY(sp.x, sp.z);
        d.position.set(sp.x, gy - bb.min.y * scale, sp.z);
        d.rotation.set(0, sp.ang + baseRotY, 0);
        d.scale.setScalar(scale); d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        // Capsule de collision le long des 2 m de la barriere
        for (const off of [-0.62, 0, 0.62]) {
          const wx = sp.x + Math.sin(sp.ang) * off, wz = sp.z + Math.cos(sp.ang) * off;
          this.propCircles.push({ x: wx, z: wz, r: 0.36 });
        }
      }
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true; im.receiveShadow = true;
      this.scene.add(im);
      console.info('[world] barrières béton CC0 placées:', spots.length);
    } catch (e) { console.warn('[world] barrières béton non chargées:', e); }
  }


  _buildContactShadows() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 3, 32, 32, 31);
    gr.addColorStop(0, 'rgba(0,0,0,0.62)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.34)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1.1, 0.72); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.contactShadowMax = 90;
    this.contactShadows = new THREE.InstancedMesh(geo, mat, this.contactShadowMax);
    this.contactShadows.frustumCulled = false; this.contactShadows.renderOrder = 2;
    this.scene.add(this.contactShadows);
  }

  _syncContactShadows(sim) {
    if (!this.contactShadows) return;
    const d = new THREE.Object3D();
    const list = [{ x: sim.player.x, z: sim.player.z, yaw: sim.player.yaw }];
    for (const a of sim.allies) if (!a.removed && Math.hypot(a.x - sim.player.x, a.z - sim.player.z) < 40) list.push(a);
    for (const c of sim.crs) if (c.active && c.state !== 'down' && Math.hypot(c.x - sim.player.x, c.z - sim.player.z) < 40) list.push(c);
    const N = this.contactShadowMax;
    for (let i = 0; i < N; i++) {
      const e = list[i];
      if (!e) { d.position.set(0, -500, 0); d.scale.setScalar(0.001); }
      else { d.position.set(e.x, this.nav.groundY(e.x, e.z) + 0.03, e.z); d.scale.setScalar(1); }
      d.rotation.set(0, e ? e.yaw : 0, 0); d.updateMatrix();
      this.contactShadows.setMatrixAt(i, d.matrix);
    }
    this.contactShadows.instanceMatrix.needsUpdate = true;
  }

  setAtmosphere(n) {
    this.levelN = n;
    this.levelN = n;
    const presets = {
      1: { bg: 0xa9c0da, sunC: 0xfff0d8, sunI: 2.45, hemiI: 0.58, fog: 0xb2c5da, fogD: 0.0011, sunOff: [-62, 52, 34] },
      2: { bg: 0x9eb0c2, sunC: 0xf2ead4, sunI: 1.7, hemiI: 0.62, fog: 0xaebccb, fogD: 0.0026, sunOff: [-58, 55, 30] },
      3: { bg: 0xb4c3d2, sunC: 0xeef2f8, sunI: 1.8, hemiI: 0.6, fog: 0xb4c3d2, fogD: 0.0016, sunOff: [64, 58, -28] },
      4: { bg: 0xa9968b, sunC: 0xffc896, sunI: 1.85, hemiI: 0.5, fog: 0xb39f92, fogD: 0.0017, sunOff: [-72, 38, 38] },
      5: { bg: 0x8fa3bf, sunC: 0xdce8ff, sunI: 1.65, hemiI: 0.52, fog: 0x9badc6, fogD: 0.0016, sunOff: [-62, 48, -48] },
    };
    const p = presets[n] || presets[1];
    if (this.envTex) {
      this.scene.background = new THREE.Color(0x9fb3c8);
      if (this.hdriDome) this.hdriDome.visible = true;
      const envPreset = { 1: [0.9, 0.46, 0.42, 4.1], 2: [0.75, 0.42, 0.40, 3.0], 3: [0.88, 0.45, 0.42, 3.7], 4: [0.85, 0.42, 0.40, 3.6], 5: [0.78, 0.42, 0.40, 3.3] }[n] || [0.88, 0.46, 0.42, 4.0];
      this.scene.backgroundIntensity = envPreset[0];
      this.scene.environmentIntensity = envPreset[1];
      if (this.skyDome) this.skyDome.visible = false;
      if (this.horizonRing) this.horizonRing.visible = false;
      this.scene.fog.color.setHex(p.fog); this.scene.fog.density = p.fogD * 0.58;
      this.sun.color.setHex(p.sunC); this.sun.intensity = envPreset[3];
      this.hemi.intensity = envPreset[2];
      this._sunOff = new THREE.Vector3(p.sunOff[0] * 0.86, p.sunOff[1] * 0.68, p.sunOff[2] * 0.86);
      return;
    }
    if (!this.skyDome) {
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
        uniforms: { uZenith: { value: new THREE.Color(0x4f83c4) }, uHorizon: { value: new THREE.Color(0xd2dde8) }, uTime: { value: 0 } },
        vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform vec3 uZenith; uniform vec3 uHorizon; uniform float uTime; varying vec3 vDir;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
          void main() {
            vec3 d = normalize(vDir);
            float h = clamp(d.y, 0.0, 1.0);
            vec3 col = mix(uHorizon, uZenith, pow(h, 0.58));
            if (d.y > 0.02) {
              vec2 uv = d.xz / (d.y + 0.18) * 1.35 + vec2(uTime * 0.003, 0.0);
              float n = noise(uv) * 0.55 + noise(uv * 2.3) * 0.3 + noise(uv * 5.1) * 0.15;
              float clouds = smoothstep(0.53, 0.86, n) * smoothstep(0.02, 0.16, d.y);
              col = mix(col, vec3(0.97, 0.98, 0.99), clouds * 0.68);
            }
            gl_FragColor = vec4(col, 1.0);
          }`,
      });
      this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(2100, 32, 20), skyMat);
      this.skyDome.renderOrder = -100; this.skyDome.frustumCulled = false;
      this.scene.add(this.skyDome);
      this.scene.background = null;
    }
    const zenCols = { 1: 0x4f83c4, 2: 0x6b879e, 3: 0x7c99ba, 4: 0x7d8ba3, 5: 0x556b8a };
    this.skyDome.material.uniforms.uZenith.value.setHex(zenCols[n] || 0x4f83c4);
    this.skyDome.material.uniforms.uHorizon.value.setHex(p.fog);
    this.scene.background = null;
    this.scene.fog.color.setHex(p.fog); this.scene.fog.density = p.fogD;
    this.sun.color.setHex(p.sunC); this.sun.intensity = p.sunI;
    this.hemi.intensity = p.hemiI;
    this._sunOff = new THREE.Vector3(...p.sunOff);
  }

  sync(sim, dt, camera) {
    this.time += dt;
    this.waterUniforms.uTime.value = this.time;
    const px = sim.player.x, pz = sim.player.z;
    const off = this._sunOff || new THREE.Vector3(-62, 52, 34);
    this.sun.position.set(px + off.x, this.nav.groundY(px, pz) + off.y, pz + off.z);
    this.sun.target.position.set(px, this.nav.groundY(px, pz), pz);
    if (this.skyDome) { this.skyDome.position.set(px, this.nav.groundY(px, pz), pz); this.skyDome.material.uniforms.uTime.value = this.time; }

    // Objectif
    const op = sim.objectivePoint;
    if (op && !sim.ended) {
      this.objectiveMarker.visible = true;
      this.objectiveMarker.position.set(op.x, this.nav.groundY(op.x, op.z) + 0.35, op.z);
      const rScale = (op.radius || 30) / 21;
      this.objRing.scale.set(rScale, 1, rScale);
      this.objRing.material.opacity = 0.45 + 0.2 * Math.sin(this.time * 2.5);
      const mob = sim.stageKind === 'mobilize';
      this.objRing.material.color.setHex(mob ? 0x6ff05a : 0xf2e34a);
      if (this.objInner) this.objInner.material.color.setHex(mob ? 0x6ff05a : 0xf2e34a);
    } else this.objectiveMarker.visible = false;

    if (this.rallyRings) {
      const pts = (sim.rallyPoints || []).filter(r => !r.done).slice(0, this.rallyRings.length);
      this.rallyRings.forEach((rg, i) => {
        const pt = pts[i];
        if (pt && !sim.ended) {
          rg.visible = true;
          rg.position.set(pt.x, this.nav.groundY(pt.x, pt.z) + 0.22, pt.z);
          const k = (pt.r || 7.5) / 7.0;
          rg.scale.set(k, 1, k);
        } else rg.visible = false;
      });
    }

    if (this.incidentMarker) {
      const inc = sim.incident;
      if (inc && inc.markerPos && !sim.ended) {
        this.incidentMarker.visible = true;
        const mx = inc.markerPos.x, mz = inc.markerPos.z;
        const gy = this.nav.groundY(mx, mz);
        this.incidentMarker.position.set(mx, gy, mz);
        const rr = inc.kind === 'hold' ? (inc.radius || 10) : 4.5;
        this.incRing.scale.set(rr, 1, rr);
        this.incRing.material.opacity = 0.52 + 0.22 * Math.sin(this.time * 4.5);
        this.incBeam.material.opacity = 0.18 + 0.1 * Math.sin(this.time * 3.5);
      } else this.incidentMarker.visible = false;
    }

    // La shadow map suit Sacha (centre serré pour des ombres nettes à hauteur humaine)
    if (sim.player) {
      const sp = sim.player, sgy = this.nav.groundY(sp.x, sp.z);
      this.sun.target.position.set(sp.x, sgy, sp.z);
      this.sun.position.set(sp.x - 38, sgy + 31, sp.z + 24);
      this.sun.target.updateMatrixWorld();
      this.sun.target.updateMatrixWorld();
    }

    if (this.hdriDome && sim.player) { this.hdriDome.position.set(sim.player.x, sim.player.y || this.nav.groundY(sim.player.x, sim.player.z), sim.player.z); this.hdriDome.visible = true; }
    this._syncContactShadows(sim);

    // Gaz zones
    for (let i = 0; i < this.gasMeshes.length; i++) {
      const gm = this.gasMeshes[i], z = sim.gasZones[i];
      if (!z || z.life <= 0) { gm.grp.visible = false; continue; }
      gm.grp.visible = true;
      const gy = this.nav.groundY(z.x, z.z);
      gm.grp.position.set(z.x, gy + 1.25, z.z);
      gm.sphere.scale.set(z.r, z.r * 0.38, z.r);
      gm.sphere.material.opacity = 0.045 * Math.min(1, z.life / 8);
      for (let s = 0; s < gm.sprites.length; s++) {
        const sp = gm.sprites[s];
        const ang = s * 2.399 + this.time * (0.18 + (s % 3) * 0.05) + i;
        const rr = z.r * 0.48 * Math.sqrt((s + 0.5) / 10);
        sp.position.set(Math.cos(ang) * rr, 0.4 + (s % 5) * 0.56, Math.sin(ang) * rr);
        sp.scale.setScalar(z.r * 1.45);
        sp.material.opacity = 0.90 * Math.min(1, z.life / 6);
      }
    }
    // Brouillard de gaz sur l'écran si Sacha est dans une zone (visibilité réduite)
    const inGas = sim.playerInGas && !sim.state.maskOn;
    if (this.levelN === 2 || inGas) {
      const targetD = inGas ? 0.012 : (this.levelN === 2 ? 0.0032 : 0.0018);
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
        if (p.type === 'mortar') { m.geometry = _geoMortar; m.material = this._projMats.mortar; m.scale.setScalar(1); }
        else if (p.type === 'bottle') { m.geometry = _geoBottle; m.material = this._projMats.bottle; m.scale.setScalar(1); }
        else if (p.type === 'bin') { m.geometry = _geoBin; m.material = this._projMats.bin; m.scale.setScalar(1); }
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
      pm.grp.position.set(pk.x, this.nav.groundY(pk.x, pk.z) + 0.09, pk.z);
      pm.grp.rotation.y = i * 1.7;
      if (pk.kind === 'mask') { pm.box.material.color.setHex(0x3a4048); pm.ring.material.color.setHex(0xd8e8a0); }
      else { pm.box.material.color.setHex(0xf2efe8); pm.ring.material.color.setHex(0xf0e2b0); }
    }

    // Impacts
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const im = this.impacts[i]; im.t += dt;
      im.sp.scale.setScalar(im.scale * (0.4 + im.t * 5));
      im.sp.material.opacity = Math.max(0, 0.95 - im.t * 2.6);
      if (im.t > 0.45) { this.scene.remove(im.sp); im.sp.material.dispose(); this.impacts.splice(i, 1); }
    }

    this._updatePalmMigration(sim, dt);
  }

  // Mesure la dalle reelle du groupe Ponts dans le GLB (raycast barycentrique 2D) et informe Nav pour poser les acteurs dessus
  _initBridgeSurface() {
    const scene = this.scene;
    scene.updateMatrixWorld(true);
    const tris = [];
    const groupNames = [];
    scene.traverse(o => {
      if (!o.isMesh) return;
      let par = o, isB = false, rootName = '';
      while (par) { if (par.name && par.name.startsWith('Ponts')) { isB = true; rootName = par.name; } par = par.parent; }
      if (!isB || !o.geometry || !o.geometry.attributes.position) return;
      groupNames.push(rootName);
      const pos = o.geometry.attributes.position, idx = o.geometry.index;
      const n = idx ? idx.count : pos.count, el = o.matrixWorld.elements;
      const vx = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) {
        const vi = idx ? idx.getX(i) : i;
        const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
        vx[i * 3] = el[0] * x + el[4] * y + el[8] * z + el[12];
        vx[i * 3 + 1] = el[1] * x + el[5] * y + el[9] * z + el[13];
        vx[i * 3 + 2] = el[2] * x + el[6] * y + el[10] * z + el[14];
      }
      for (let i = 0; i < n - 2; i += 3) {
        tris.push(new Float64Array([vx[i * 3], vx[i * 3 + 1], vx[i * 3 + 2], vx[(i + 1) * 3], vx[(i + 1) * 3 + 1], vx[(i + 1) * 3 + 2], vx[(i + 2) * 3], vx[(i + 2) * 3 + 1], vx[(i + 2) * 3 + 2]]));
      }
    });
    this._bridgeTris = tris;
    this.deckAt = (x, z) => {
      let best = null;
      for (const t of tris) {
        const x1 = t[0], z1 = t[2], x2 = t[3], z2 = t[5], x3 = t[6], z3 = t[8];
        const den = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3);
        if (Math.abs(den) < 1e-6) continue;
        const w1 = ((z2 - z3) * (x - x3) + (x3 - x2) * (z - z3)) / den;
        const w2 = ((z3 - z1) * (x - x3) + (x1 - x3) * (z - z3)) / den;
        const w3 = 1 - w1 - w2;
        if (w1 >= -0.001 && w2 >= -0.001 && w3 >= -0.001) {
          const y = w1 * t[1] + w2 * t[4] + w3 * t[7];
          if (best === null || y > best) best = y;
        }
      }
      return best === null ? null : Math.round(best * 100) / 100;
    };
    const ax = -456, az = -515.9, bx = -405.4, bz = -481.1;
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
    const hs = [];
    for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      for (const off of [-1, 0, 1]) {
        const d = this.deckAt(ax + (bx - ax) * f + nx * off, az + (bz - az) * f + nz * off);
        if (d !== null) hs.push(d);
      }
    }
    hs.sort((a, b) => a - b);
    const deckY = hs.length ? hs[Math.floor(hs.length / 2)] : 23.72;
    this.bridgeDeck = { ax, az, bx, bz, y: deckY, halfW: 3.5 };
    this.nav.setBridgeDeck(this.bridgeDeck);
  }

  // Palmiers Phoenix canariensis en pot terre cuite : Pont Battant (niveau 3) + déplacement progressif vers l'hôtel de ville
  _buildPalmTrees() {
    if (!this.kitScene) return;
    const variants = [0, 1, 2].map(v => this._kitParts('Palm_' + v)).filter(Boolean);
    if (!variants.length) return;
    this.palmVariants = variants;
    this._palmRel = variants.map(parts => parts.map(p => p.rel));
    this._palmBridge = []; // {variant, x, z, yaw, active: true}
    // Axe du Pont Battant issu de pbBridge.line
    const ax = -456, az = -515.9, bx = -405.4, bz = -481.1;
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
    const cand = [];
    // Candidats symétriques de part et d'autre de l'axe du pont : offset cherché progressivement pour rester sur les bandes praticables
    const deckYRef = this.bridgeDeck ? this.bridgeDeck.y : 23.72;
    const stations = [-21, -13, -5, 5, 13, 21];
    for (const s of stations) {
      for (const sign of [-1, 1]) {
        for (const offBase of [2.8, 2.4, 2.2]) {
          const px = ax + dx * (0.5 + s / L) + nx * offBase * sign, pz = az + dz * (0.5 + s / L) + nz * offBase * sign;
          const dy = this.deckAt ? this.deckAt(px, pz) : null;
          if (dy !== null && Math.abs(dy - deckYRef) < 1.0) { cand.push({ x: px, z: pz, y: dy }); break; }
        }
      }
    }
    const chosen = [];
    for (const c of cand) {
      if (chosen.length >= 14) break;
      const [px, pz] = [c.x, c.z];
      if (chosen.some(([cx, cz]) => Math.hypot(cx - px, cz - pz) < 4.8)) continue;
      chosen.push([px, pz]);
      this._palmBridge.push({ variant: this._palmBridge.length % variants.length, x: px, z: pz, y: c.y, yaw: Math.atan2(ux, uz) + (this._palmBridge.length * 1.7), active: true });
    }
    // Hôtel de ville (-337.5, -17.5) : rangées de pots sur le parvis ouest et sud (praticables)
    this._palmHotel = [];
    const hotelCand = [
      [-362, -30], [-362, -24], [-362, -18], [-362, -12], [-362, -6], [-362, 0],
      [-357, -35], [-351, -35], [-345, -34], [-339, -33], [-333, -32],
      [-357, 6], [-351, 6], [-345, 6], [-339, 6], [-333, 5],
    ];
    for (const [px, pz] of hotelCand) {
      if (this._palmHotel.length >= 16) break;
      if (!this.nav.isWalkable(px, pz, false)) continue;
      this._palmHotel.push({ variant: this._palmHotel.length % variants.length, x: px, z: pz, y: this.nav.groundY(px, pz), yaw: this._palmHotel.length * 1.1, active: false });
    }
    this._palmMovedCount = 0;
    this._palmDirty = true;
    // InstancedMesh par (variant, primitive) de taille max du nombre total de slots (pont + mairie)
    this._palmInstances = variants.map((parts, vi) => {
      const maxN = 16;
      return parts.map((p) => {
        const im = new THREE.InstancedMesh(p.geo, p.mat, maxN);
        im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true;
        im.count = 0;
        this.scene.add(im);
        return im;
      });
    });
    this._refreshPalmMatrices();
  }

  _refreshPalmMatrices() {
    if (!this._palmInstances) return;
    const d = new THREE.Object3D();
    const tmp = new THREE.Matrix4();
    const counts = [0, 0, 0];
    const put = (p) => {
      d.position.set(p.x, p.y, p.z); d.rotation.set(0, p.yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
      const ims = this._palmInstances[p.variant];
      const idx = counts[p.variant]++;
      for (let k = 0; k < ims.length; k++) {
        // retrouver la matrice relative de la primitive correspondante
        tmp.multiplyMatrices(d.matrix, this._palmRel[p.variant][k]);
        ims[k].setMatrixAt(idx, tmp);
      }
    };
    if (!this._palmRel) {
      this._palmRel = [0, 1, 2].map(vi => {
        const root = this.kitScene.getObjectByName('Palm_' + vi);
        root.updateMatrixWorld(true);
        const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
        const arr = [];
        root.traverse(m => { if (m.isMesh) arr.push(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); });
        return arr;
      });
    }
    for (const p of this._palmBridge) if (p.active) put(p);
    for (const p of this._palmHotel) if (p.active) put(p);
    for (let v = 0; v < 3; v++) {
      for (const im of this._palmInstances[v]) {
        im.count = counts[v];
        im.instanceMatrix.needsUpdate = true;
      }
    }
  }

  _updatePalmMigration(sim, dt) {
    if (!this._palmBridge || !this._palmInstances) return;
    const lv = sim.levelNum || sim.level || 0;
    const totalB = this._palmBridge.length;
    // Au niveau 3 (Pont Battant) : au départ (phase 0) tous les pots sont sur le pont ; puis la mairie les déplace vers l'hôtel de ville.
    // Sur les autres niveaux : état canonique initial (pont garni, parvis de l'hôtel vide).
    let targetBridge = totalB;
    if (lv === 3) targetBridge = Math.max(2, Math.round(totalB - (sim.phaseIdx || 0) * (totalB / 4.6)));
    const px = sim.player ? sim.player.x : 0, pz = sim.player ? sim.player.z : 0;
    let activeB = this._palmBridge.filter(p => p.active).length;
    let changed = false;
    const maxMove = Math.min(targetBridge, this._palmHotel.length + (totalB - targetBridge));
    void maxMove;

    // Trop de pots sur le pont -> en déplacer (uniquement ceux à plus de 42 m du joueur pour éviter toute disparition visible)
    let guard = 0;
    while (activeB > targetBridge && guard++ < 40) {
      const cand = this._palmBridge.find(p => p.active && Math.hypot(p.x - px, p.z - pz) > 42);
      if (!cand) break;
      cand.active = false; activeB--; changed = true;
      const freeH = this._palmHotel.find(h => !h.active);
      if (freeH) freeH.active = true;
    }
    // Trop peu de pots sur le pont -> restaurer (règle d'état idempotente au changement de niveau ou de phase)
    guard = 0;
    while (activeB < targetBridge && guard++ < 40) {
      const freeB = this._palmBridge.find(p => !p.active);
      if (!freeB) break;
      freeB.active = true; activeB++; changed = true;
      const freeToDeact = this._palmHotel.find(h => h.active);
      if (freeToDeact) freeToDeact.active = false;
    }
    // Garantir que l'hôtel de ville est vide hors niveau 3
    if (lv !== 3) {
      for (const h of this._palmHotel) if (h.active) { h.active = false; changed = true; }
    }
    if (changed) this._refreshPalmMatrices();
  }
}

const _geoStone = new THREE.BoxGeometry(0.24, 0.16, 0.2);
const _geoMortar = new THREE.CylinderGeometry(0.06, 0.07, 0.32, 8);
const _geoBottle = new THREE.CylinderGeometry(0.04, 0.05, 0.3, 8);
const _geoBin = new THREE.CylinderGeometry(0.3, 0.27, 0.86, 10);

function timeHash(i, s) { return (Math.sin(i * 12.9898 + s * 78.233) * 43758.5453) % 1; }
