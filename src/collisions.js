// Collisions métriques exactes (rayon de corps ~0,33 m) contre les vrais murs 3D et obstacles posés.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function segClosest(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, wx = px - ax, wz = pz - az;
  const l2 = vx * vx + vz * vz;
  const t = l2 > 1e-9 ? clamp((wx * vx + wz * vz) / l2, 0, 1) : 0;
  return [ax + vx * t, az + vz * t];
}

function insideTri2D(px, pz, ax, az, bx, bz, cx, cz) {
  const s1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const s2 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
  const s3 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}

export function isBlockedGround(nav, x, z) {
  if (x < -892 || x > 892 || z < -1203 || z > 1203) return true;
  if (nav.isWalkable(x, z, false)) return false;
  // Non praticable uniquement à cause d'un bâtiment ? On laisse le collider de murs exacts décider.
  const g = nav.groundY(x, z);
  return nav.bldTopY(x, z) < g + 2.5;
}

// Repousse un cercle (x,z,r) hors de tous les murs verticaux réels du GLB (bucket spatial de 12 m).
export function resolveWallCircle(world, x, z, r, yFoot) {
  const buckets = world && world._wallBuckets;
  const tris = world && world._wallTrisF32;
  if (!buckets || !tris) return { x, z, hit: false };
  const B = world._wallB || 12;
  const stamps = world._wallStamp;
  const fy = yFoot !== undefined ? yFoot : world.nav.groundY(x, z);
  let cx = x, cz = z, hit = false;
  const rPlus = r + 0.012;
  const qx0 = Math.floor((cx - rPlus) / B) - 1, qx1 = Math.floor((cx + rPlus) / B) + 1;
  const qz0 = Math.floor((cz - rPlus) / B) - 1, qz1 = Math.floor((cz + rPlus) / B) + 1;
  const cand = [];
  world._wallQueryId = (world._wallQueryId || 0) + 1;
  const qid = world._wallQueryId;
  for (let gx = qx0; gx <= qx1; gx++) {
    for (let gz = qz0; gz <= qz1; gz++) {
      const arr = buckets.get(gx + ',' + gz);
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const id = arr[i];
        if (stamps[id] === qid) continue;
        stamps[id] = qid;
        const k = id * 9;
        const ax = tris[k], ay = tris[k + 1], az = tris[k + 2];
        const bx = tris[k + 3], by = tris[k + 4], bz = tris[k + 5];
        const tx = tris[k + 6], ty = tris[k + 7], tz = tris[k + 8];
        const minY = Math.min(ay, by, ty), maxY = Math.max(ay, by, ty);
        if (maxY < fy + 0.32 || minY > fy + 1.75) continue;
        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = tx - ax, e2y = ty - ay, e2z = tz - az;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const nl = Math.hypot(nx, ny, nz);
        if (nl < 1e-6 || Math.abs(ny) / nl > 0.62) continue;
        cand.push(ax, az, bx, bz, tx, tz);
      }
    }
  }

  // Résolution itérative (coins de rues à 2 façades perpendiculaires)
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (let i = 0; i < cand.length; i += 6) {
      const ax = cand[i], az = cand[i + 1], bx = cand[i + 2], bz = cand[i + 3], dx = cand[i + 4], dz = cand[i + 5];
      // Exclusion rapide boîte englobante élargie
      if (cx < Math.min(ax, bx, dx) - rPlus || cx > Math.max(ax, bx, dx) + rPlus) continue;
      if (cz < Math.min(az, bz, dz) - rPlus || cz > Math.max(az, bz, dz) + rPlus) continue;
      let qx, qz;
      if (insideTri2D(cx, cz, ax, az, bx, bz, dx, dz)) {
        qx = cx; qz = cz;
      } else {
        let bestD = 1e9;
        qx = ax; qz = az;
        for (const [ux, uz, vx, vz] of [[ax, az, bx, bz], [bx, bz, dx, dz], [dx, dz, ax, az]]) {
          const [sx, sz] = segClosest(cx, cz, ux, uz, vx, vz);
          const dd = (cx - sx) * (cx - sx) + (cz - sz) * (cz - sz);
          if (dd < bestD) { bestD = dd; qx = sx; qz = sz; }
        }
      }
      let ex = cx - qx, ez = cz - qz;
      const d = Math.hypot(ex, ez);
      if (d < rPlus) {
        if (d > 1e-5) { ex /= d; ez /= d; }
        else {
          // Point exactement sur le segment projeté : pousser selon la normale du mur
          const lx = dx - ax, lz = dz - az, l = Math.hypot(lx, lz) || 1;
          ex = -lz / l; ez = lx / l;
        }
        const push = rPlus - d;
        cx += ex * push; cz += ez * push;
        moved = true; hit = true;
      }
    }
    if (!moved) break;
  }
  return { x: cx, z: cz, hit };
}

function resolveOBBCircle(o, px, pz, r) {
  const c = Math.cos(o.ang), s = Math.sin(o.ang);
  const dx = px - o.x, dz = pz - o.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const qx = clamp(lx, -o.hw, o.hw), qz = clamp(lz, -o.hl, o.hl);
  let ex = lx - qx, ez = lz - qz;
  const d = Math.hypot(ex, ez);
  let pushX = 0, pushZ = 0, hit = false;
  if (d < 1e-5 && lx > -o.hw && lx < o.hw && lz > -o.hl && lz < o.hl) {
    // Intérieur de l'emprise : sortie par la face la plus proche
    const pxDepth = o.hw - Math.abs(lx), pzDepth = o.hl - Math.abs(lz);
    if (pxDepth < pzDepth) { ex = Math.sign(lx) || 1; ez = 0; pushX = ex * (pxDepth + r); pushZ = 0; }
    else { ex = 0; ez = Math.sign(lz) || 1; pushX = 0; pushZ = ez * (pzDepth + r); }
    hit = true;
  } else if (d < r) {
    if (d > 1e-5) { ex /= d; ez /= d; } else { ex = 1; ez = 0; }
    const m = r - d + 0.01;
    pushX = ex * m; pushZ = ez * m;
    hit = true;
  }
  if (!hit) return null;
  return { x: px + pushX * c + pushZ * s, z: pz - pushX * s + pushZ * c, hit: true };
}

// Déplace un acteur avec sous-pas, glissement exact le long des murs, eau interdite et props solides.
export function moveActorCollide(world, nav, x, z, dx, dz, r = 0.33) {
  const total = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(total / 0.22));
  const sx = dx / steps, sz = dz / steps;
  let cx = x, cz = z, hitWall = false;
  for (let s = 0; s < steps; s++) {
    let nx = cx + sx, nz = cz + sz;
    if (isBlockedGround(nav, nx, nz)) {
      // Glissement le long d'une rive ou d'un bord de carte
      if (!isBlockedGround(nav, nx, cz)) nz = cz;
      else if (!isBlockedGround(nav, cx, nz)) nx = cx;
      else { nx = cx; nz = cz; }
    }
    const rw = resolveWallCircle(world, nx, nz, r, nav.groundY(nx, nz));
    nx = rw.x; nz = rw.z;
    if (rw.hit) hitWall = true;

    // Voitures (OBB) — index spatial de 16 m ou liste courte bornée autour du joueur
    const cars = world && world.carObstacles ? world.carObstacles : [];
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i];
      if (Math.abs(nx - o.x) > 3.2 || Math.abs(nz - o.z) > 3.2) continue;
      const ro = resolveOBBCircle(o, nx, nz, r);
      if (ro) { nx = ro.x; nz = ro.z; hitWall = true; }
    }
    // Cylindres de mobilier (barrières en béton)
    const circles = world && world.propCircles ? world.propCircles : [];
    for (let i = 0; i < circles.length; i++) {
      const pc = circles[i];
      const ex = nx - pc.x, ez = nz - pc.z, rr = r + pc.r;
      const d2 = ex * ex + ez * ez;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 0.001;
        nx = pc.x + (ex / d) * rr; nz = pc.z + (ez / d) * rr; hitWall = true;
      }
    }
    cx = nx; cz = nz;
  }
  return { x: cx, z: cz, hitCordon: hitWall };
}
