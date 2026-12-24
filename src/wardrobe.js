// Garde-robe 3D skinnée Blender branchée sur le squelette Rocketbox (méthode M_A validée au banc WebGL).
// Les pièces texturées skinnées sont ajoutées à un conteneur à l'identité dans la scène racine :
// leurs vertices suivent les matrixWorld des os de chaque avatar, quelle que soit sa position, son échelle ou son animation.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const norm = (n) => String(n).replace(/[\s_]+/g, '').toLowerCase();

const PALETTE = {
  navy: 0x283548, anthracite: 0x2b2e34, khaki: 0x4c5238, olive: 0x3d4b32,
  bordeaux: 0x5c1f24, camel: 0x8f7352, darkbrown: 0x3b2c22, black: 0x1d1e22,
  grey: 0x646972, denim: 0x344c6b, cream: 0xb5aa97, red: 0x922828,
};

function cloneGarmentMaterial(srcMat, hex, fabricNormal) {
  const m = srcMat.clone();
  const isTint = /Tint/i.test(m.name || '');
  if (isTint && hex) m.color.set(hex);
  if (m.name === 'VestYellow') { m.color.set(0xd8ec14); }
  if (m.name === 'ShieldPolycarbonate') { m.opacity = 0.28; m.color.set(0xb8d4e8); m.transparent = true; m.depthWrite = false; }
  if (m.name === 'VisorGlass') { m.opacity = 0.48; m.color.set(0x9ec6e4); m.transparent = true; m.depthWrite = false; }
  if (isTint && fabricNormal) {
    m.normalMap = fabricNormal;
    m.normalScale = new THREE.Vector2(0.22, 0.22);
    m.roughness = Math.max(m.roughness || 0.8, 0.78);
  }
  m.needsUpdate = true;
  return m;
}

// Palette de tenues de manifestants crédibles (une seule pièce Torso_* par personnage, accessoires optionnels)
export const CIVIL_OUTFITS = [
  { torso: ['Torso_Caban', PALETTE.navy], head: ['Head_Beanie', PALETTE.anthracite], neck: ['Neck_Scarf', PALETTE.bordeaux] },
  { torso: ['Torso_Puffer', PALETTE.khaki], head: ['Head_Cap', PALETTE.black] },
  { torso: ['Torso_GiletJaune'], neck: ['Neck_Scarf', PALETTE.anthracite] },
  { torso: ['Torso_Leather', 0x1e1c1b], neck: ['Neck_Bandana', PALETTE.red] },
  { torso: ['Torso_Hoodie', PALETTE.grey], head: ['Head_Beanie', PALETTE.bordeaux], ruck: true },
  { torso: ['Torso_M65', PALETTE.olive], head: ['Head_Cap', PALETTE.khaki], ruck: true },
  { torso: ['Torso_GiletJaune'], head: ['Head_Beanie', PALETTE.navy] },
  { torso: ['Torso_Coat', PALETTE.camel], neck: ['Neck_Scarf', PALETTE.cream] },
  { torso: ['Torso_Puffer', PALETTE.bordeaux], head: ['Head_Beanie', 0x3b2d32] },
  { torso: ['Torso_Hoodie', PALETTE.anthracite], neck: ['Neck_Bandana', PALETTE.anthracite] },
  { torso: ['Torso_Caban', PALETTE.black], head: ['Head_Cap', PALETTE.navy], ruck: true },
  { torso: ['Torso_GiletJaune'], ruck: true },
  { torso: ['Torso_Coat', PALETTE.darkbrown], neck: ['Neck_Scarf', PALETTE.red], ruck: true },
  { torso: ['Torso_M65', PALETTE.khaki], head: ['Head_Beanie', PALETTE.grey] },
];

export class WardrobeSystem {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'WardrobeLayer';
    this.root.matrixAutoUpdate = false; // identité permanente dans l'espace monde
    scene.add(this.root);
    this.templates = new Map();
    this.loaded = false;
  }

  async load(loader) {
    const ldr = loader || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const fabricNormal = await new Promise((res) => {
      new THREE.TextureLoader().load('textures/fabric_normal.webp', (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.NoColorSpace;
        res(t);
      }, undefined, () => res(null));
    });
    this.fabricNormal = fabricNormal;
    const gltf = await new Promise((res, rej) => ldr.load('models/wardrobe/wardrobe.glb', res, undefined, rej));
    const names = [
      'Torso_Caban', 'Torso_Puffer', 'Torso_GiletJaune', 'Torso_Leather', 'Torso_Hoodie',
      'Torso_M65', 'Torso_Coat', 'Back_Rucksack', 'Head_Beanie', 'Head_Cap', 'Neck_Bandana', 'Neck_Scarf',
      'CRS_ArmorVest', 'CRS_Helmet', 'CRS_Baton', 'CRS_Shield',
    ];
    for (const nm of names) {
      const node = gltf.scene.getObjectByName(nm);
      if (!node) { console.warn('[wardrobe] pièce absente:', nm); continue; }
      const sms = [];
      node.traverse((o) => { if (o.isSkinnedMesh) sms.push(o); });
      // Exposer directement le SkinnedMesh si la racine elle-même est un SkinnedMesh
      if (!sms.length && node.isSkinnedMesh) sms.push(node);
      this.templates.set(nm, sms);
    }
    this.loaded = true;
    return this;
  }

  // Attache des vêtements skinnés (specs: [[pieceName, hexColor?], ...]) au skeleton de l'avatar de `actor`
  dressActor(actor, specs) {
    if (!this.loaded || !actor || !actor.av || !actor.av.scene) return;
    this.clearActor(actor);
    let body = null;
    actor.av.scene.traverse((o) => { if (o.isSkinnedMesh && !body) body = o; });
    if (!body || !body.skeleton) return;
    const avBy = new Map();
    for (const b of body.skeleton.bones) avBy.set(norm(b.name), b);
    // fallback par index sur les bones du body si un nom diffère (ex. LOD)
    const fbBones = body.skeleton.bones;
    const created = [];
    for (const [pname, hex] of specs) {
      const srcs = this.templates.get(pname);
      if (!srcs || !srcs.length) continue;
      for (const src of srcs) {
        const sb = src.skeleton.bones;
        const ordered = sb.map((b, i) => avBy.get(norm(b.name)) || fbBones[i % fbBones.length]);
        const skel = new THREE.Skeleton(ordered, src.skeleton.boneInverses.map((m) => m.clone()));
        const mat = cloneGarmentMaterial(src.material, hex, this.fabricNormal);
        const sm = new THREE.SkinnedMesh(src.geometry, mat);
        sm.frustumCulled = false;
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.name = 'WD_' + pname;
        this.root.add(sm);
        sm.bind(skel, src.bindMatrix.clone());
        created.push(sm);
      }
    }
    actor._wardrobeMeshes = created;
    return created;
  }

  clearActor(actor) {
    const list = (actor && actor._wardrobeMeshes) || [];
    for (const sm of list) {
      this.root.remove(sm);
      if (sm.material) sm.material.dispose();
      if (sm.skeleton) sm.skeleton.dispose();
    }
    if (actor) actor._wardrobeMeshes = [];
  }

  // Crée un visuel non-skinné recentré sur son centre, dimensionné à targetHeight (axe Y), depuis une pièce de wardrobe.glb.
  staticMeshCentered(pname, targetHeight, offsetY = 0, offsetZ = 0, alignLongestToY = false) {
    const srcs = this.templates.get(pname) || [];
    if (!srcs.length) return null;
    const boxes = [];
    for (const src of srcs) { src.geometry.computeBoundingBox(); boxes.push(src.geometry.boundingBox.clone()); }
    const bbox = new THREE.Box3();
    for (const b of boxes) bbox.union(b);
    const center = new THREE.Vector3(); bbox.getCenter(center);
    const size = new THREE.Vector3(); bbox.getSize(size);
    const inner = new THREE.Group();
    if (alignLongestToY) {
      if (size.x >= size.y && size.x >= size.z) inner.rotation.z = Math.PI / 2;
      else if (size.z >= size.x && size.z >= size.y) inner.rotation.x = Math.PI / 2;
    }
    const wrapper = new THREE.Group();
    wrapper.add(inner);
    for (const src of srcs) {
      const m = new THREE.Mesh(src.geometry, cloneGarmentMaterial(src.material, null, null));
      m.castShadow = true; m.receiveShadow = true;
      m.position.set(-center.x, -center.y, -center.z);
      inner.add(m);
    }
    wrapper.rotation.set(0, 0, 0);
    // mesurer l'encombrement vertical après rotation de l'axe long sur Y
    inner.updateMatrixWorld(true);
    const rotatedBox = new THREE.Box3().setFromObject(wrapper);
    const s = targetHeight / Math.max(0.001, rotatedBox.max.y - rotatedBox.min.y);
    inner.scale.setScalar(s);
    inner.position.set(0, (offsetY || 0), (offsetZ || 0));
    return inner;
  }
}
