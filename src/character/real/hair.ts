import * as THREE from 'three'
import { rng } from '../proc/shapes'
import { hairDepth, hairMat, plain, type HairMat } from './materials'
import { strandsSolid } from './textures'

/**
 * Hair as strand clumps: hundreds of thin cards, each a ribbon of strands (alpha-tested texture), grown from roots on the
 * scalp. A strand is integrated step by step: it follows the style's combing direction, falls under gravity as it gets
 * longer and is pushed out of the head and shoulders (each layer a little further out, which gives the volume). Cards
 * then gather toward guide strands near their tips, so the hair breaks into clumps as real hair does. All in head space.
 */
export type HairStyle = 'waves' | 'pony' | 'bun' | 'bob' | 'swept' | 'crop' | 'shag' | 'buzz' | 'textured'
export type Beard = 'clean' | 'stubble' | 'beard'

export interface HairBuild { mesh: THREE.Group; mat: HairMat; own: THREE.Material[] }
interface Opts {
  style: HairStyle; color: string; tip: string; beard: Beard; f: number; quality: number
  /** distance to the head and body surface, in head space */
  field: (x: number, y: number, z: number) => number
  /** cranium ellipsoid in head space */
  cran: { c: THREE.Vector3; r: THREE.Vector3 }
}

const V = () => new THREE.Vector3()
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** is a head-space point on the scalp under the hair (the skin there is never seen) */
export function underScalp(x: number, y: number, z: number, cran: { c: THREE.Vector3; r: THREE.Vector3 }, male: boolean) {
  const ux = (x - cran.c.x) / cran.r.x, uy = (y - cran.c.y) / cran.r.y, uz = (z - cran.c.z) / cran.r.z, l = Math.hypot(ux, uy, uz)
  return l < 1.2 && uy / l > hairline(Math.atan2(ux, uz), male) + 0.16
}

/** where hair grows: above this height on the unit cranium (y) for each direction around the head (0 = forehead, pi = nape) */
function hairline(az: number, male: boolean) {
  const a = Math.abs(az)
  const k = [[0, male ? 0.5 : 0.4], [0.45, male ? 0.42 : 0.36], [0.75, 0.24], [1.15, 0.04], [1.45, -0.05], [1.75, -0.12], [2.2, -0.42], [3.15, -0.56]]
  for (let i = 1; i < k.length; i++) if (a <= k[i][0]) { const t = (a - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t }
  return -0.56
}

export function buildHair(o: Opts): HairBuild {
  const mat = hairMat(), group = new THREE.Group(), own: THREE.Material[] = [mat]
  group.name = 'hair'; group.userData.len = { waves: 0.16, pony: 0.14, bun: 0.03, bob: 0.08, swept: 0.03, crop: 0.015, shag: 0.07, buzz: 0, textured: 0.02 }[o.style]
  const r = rng(o.style.length * 977 + o.color.charCodeAt(1)), male = ['swept', 'crop', 'shag', 'buzz', 'textured'].includes(o.style)
  const e = 0.0006
  const grad = (p: THREE.Vector3, out = V()) => out.set(o.field(p.x + e, p.y, p.z) - o.field(p.x - e, p.y, p.z), o.field(p.x, p.y + e, p.z) - o.field(p.x, p.y - e, p.z), o.field(p.x, p.y, p.z + e) - o.field(p.x, p.y, p.z - e)).normalize()
  const C = o.cran.c, R = o.cran.r, f = o.f
  const rootC = new THREE.Color(o.color), tipC = new THREE.Color(o.tip)

  // ---- the hair shell: the cranium inside the hairline, lifted by the style's volume and textured with strands that run from
  // the crown down (so gaps between cards show hair, not scalp); its hairline fades out softly (alpha-tested vertex alpha)
  {
    const vol = (uy: number, uz: number) => o.style === 'swept' ? 0.006 + 0.011 * smooth(0.1, 0.8, uy) * smooth(-0.3, 0.6, uz) : o.style === 'crop' ? 0.004 + 0.005 * smooth(0, 0.8, uy) : o.style === 'textured' ? 0.0022 + 0.0095 * smooth(0.3, 0.85, uy) : o.style === 'buzz' ? 0.0012 : male ? 0.006 + 0.006 * smooth(0, 0.8, uy) : 0.002 + 0.004 * smooth(0.2, 0.9, uy)
    const g = new THREE.SphereGeometry(1, 112, 72), p = g.attributes.position, uv = g.attributes.uv, cols = new Float32Array(p.count * 4), keep = new Uint8Array(p.count)
    const q = V(), n = V(), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i), az = Math.atan2(ux, uz), edge = uy - hairline(az, male)
      keep[i] = edge > -0.04 ? 1 : 0
      q.set(C.x + ux * R.x * 1.05, C.y + uy * R.y * 1.05, C.z + uz * R.z * 1.05)
      for (let k = 0; k < 5; k++) { const d = o.field(q.x, q.y, q.z) - 0.0008 - vol(uy, uz) * smooth(0, 0.18, edge); q.addScaledVector(grad(q, n), -d) }
      p.setXYZ(i, q.x, q.y, q.z)
      uv.setXY(i, (az / (Math.PI * 2) + 0.5) * (male ? 9 : 7), (Math.acos(Math.max(-1, Math.min(1, uy))) / Math.PI) * (male ? 5 : 4))
      c.copy(rootC).lerp(tipC, 0.25 + 0.35 * smooth(0, 0.6, edge)).multiplyScalar(0.85)
      cols[i * 4] = c.r; cols[i * 4 + 1] = c.g; cols[i * 4 + 2] = c.b; cols[i * 4 + 3] = smooth(0.0, 0.07, edge) + (r() - 0.5) * 0.25 * (1 - smooth(0, 0.07, edge))
    }
    const idx = g.index!, out: number[] = []
    for (let t = 0; t < idx.count; t += 3) { const a = idx.getX(t), b = idx.getX(t + 1), cc = idx.getX(t + 2); if (keep[a] || keep[b] || keep[cc]) out.push(a, b, cc) }
    g.setIndex(out); g.setAttribute('color', new THREE.BufferAttribute(cols, 4)); g.computeVertexNormals()
    const capM = new THREE.MeshPhysicalMaterial({ map: strandsSolid(), vertexColors: true, alphaTest: 0.5, roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color('#ffe6c8'), sheenRoughness: 0.45, specularIntensity: 0.35 }); own.push(capM)
    const cap = new THREE.Mesh(g, capM); cap.castShadow = false; cap.receiveShadow = true; group.add(cap)
  }

  // ---- strands
  type Spec = { len: [number, number]; n: number; vol: number; grav: number; wave: number; cut: number; curl: number; jitter: number }
  const S: Record<HairStyle, Spec> = {
    waves: { len: [0.48, 0.6], n: 1500, vol: 0.017, grav: 1, wave: 0.0055, cut: -1, curl: 0.2, jitter: 0.15 },
    pony: { len: [0.26, 0.34], n: 1500, vol: 0.004, grav: 1, wave: 0.006, cut: -1, curl: 0.1, jitter: 0.1 },
    bun: { len: [0.24, 0.3], n: 1500, vol: 0.004, grav: 1, wave: 0, cut: -1, curl: 0, jitter: 0.1 },
    bob: { len: [0.2, 0.24], n: 1300, vol: 0.015, grav: 1, wave: 0.003, cut: -0.068, curl: 0.6, jitter: 0.1 },
    swept: { len: [0.05, 0.11], n: 900, vol: 0.016, grav: 0.22, wave: 0.002, cut: -1, curl: 0, jitter: 0.25 },
    crop: { len: [0.025, 0.05], n: 800, vol: 0.006, grav: 0.1, wave: 0, cut: -1, curl: 0, jitter: 0.6 },
    shag: { len: [0.08, 0.15], n: 1500, vol: 0.01, grav: 0.6, wave: 0.005, cut: -1, curl: 0.25, jitter: 0.35 },
    textured: { len: [0.028, 0.07], n: 1500, vol: 0.011, grav: 0.2, wave: 0.002, cut: -1, curl: 0, jitter: 0.32 },
    buzz: { len: [0.004, 0.006], n: 0, vol: 0.002, grav: 0, wave: 0, cut: -1, curl: 0, jitter: 0.5 },
  }
  const sp = S[o.style], N = Math.round(sp.n * o.quality), SEG = male ? 5 : Math.max(7, Math.round(11 * Math.min(1, o.quality + 0.2)))
  const part = male ? 0.32 : -0.38 // side part, in radians of azimuth on top
  const tie = new THREE.Vector3(0, (o.style === 'bun' ? 0.03 : 0.0) * f, -0.104 * f)
  const paths: THREE.Vector3[][] = [], meta: { w: number; lay: number; shade: number; phase: number }[] = []
  const pos = V(), dir = V(), g0 = V(), tmp = V(), DOWN = new THREE.Vector3(0, -1, 0)
  for (let s = 0; s < N; s++) {
    // a root inside the hairline
    let ux = 0, uy = 0, uz = 0, az = 0
    for (let tries = 0; tries < 60; tries++) {
      ux = r() * 2 - 1; uy = r() * 2 - 1; uz = r() * 2 - 1; const l = Math.hypot(ux, uy, uz); if (l > 1 || l < 0.1) { tries--; continue }
      ux /= l; uy /= l; uz /= l; az = Math.atan2(ux, uz)
      if (uy > hairline(az, male)) break
    }
    pos.set(C.x + ux * R.x, C.y + uy * R.y, C.z + uz * R.z)
    for (let k = 0; k < 4; k++) pos.addScaledVector(grad(pos, g0), -o.field(pos.x, pos.y, pos.z))
    const n0 = grad(pos, V()), lay = smooth(-0.6, 0.9, uy) * (0.6 + 0.4 * r())
    const off = 0.0012 + sp.vol * lay, front = Math.cos(az) > 0.55 && uy < 0.85
    let L = sp.len[0] + (sp.len[1] - sp.len[0]) * r()
    // combing direction on the scalp
    const side = Math.sign(pos.x - Math.sin(part) * R.x * 0.6) || 1
    if (o.style === 'swept') { dir.set(side * 0.2, front ? 0.9 : 0.3, -1); L *= 0.35 + 0.65 * smooth(0.0, 0.7, uy) * (front ? 1.2 : 1) }
    else if (o.style === 'crop') { dir.set((r() - 0.5) * 0.8, 0.6, front ? 0.6 : -0.6); L *= 0.6 + 0.4 * smooth(-0.3, 0.6, uy) }
    else if (o.style === 'textured') { dir.set(side * 0.35 + (r() - 0.5) * 0.6, 0.75, front ? 0.85 : uy > 0.6 ? 0.25 : -0.7); L *= 0.25 + 0.75 * smooth(0.3, 0.8, uy) }
    else if (o.style === 'shag') { dir.set(side * 0.7, -0.6, front ? 0.55 : -0.2); if (front) L *= 0.55 }
    else if (o.style === 'pony' || o.style === 'bun') dir.copy(tie).sub(pos)
    else { const fr = smooth(-0.35, 0.45, uz); dir.set(side * 0.85 * fr + ux * 0.25, -0.7, -0.15 - 0.35 * (1 - fr)); if (front && !male) dir.set(side * 1, 0.05, -0.35) } // away from the part on top, straight down the back
    dir.addScaledVector(n0, -dir.dot(n0)).normalize().addScaledVector(n0, 0.2).normalize()
    const pts = [pos.clone()], steps = Math.max(SEG * 2, Math.ceil(L / 0.008)), ds = L / steps
    let tied = false
    for (let k = 1; k <= steps; k++) {
      const t = k / steps
      if ((o.style === 'pony' || o.style === 'bun') && !tied) {
        tmp.copy(tie).sub(pos); const dl = tmp.length()
        if (dl < 0.016 * f) { tied = true; pos.copy(tie).add(new THREE.Vector3((r() - 0.5) * 0.02, (r() - 0.5) * 0.02, 0).multiplyScalar(f)); dir.set(0, -1, -0.35).normalize() }
        else { const nn = grad(pos, g0); dir.lerp(tmp.normalize(), 0.5); dir.addScaledVector(nn, -dir.dot(nn)).normalize() }
      } else if (o.style === 'bun' && tied) {
        // coil round the knot
        const a = k * 0.55 + s, rad = (0.014 + 0.018 * ((s * 7) % 11) / 11) * f
        tmp.set(Math.cos(a) * rad, Math.sin(a) * rad * 0.85, -0.012 * f - Math.abs(Math.sin(a * 0.5)) * 0.016 * f).add(tie)
        dir.copy(tmp).sub(pos).normalize()
      } else {
        const gk = sp.grav * smooth(0, 0.35, t * L / 0.12) * (male ? 1 : 1.6)
        dir.addScaledVector(DOWN, gk * ds * 9).normalize()
        if (sp.curl && t > 0.82) dir.addScaledVector(tmp.set(-pos.x, 0, -pos.z).normalize(), sp.curl * ds * 6).normalize() // ends turn under
      }
      dir.x += (r() - 0.5) * sp.jitter * ds * 6; dir.z += (r() - 0.5) * sp.jitter * ds * 6; dir.normalize()
      pos.addScaledVector(dir, ds)
      // keep out of the head and shoulders, each layer at its own height; near the root (and all along short hair) it lies on the scalp
      const want = tied ? 0.002 : off * (1 - 0.35 * t), d = o.field(pos.x, pos.y, pos.z) - want, hug = male ? 0.7 * (1 - 0.8 * lay) * (1 - smooth(0.02, 0.06, k * ds)) : 1 - smooth(0.04, 0.1, k * ds)
      if (d < 0 || (hug > 0 && d < 0.03)) { const nn = grad(pos, g0); pos.addScaledVector(nn, -d * (d < 0 ? 1 : hug)); const into = dir.dot(nn); if (into < 0 || hug > 0) dir.addScaledVector(nn, -into).normalize() }
      // and never across the face
      if (!male && pos.z > 0.015 * f && Math.abs(pos.x) < 0.082 * f && pos.y < 0.075 * f && pos.y > -0.16 * f) { const sx = Math.sign(pos.x) || side; pos.x += (sx * 0.082 * f - pos.x) * 0.5; dir.x += sx * 0.3; dir.z -= 0.2; dir.normalize() }
      if (sp.cut > -1 && pos.y < sp.cut * f) { pos.y = sp.cut * f; dir.y = Math.max(0, dir.y); pts.push(pos.clone()); break }
      pts.push(pos.clone())
    }
    // waves along the strand
    if (sp.wave) { const ph = r() * 6.28, lam = 0.11 + r() * 0.04; for (let k = 2; k < pts.length; k++) { const t = k / pts.length; tmp.set(Math.cos(az), 0, -Math.sin(az)).multiplyScalar(Math.sin((k * ds) / lam * 6.283 + ph) * sp.wave * smooth(0.05, 0.3, t)); pts[k].add(tmp) } }
    // relax the kinks the collisions left (two smoothing passes, pushed back out of the body after each)
    for (let pass = 0; pass < 2; pass++) for (let k = 2; k < pts.length - 1; k++) {
      pts[k].lerp(tmp.copy(pts[k - 1]).add(pts[k + 1]).multiplyScalar(0.5), 0.5)
      const d = o.field(pts[k].x, pts[k].y, pts[k].z) - 0.002; if (d < 0) pts[k].addScaledVector(grad(pts[k], g0), -d)
    }
    paths.push(resample(pts, SEG)); meta.push({ w: (male ? 0.0085 : 0.015) * (0.75 + r() * 0.5) * f, lay, shade: 0.82 + r() * 0.3, phase: r() })
  }
  // clumps: each card's tip is drawn toward the nearest of a few guides
  const G = Math.max(1, Math.round(N / 8)), gi: number[] = []
  for (let i = 0; i < G; i++) gi.push(Math.floor(r() * N))
  paths.forEach((p, i) => {
    let best = gi[0], bd = Infinity
    for (const g of gi) { if (g === i) continue; const d = paths[g][0].distanceToSquared(p[0]); if (d < bd) { bd = d; best = g } }
    const q = paths[best], cl = male ? 0.18 : 0.14
    for (let k = 1; k < p.length; k++) { const t = k / (p.length - 1); p[k].lerp(q[k], cl * t * t * (bd < 0.0009 ? 1 : 0.3)) }
  })

  // ---- cards
  const nv = N * (SEG + 1) * 2, P = new Float32Array(nv * 3), UV = new Float32Array(nv * 2), CO = new Float32Array(nv * 3), TIP = new Float32Array(nv * 2), idx: number[] = []
  const side = V(), tng = V(), out = V(), col = new THREE.Color()
  paths.forEach((p, i) => {
    const m = meta[i]
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, a = p[Math.min(k + 1, SEG)], b = p[Math.max(k - 1, 0)]
      tng.copy(a).sub(b).normalize(); out.copy(p[k]).sub(C).normalize()
      side.crossVectors(tng, out).normalize()
      const w = m.w * (1 - (male ? 0.25 : 0.45) * t) * (k === 0 ? 0.8 : 1), v = (i * (SEG + 1) + k) * 2
      for (let sd = 0; sd < 2; sd++) {
        const q = v + sd, sg = sd ? 1 : -1
        P[q * 3] = p[k].x + side.x * w * sg; P[q * 3 + 1] = p[k].y + side.y * w * sg; P[q * 3 + 2] = p[k].z + side.z * w * sg
        UV[q * 2] = sd; UV[q * 2 + 1] = t * (male ? 0.45 : 1)
        col.copy(rootC).lerp(tipC, smooth(0.05, 1, t)).multiplyScalar((0.95 + (m.shade - 0.97) * 0.15) * (0.72 + 0.28 * m.lay))
        CO[q * 3] = col.r; CO[q * 3 + 1] = col.g; CO[q * 3 + 2] = col.b
        TIP[q * 2] = t; TIP[q * 2 + 1] = m.phase
      }
      if (k < SEG) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  })
  if (N > 0) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); g.setAttribute('color', new THREE.BufferAttribute(CO, 3)); g.setAttribute('aTip', new THREE.BufferAttribute(TIP, 2))
    g.setIndex(idx); g.computeVertexNormals()
    // card normals point away from the head (lit like a volume, not like paper)
    const nr = g.attributes.normal
    for (let i = 0; i < nr.count; i++) { out.set(P[i * 3] - C.x, (P[i * 3 + 1] - C.y) * 0.6, P[i * 3 + 2] - C.z).normalize(); tmp.set(nr.getX(i), nr.getY(i), nr.getZ(i)); if (tmp.dot(out) < 0) tmp.negate(); tmp.lerp(out, 0.85).normalize(); nr.setXYZ(i, tmp.x, tmp.y, tmp.z) }
    const hm = new THREE.Mesh(g, mat); hm.castShadow = true; hm.receiveShadow = true; hm.customDepthMaterial = hairDepth(mat)
    group.add(hm)
    if (o.style === 'pony' || o.style === 'bun') { // a hair tie at the knot
      const tieM = plain(o.style === 'pony' ? '#b0476a' : '#5a3a2a', 0.55); own.push(tieM)
      const knot = new THREE.Mesh(new THREE.TorusGeometry(0.013 * f, 0.005 * f, 8, 18), tieM); knot.position.copy(tie); knot.position.z -= 0.004 * f; knot.rotation.x = 0.3; group.add(knot)
    }
  }
  if (o.beard !== 'clean') group.add(beard(o, rootC, mat, r))
  return { mesh: group, mat, own }
}

/** an even resample of a polyline into seg segments */
function resample(p: THREE.Vector3[], seg: number): THREE.Vector3[] {
  const d = [0]; for (let i = 1; i < p.length; i++) d.push(d[i - 1] + p[i].distanceTo(p[i - 1]))
  const L = d[d.length - 1] || 1e-6, out: THREE.Vector3[] = []
  let j = 0
  for (let k = 0; k <= seg; k++) { const t = (k / seg) * L; while (j < d.length - 2 && d[j + 1] < t) j++; const a = (t - d[j]) / Math.max(1e-9, d[j + 1] - d[j]); out.push(p[j].clone().lerp(p[Math.min(j + 1, p.length - 1)], Math.min(1, a))) }
  return out
}

/** a short full beard (or the stubble's edge): tiny cards on jaw, chin and upper lip, combed down */
function beard(o: Opts, base: THREE.Color, mat: HairMat, r: () => number): THREE.Mesh {
  const f = o.f, n = o.beard === 'beard' ? Math.round(2600 * o.quality) : 0, P: number[] = [], UV: number[] = [], CO: number[] = [], TIP: number[] = [], idx: number[] = []
  const e = 0.0005, gr = (p: THREE.Vector3) => new THREE.Vector3(o.field(p.x + e, p.y, p.z) - o.field(p.x - e, p.y, p.z), o.field(p.x, p.y + e, p.z) - o.field(p.x, p.y - e, p.z), o.field(p.x, p.y, p.z + e) - o.field(p.x, p.y, p.z - e)).normalize()
  const c = base.clone().multiplyScalar(0.9)
  let made = 0
  for (let tries = 0; made < n && tries < n * 8; tries++) {
    const x = (r() - 0.5) * 0.13 * f, y = (-0.095 + r() * 0.085) * f
    if (inBeard(x / f, y / f) < 0.5) continue
    const p = new THREE.Vector3(x, y, 0.11 * f)
    for (let k = 0; k < 6; k++) p.addScaledVector(gr(p), -o.field(p.x, p.y, p.z))
    if (Math.abs(o.field(p.x, p.y, p.z)) > 0.002) continue
    const nn = gr(p), dir = new THREE.Vector3(Math.sign(x) * 0.15, -1, 0.15); dir.addScaledVector(nn, -dir.dot(nn)).normalize().addScaledVector(nn, 0.35).normalize()
    const side = new THREE.Vector3().crossVectors(dir, nn).normalize(), L = (0.007 + r() * 0.007) * f, w = 0.0016 * f, b = P.length / 3
    p.addScaledVector(nn, 0.0005)
    const q = p.clone().addScaledVector(dir, L)
    for (const [pt, t] of [[p, 0], [q, 1]] as const) for (const sg of [-1, 1]) { P.push(pt.x + side.x * w * sg, pt.y + side.y * w * sg, pt.z + side.z * w * sg); UV.push(sg > 0 ? 1 : 0, t); CO.push(c.r, c.g, c.b); TIP.push(t * 0.3, r()) }
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); made++
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(CO, 3)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(TIP, 2))
  g.setIndex(idx); g.computeVertexNormals()
  const m = new THREE.Mesh(g, mat); m.castShadow = false; m.receiveShadow = true
  return m
}
/** the beard area in head space for a head scale of 1 (0..1, soft at its edges): jaw, chin and moustache, not the lips or cheeks */
export function inBeard(x: number, y: number) {
  const ax = Math.abs(x), e = (a: number, b: number, v: number) => smooth(a, b, v)
  const lips = e(0.0022, 0, Math.abs(y + 0.0358) - 0.009) * e(0.0245, 0.021, ax)
  const tash = e(-0.0325, -0.03, y) * e(-0.015, -0.0185, y) * e(0.027, 0.022, ax)
  const jaw = e(-0.017, -0.024, y + ax * 0.3) * e(-0.102, -0.094, y) * e(0.064, 0.056, ax) * (1 - e(-0.05, -0.04, y) * e(0.04, 0.05, ax))
  return Math.max(jaw, tash) * (1 - lips)
}
