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
  }

  async load() {
    const loader = new THREE.TextureLoader();
    const load = (n, srgb) => new Promise(res => loader.load('textures/' + n, t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8; res(t);
    }, undefined, () => res(new THREE.Texture())));
    const [stone, stoneN, plaster, plasterN, roof, roofN, roofSlate, pav, horiz, facades, routesRaw] = await Promise.all([
      load('stone_ashlar.jpg', true), load('stone_ashlar_normal.jpg', false),
      load('plaster_bes.jpg', true), load('plaster_bes_normal.jpg', false),
      load('roof_tiles.jpg', true), load('roof_tiles_normal.jpg', false),
      load('roof_slate.jpg', true), load('paving_bes.jpg', true),
      load('horizon_bes.png', true),
      fetch('data/facades.json').then(r => r.json()).catch(() => ({ wins: [] })),
      fetch('data/routes.json').then(r => r.json()).catch(() => ({})),
    ]);
    this.routesData = Array.isArray(routesRaw) ? routesRaw : Object.keys(routesRaw).sort().map(k => routesRaw[k]);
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
          vec3 pavT = texture2D(tPav, vLocalPos.xz * 0.45).rgb;
          float lum = clamp(dot(pavT, vec3(0.333)) * 2.1, 0.42, 1.32);
          vec3 pavCol = mix(vec3(0.34, 0.33, 0.31), vec3(0.60, 0.58, 0.54), lum);
          diffuseColor.rgb = pavCol * (0.62 + diffuseColor.rgb * 0.52);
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
            vec2 wuv = mix(vTriPos.xy, vTriPos.zy, wx) * vec2(0.50, 0.77);
            float bh = fract(sin(dot(floor(vTriPos.xz / 34.0), vec2(12.9898, 78.233))) * 43758.5453);
            vec3 wallCol = mix(texture2D(tStone, wuv).rgb * 1.1, texture2D(tPlaster, wuv * 2.1).rgb * vec3(1.18, 1.12, 1.0), step(0.55, bh) * (1.0 - uStoneOnly));
            vec3 roofCol = mix(texture2D(tRoof, vTriPos.xz * 0.13).rgb, texture2D(tRoofSlate, vTriPos.xz * 0.16).rgb, step(0.64, bh));
            diffuseColor.rgb = mix(roofCol, wallCol, wallM) * (0.84 + diffuseColor.rgb * 0.34);`);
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
        // Fenêtre rez-de-chaussée (bas à 0.85 m du sol, hauteur 1.45 m)
        pushPlane(frameMatrices, wx, gyDoor + 1.58, wz, yaw, 1.56, 1.78);
        pushPlane(glassMatrices, wx + s.fx * 0.065, gyDoor + 1.58, wz + s.fz * 0.065, yaw, 1.30, 1.52);
      }
      const levels = [[4.6, 6.6], [7.6, 9.6], [10.6, 12.6]];
      for (const [fy, needH] of levels) {
        if (roofH < needH) continue;
        pushPlane(frameMatrices, wx, gy + fy, wz, yaw, 1.54, 2.12);
        pushPlane(glassMatrices, wx + s.fx * 0.065, gy + fy, wz + s.fz * 0.065, yaw, 1.30, 1.86);
        // Appui de fenêtre en pierre claire
        d.position.set(wx + s.fx * 0.06, gy + fy - 0.96, wz + s.fz * 0.06);
        d.rotation.set(0, yaw, 0); d.scale.set(1, 1, 1); d.updateMatrix();
        appuiMatrices.push(d.matrix.clone());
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
    const stoneFrameMat = new THREE.MeshStandardMaterial({ color: 0xded3bd, roughness: 0.78 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1b2733, roughness: 0.18, metalness: 0.55 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    makeInst(frameWideMatrices, stoneFrameMat);
    makeInst(doorMatrices, doorMat, doorCol);
    makeInst(frameMatrices, stoneFrameMat, null, new THREE.BoxGeometry(1, 1, 0.075));
    makeInst(glassMatrices, glassMat);
    if (appuiMatrices.length) {
      const imA = new THREE.InstancedMesh(new THREE.BoxGeometry(1.36, 0.09, 0.12), stoneFrameMat, appuiMatrices.length);
      for (let i = 0; i < appuiMatrices.length; i++) imA.setMatrixAt(i, appuiMatrices[i]);
      imA.instanceMatrix.needsUpdate = true;
      this.scene.add(imA);
    }
    console.info('[world] façades sur murs 3D:', facSpots.length, 'portes:', doorMatrices.length, 'fenêtres:', glassMatrices.length);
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

    this.binSpots = [];
    for (let i = 3; i < wallSpots.length; i += 6) {
      const s = wallSpots[i];
      const bx = s.hx + s.fx * 0.62, bz = s.hz + s.fz * 0.62;
      if (!this.nav.isWalkable(bx, bz, false)) continue;
      this.binSpots.push([bx, bz]);
      if (this.binSpots.length >= 260) break;
    }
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
      1: { bg: 0xa9c0da, sunC: 0xfff0d8, sunI: 2.45, hemiI: 0.58, fog: 0xb2c5da, fogD: 0.0011, sunOff: [-62, 52, 34] },
      2: { bg: 0x9eb0c2, sunC: 0xf2ead4, sunI: 1.7, hemiI: 0.62, fog: 0xaebccb, fogD: 0.0026, sunOff: [-58, 55, 30] },
      3: { bg: 0xb4c3d2, sunC: 0xeef2f8, sunI: 1.8, hemiI: 0.6, fog: 0xb4c3d2, fogD: 0.0016, sunOff: [64, 58, -28] },
      4: { bg: 0xa9968b, sunC: 0xffc896, sunI: 1.85, hemiI: 0.5, fog: 0xb39f92, fogD: 0.0017, sunOff: [-72, 38, 38] },
      5: { bg: 0x8fa3bf, sunC: 0xdce8ff, sunI: 1.65, hemiI: 0.52, fog: 0x9badc6, fogD: 0.0016, sunOff: [-62, 48, -48] },
    };
    const p = presets[n] || presets[1];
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
    } else this.objectiveMarker.visible = false;

    // La shadow map suit Sacha (centre serré pour des ombres nettes à hauteur humaine)
    if (sim.player) {
      const sp = sim.player, sgy = this.nav.groundY(sp.x, sp.z);
      this.sun.target.position.set(sp.x, sgy, sp.z);
      this.sun.position.set(sp.x + 34, sgy + 68, sp.z + 26);
      this.sun.target.updateMatrixWorld();
    }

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
  }
}

const _geoStone = new THREE.BoxGeometry(0.24, 0.16, 0.2);
const _geoMortar = new THREE.CylinderGeometry(0.06, 0.07, 0.32, 8);
const _geoBottle = new THREE.CylinderGeometry(0.04, 0.05, 0.3, 8);
const _geoBin = new THREE.CylinderGeometry(0.3, 0.27, 0.86, 10);

function timeHash(i, s) { return (Math.sin(i * 12.9898 + s * 78.233) * 43758.5453) % 1; }
