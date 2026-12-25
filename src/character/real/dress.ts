import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Build, RealSkeleton } from './anatomy'
import { ITEMS, type Hem, type Item, type Slot, type Variant, type Wear } from './catalog'
import { bodice, outer, shirt, shoe, strap, tallShoe, tee, trousers, waistcoat, type Ctx, type Piece } from './garments'
import { clothMat, plain } from './materials'
import type { Field } from './sdf'
import { check, floral } from './textures'
import { roundBox } from '../proc/shapes'

/**
 * An outfit (one item per slot, see catalog.ts) turned into what buildRed meshes: fitted pieces (shells of the body's own
 * field, so they bend with it), lofted skirts and coat tails, bands (belts, ribbons, collars) and rigid accessories on
 * bones. Every item keeps its own material, so a colourway is a material change; `key`s name the shapes only.
 */
export interface Loft { top: number; hem: number; flare: number; folds: number; depth: number; mat: string; key: string }
export interface BandSpec { y: number; h: number; out: number; bone: string; bow: boolean; mat: string; buckle?: string; big?: boolean }
export interface Dressed { pieces: Piece[]; lofts: Loft[]; bands: BandSpec[]; mats: Map<string, THREE.Material>; shoe: { col: THREE.Color; sole: THREE.Color }; acc: [Item, Variant][]; hood: string | null }

/** a fabric as a material (each rig owns its materials; the canvas textures are shared) */
export function fabricMat(it: Item, v: Variant, side: THREE.Side = THREE.FrontSide): THREE.MeshPhysicalMaterial {
  const m = it.m
  if (m.w === 'metal') return plain(v.c, m.rough ?? 0.25, { metalness: 1 })
  const map = m.print === 'floral' && v.p ? floral(v.p[0], v.p[1], v.p[2], v.p[3]) : m.print === 'check' ? check(v.c, v.c2 ?? '#1a1a1a') : undefined
  return clothMat(map ? '#ffffff' : v.c, m.w, { map, tile: m.tile, rough: m.rough, sheen: m.sheen, bump: m.bump, weaveTile: m.wt, side })
}

export function dress(c: Ctx, wear: Wear): Dressed {
  const b = c.b, L = b.legLen, T = b.torsoLen, her = b.sex === 'f'
  const pieces: Piece[] = [], lofts: Loft[] = [], bands: BandSpec[] = [], mats = new Map<string, THREE.Material>(), acc: [Item, Variant][] = []
  const get = (s: Slot): [Item, Variant] | null => { const e = wear[s]; return e ? [ITEMS[e[0]], ITEMS[e[0]].v[e[1]]] : null }
  const M = (k: string, it: Item, v: Variant, side?: THREE.Side) => { if (!mats.has(k)) mats.set(k, fabricMat(it, v, side)); return k }
  const add = (p: Piece, key: string) => { p.key = key; pieces.push(p) }
  const hemY = (h: Hem) => (h === 'mini' ? L - b.L1 * 0.42 : h === 'knee' ? L - b.L1 + 0.03 : h === 'midi' ? L - b.L1 - 0.13 : 0.13)
  const top = get('top'), out = get('outer'), bot = get('bottom'), sh = get('shoes'), belt = get('belt'), bag = get('bag')
  let loose = false, longCoat = false, braces = false, hood: string | null = null, outerEase = 0

  if (top) {
    const [it, v] = top, g = it.g, k = it.id
    if (g.k === 'tee') { add(tee(c, M('top', it, v), { neck: g.neck, sleeve: g.sleeve, bottom: g.crop ? 0.2 : undefined, loose: g.loose, ease: g.ease }), k); loose = !!g.loose; if (g.collar) bands.push({ y: L + 0.02 + T + 0.014, h: 0.03, out: 0.008, bone: 'spine_03', bow: false, mat: 'top' }) }
    else if (g.k === 'shirt') add(shirt(c, M('top', it, v), g.rolled, g.short), k)
    else if (g.k === 'bodice') add(bodice(c, { neck: g.neck, sleeve: g.sleeve, bottom: g.crop ? 0.2 : 0.06, ease: 0.0055, mat: M('top', it, v) }), k)
    else if (g.k === 'hoodie') { add(tee(c, M('top', it, v), { neck: 'crew', sleeve: 'long', loose: true, ease: 0.012, bottom: g.crop ? 0.17 : -0.15 }), k); loose = !g.crop; hood = 'top' }
    else if (g.k === 'dress') {
      add(bodice(c, { neck: g.neck, sleeve: g.sleeve, bottom: 0.08, ease: 0.0048, mat: M('top', it, v) }), k)
      lofts.push({ top: 0.12, hem: hemY(g.hem), flare: g.flare, folds: g.folds, depth: g.depth, mat: M('topSkirt', it, v, THREE.DoubleSide), key: k })
      if (g.ribbon) { mats.set('ribbon', clothMat(v.p?.[4] || '#' + new THREE.Color(v.c).multiplyScalar(0.7).getHexString(), 'plain', { rough: 0.38, sheen: 0.9 })); bands.push({ y: L + 0.126, h: 0.028, out: 0.008, bone: 'mix', bow: true, mat: 'ribbon' }) }
    }
  }
  if (out) {
    const [it, v] = out, g = it.g, k = it.id
    if (g.k === 'jacket') {
      add(outer(c, M('outer', it, v), { hem: g.hem, ease: g.ease, gap: g.gap, neck: g.neck, arm: g.arm }), k); outerEase = g.ease
      if (g.long) { longCoat = true; lofts.push({ top: -0.12, hem: L - b.L1 - 0.05, flare: 0.12, folds: 9, depth: 0.005, mat: M('outerLoft', it, v, THREE.DoubleSide), key: k }) }
      if (g.belt) bands.push({ y: L + (her ? 0.11 : 0.09), h: 0.04, out: g.ease + 0.008, bone: 'mix', bow: false, mat: 'outer' })
    } else if (g.k === 'vest') { add(waistcoat(c, M('outer', it, v), g.ease), k); outerEase = g.ease ?? 0.0125 }
    else if (g.k === 'braces') { // an X at the back, straight down the front, over a plain waistband
      braces = true; M('outer', it, v)
      for (const s of [-1, 1]) add(strap(c, 'outer', { front: [s * -0.06, s * 0.075], back: [s * 0.42, s * 0.012], w: 0.026, ease: 0.0095, y0: 0.06, y1: T + 0.06 }), k + s)
    }
  }
  const shoeKind = sh && sh[0].g.k === 'shoe' ? sh[0].g.kind : 'sneakers'
  if (bot) {
    const [it, v] = bot, g = it.g, k = it.id
    if (g.k === 'pants') {
      const toAnkle = L - b.L1 - 0.075 - (shoeKind === 'tall' ? 0.2 : shoeKind === 'cowboy' ? 0.17 : shoeKind === 'biker' ? 0.13 : 0.012)
      add(trousers(c, M('bottom', it, v), toAnkle, false, { fit: g.fit, short: g.short }), `${k}:${tallShoe(shoeKind) ? shoeKind : ''}`)
      if (braces) bands.push({ y: L + 0.09, h: 0.042, out: 0.012, bone: 'pelvis', bow: false, mat: 'bottom' })
    } else if (g.k === 'skirt') lofts.push({ top: 0.1, hem: hemY(g.hem), flare: g.flare, folds: g.folds, depth: g.depth, mat: M('bottom', it, v, THREE.DoubleSide), key: k })
  }
  const soleCol = new THREE.Color(sh?.[1].c2 ?? '#2a1d15'), shoeCol = new THREE.Color(sh?.[1].c ?? '#4a2e1c')
  const sm = clothMat('#ffffff', sh?.[0].m.w === 'plain' ? 'plain' : 'leather', { rough: sh?.[0].m.rough ?? 0.45 }); sm.vertexColors = true; mats.set('shoe', sm)
  for (const s of [-1, 1]) add(shoe(c, s, shoeKind, soleCol), `shoe:${shoeKind}${s}`)
  if (belt && !loose && !longCoat && !braces && belt[0].g.k === 'belt') {
    const [it, v] = belt, g = belt[0].g, dressed = top?.[0].g.k === 'dress'
    M('belt', it, v)
    const thin = g.thin || her
    bands.push({ y: dressed ? L + 0.126 : L + (thin ? 0.1 : 0.085), h: thin ? 0.022 : g.western ? 0.042 : 0.036, out: dressed ? 0.018 : thin ? 0.014 : 0.016, bone: thin ? 'mix' : 'pelvis', bow: false, mat: 'belt', buckle: v.c2 ?? '#b99556', big: g.western })
  }
  if (bag && bag[0].g.k === 'bag') {
    const kind = bag[0].g.kind, e = Math.max(0.016, outerEase + 0.007)
    M('bagStrap', bag[0], bag[1])
    const spec = kind === 'satchel' ? { front: [0.5, -0.0065], back: [0.5, -0.0065], w: 0.032, y0: -0.12 } : kind === 'crossbody' ? { front: [0.5, -0.0065], back: [0.5, -0.0065], w: 0.02, y0: -0.04 }
      : kind === 'shoulder' ? { front: [0, -0.118], back: [0, -0.118], w: 0.024, y0: 0.12 } : { front: [0, -0.11], back: [0, -0.11], w: 0.03, y0: 0.0 }
    add(strap(c, 'bagStrap', { front: spec.front as [number, number], back: spec.back as [number, number], w: spec.w, ease: e, y0: spec.y0, y1: T + 0.08 }), `bag:${kind}:${e}`)
  }
  for (const s of ['head', 'eyes', 'neck', 'ears', 'wrist', 'bag'] as Slot[]) { const a = get(s); if (a) acc.push(a) }
  return { pieces, lofts, bands, mats, shoe: { col: shoeCol, sole: soleCol }, acc, hood }
}

/** put a rigid part on a bone, at the body surface in front of a point (marching in from the front), pushed out by `out` */
export function onSurface(o: THREE.Object3D, body: Field, sk: RealSkeleton, bone: string, x: number, y: number, out: number, dir: 'front' | 'side' = 'front') {
  body.prepare(x, y, 0, 0.3)
  let z = 0.3; while (z > -0.2 && body.eval(dir === 'front' ? x : z, y, dir === 'front' ? z : 0) > 0) z -= 0.002
  const w = dir === 'front' ? new THREE.Vector3(x, y, z + out) : new THREE.Vector3(z + out, y, 0)
  const B = sk.byName.get(bone)!; B.updateMatrixWorld(true); o.position.copy(B.worldToLocal(w)); B.add(o)
  o.castShadow = true
}

/** a lens outline (metres, centred), outer edge toward +x */
function lens(kind: string): THREE.Vector2[] {
  const P: THREE.Vector2[] = [], N = 40
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, cx = Math.cos(a), sy = Math.sin(a)
    if (kind === 'round') P.push(new THREE.Vector2(cx * 0.021, sy * 0.021))
    else if (kind === 'aviator') P.push(new THREE.Vector2(cx * 0.026 - (sy < 0 ? 0.004 * (1 - cx) : 0), sy > 0 ? sy * 0.017 : sy * 0.026 * (0.75 + 0.25 * cx)))
    else { // a rounded rectangle (square), its top outer corner swept up for a cat-eye
      const p = 6, ex = Math.sign(cx) * Math.abs(cx) ** (2 / p), ey = Math.sign(sy) * Math.abs(sy) ** (2 / p)
      P.push(new THREE.Vector2(ex * 0.026, ey * (kind === 'cateye' ? 0.017 : 0.018) + (kind === 'cateye' ? Math.max(0, ex) ** 3 * Math.max(0, ey) * 0.012 : 0)))
    }
  }
  return P
}

/** the rigid accessories: hats, sunglasses, jewellery, watches, bags, the hoodie's hood */
export function accessories(d: Dressed, sk: RealSkeleton, body: Field, b: Build, f: number, own: THREE.Material[]) {
  const T = b.torsoLen, M = <T2 extends THREE.Material>(m: T2) => (own.push(m), m)
  const add = (bone: string, o: THREE.Object3D) => { sk.byName.get(bone)!.add(o); o.traverse((x) => { x.castShadow = true }); return o }
  const metal = (c: string, rough = 0.25) => M(plain(c, rough, { metalness: 1 }))
  if (d.hood) { // a hood lying in folds behind the neck, and two drawstrings down the front
    const m = d.mats.get(d.hood)!, hood = new THREE.Group()
    const bulk = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), m); bulk.scale.set(0.105, 0.075, 0.058); bulk.position.set(0, T - 0.05, -0.1); hood.add(bulk)
    const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 10, 30), m); cowl.rotation.x = Math.PI / 2 + 0.25; cowl.scale.set(1.05, 1.2, 1); cowl.position.set(0, T - 0.012, -0.022); hood.add(cowl)
    add('spine_03', hood)
    const cord = M(plain('#efeae0', 0.8))
    for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(0.0028, 0.0028, 0.13, 6).translate(0, -0.065, 0), o = new THREE.Mesh(g, cord); onSurface(o, body, sk, 'spine_03', s * 0.032, b.legLen + 0.02 + T - 0.05, 0.018); o.rotation.x = -0.15 }
  }
  for (const [it, v] of d.acc) {
    const g = it.g
    if (g.k === 'hat') {
      const hat = new THREE.Group()
      if (g.kind === 'cap') {
        const m = M(fabricMat(it, v)), crown = new THREE.Mesh(new THREE.SphereGeometry(0.099, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), m); crown.scale.set(1, 0.84, 1.15); hat.add(crown)
        const s = new THREE.Shape(); for (let i = 0; i <= 24; i++) { const a = -Math.PI / 2 + (i / 24) * Math.PI; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * 0.088, 0.098 + Math.cos(a) * 0.085) }
        for (let i = 24; i >= 0; i--) { const a = -Math.PI / 2 + (i / 24) * Math.PI; s.lineTo(Math.sin(a) * 0.088, 0.098 + Math.cos(a) * 0.02) }
        const bill = new THREE.ExtrudeGeometry(s, { depth: 0.005, bevelEnabled: false, curveSegments: 4 }); bill.rotateX(Math.PI / 2)
        const bp = bill.attributes.position; for (let i = 0; i < bp.count; i++) bp.setY(i, bp.getY(i) - bp.getX(i) ** 2 * 2.6) // the bill curves down at the sides
        bill.computeVertexNormals(); const bm = new THREE.Mesh(bill, m); bm.rotation.x = 0.16; bm.position.y = 0.006; hat.add(bm)
        const btn = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), m); btn.position.y = 0.083; hat.add(btn)
        hat.position.set(0, 0.098 * f, -0.006 * f)
      } else if (g.kind === 'beanie') {
        const m = M(fabricMat(it, v)), dome = new THREE.Mesh(new THREE.SphereGeometry(0.104, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m); dome.scale.set(1, 1.05, 1.14); hat.add(dome)
        const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.107, 0.108, 0.045, 28, 1, true), m); cuff.scale.z = 1.14; cuff.position.y = 0.012; hat.add(cuff)
        hat.position.set(0, 0.088 * f, -0.008 * f)
      } else { // a brimmed hat: crown (pinched for felt and western), a brim that turns up at the sides (or droops, for straw), a band
        const cowboy = g.kind === 'cowboy', sun = g.kind === 'sun', R1 = cowboy ? 0.2 : sun ? 0.25 : 0.165, ch = cowboy ? 1.15 : sun ? 0.8 : 1
        const felt = M(fabricMat(it, v, THREE.DoubleSide)), ribbon = M(plain(v.c2 ?? '#211a15', 0.5))
        const crown = new THREE.LatheGeometry([[0.094, -0.004], [0.095, 0.03], [0.09, 0.07], [0.078, 0.098], [0.045, 0.106], [0.012, 0.094], [0, 0.092]].map(([x, y]) => new THREE.Vector2(x, y * ch)), 40)
        const cp = crown.attributes.position
        for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), a = Math.atan2(x, z); cp.setZ(i, z * 1.17); if (!sun) cp.setY(i, y - Math.max(0, y - 0.07 * ch) * (cowboy ? 0.7 : 0.5) * Math.exp(-((Math.abs(a) - 0.5) ** 2) / 0.05) * (z > 0 ? 1 : 0)); if (cowboy) cp.setY(i, cp.getY(i) - Math.max(0, cp.getY(i) - 0.09) * 0.6 * Math.exp(-(x * x) / 0.0006)) } // front pinch (and a western crease down the middle)
        crown.computeVertexNormals(); hat.add(new THREE.Mesh(crown, felt))
        const N = 48, R0 = 0.092, P: number[] = [], I: number[] = []
        for (let i = 0; i <= N; i++) for (let j = 0; j <= 4; j++) {
          const a = (i / N) * Math.PI * 2, r = R0 + (R1 - R0) * j / 4, k = j / 4, side = Math.abs(Math.sin(a)) ** 3
          const y = sun ? 0.004 - k * k * 0.03 + Math.sin(a * 3) * 0.004 * k : cowboy ? 0.004 + k * k * (0.01 + 0.07 * side) - k * 0.014 * Math.abs(Math.cos(a)) : 0.004 + k * k * (0.004 + 0.028 * side) - k * 0.006 * Math.max(0, Math.cos(a))
          P.push(Math.sin(a) * r, y, Math.cos(a) * r * 1.12); if (i < N && j < 4) { const A = i * 5 + j, B = A + 5; I.push(A, B, A + 1, B, B + 1, A + 1) }
        }
        const brim = new THREE.BufferGeometry(); brim.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); brim.setIndex(I); brim.computeVertexNormals(); hat.add(new THREE.Mesh(brim, felt))
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0955, 0.0962, 0.02, 40, 1, true), ribbon); band.scale.z = 1.17; band.position.y = 0.012; hat.add(band)
        hat.position.set(0, (sun ? 0.106 : 0.112) * f, -0.008 * f); hat.rotation.x = sun ? -0.05 : -0.1
      }
      hat.scale.setScalar(f); add('Head', hat)
    } else if (g.k === 'glasses') {
      const plastic = it.m.w !== 'metal', frame = plastic ? M(plain(v.c, 0.28, { clearcoat: 0.8 })) : metal(v.c, 0.2)
      const glass = M(plain(v.c2 ?? '#222', 0.05, { metalness: 0.2, transparent: true, opacity: 0.86, clearcoat: 1 })), tube = plastic ? 0.0024 : 0.0011
      const gl = new THREE.Group(), pts = lens(g.kind)
      for (const s of [-1, 1]) {
        const side = new THREE.Group(), ps = pts.map((p) => new THREE.Vector2(p.x * s, p.y))
        side.add(new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(ps), 1), glass))
        side.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ps.map((p) => new THREE.Vector3(p.x, p.y, 0)), true), 48, tube, 5, true), frame))
        side.position.set(s * 0.032, 0, 0); side.rotation.y = s * 0.12; gl.add(side)
        const tl = new THREE.Mesh(new THREE.BoxGeometry(plastic ? 0.004 : 0.0018, plastic ? 0.005 : 0.0022, 0.105), frame); tl.position.set(s * 0.067, 0.004, -0.05); tl.rotation.y = s * 0.06; gl.add(tl) // temples back to the ears
      }
      const bridge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.009, 0.008, 0.002), new THREE.Vector3(0, 0.014, 0.004), new THREE.Vector3(0.009, 0.008, 0.002)), 8, tube, 5), frame); gl.add(bridge)
      gl.position.set(0, 0.031 * f, 0.103 * f); gl.scale.setScalar(f); add('Head', gl); gl.traverse((o) => { o.castShadow = false })
    } else if (g.k === 'earrings') {
      for (const s of [-1, 1]) {
        let e: THREE.Mesh
        if (g.kind === 'pearl') e = new THREE.Mesh(new THREE.SphereGeometry(0.0038, 14, 10), M(plain(v.c, 0.15, { clearcoat: 1, sheen: 1, sheenColor: new THREE.Color('#ffd8e8') })))
        else if (g.kind === 'hoop') { e = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0012, 6, 28), metal(v.c)); e.rotation.y = Math.PI / 2; e.position.y = -0.011 }
        else e = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 10, 8), metal(v.c, 0.1))
        const o = new THREE.Group(); o.add(e); o.position.set(s * 0.0738 * f, -0.0175 * f, -0.0065 * f); add('Head', o)
      }
    } else if (g.k === 'necklace') {
      const ring = (r: number, tube: number, m: THREE.Material, y = T - 0.004, tilt = 0.6) => { const o = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 5, 56), m); o.rotation.x = Math.PI / 2 + tilt; o.position.set(0, y, 0.012); return add('spine_03', o) }
      if (g.kind === 'locket' || g.kind === 'pendant') {
        const gold = metal(v.c); ring(0.056, 0.0008, gold)
        const drop = new THREE.Mesh(new THREE.SphereGeometry(g.kind === 'locket' ? 0.009 : 0.0055, 16, 12), gold); drop.scale.set(1, g.kind === 'locket' ? 1.2 : 1.5, 0.45); onSurface(drop, body, sk, 'spine_03', 0, b.legLen + 0.02 + T - (g.kind === 'locket' ? 0.1 : 0.115), 0.007)
      } else if (g.kind === 'chain') { const gold = metal(v.c, 0.2); ring(0.062, 0.0024, gold); ring(0.07, 0.0018, gold, T - 0.02, 0.75) }
      else if (g.kind === 'pearls') {
        const parts: THREE.BufferGeometry[] = []; for (let i = 0; i < 52; i++) { const a = (i / 52) * Math.PI * 2; parts.push(new THREE.SphereGeometry(0.0042, 8, 6).translate(Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0)) }
        const o = new THREE.Mesh(mergeGeometries(parts)!, M(plain(v.c, 0.15, { clearcoat: 1, sheen: 1, sheenColor: new THREE.Color('#ffe8f0') }))); o.rotation.x = Math.PI / 2 + 0.62; o.position.set(0, T - 0.006, 0.012); add('spine_03', o)
      } else if (g.kind === 'scarf') { // a thick loop round the neck and two ends hanging down the chest
        const m = M(fabricMat(it, v)); ring(0.078, 0.022, m, T + 0.01, 0.3)
        for (const s of [-1, 1]) { const t = new THREE.Mesh(roundBox(0.07, 0.26, 0.016, 0.006, 2), m); onSurface(t, body, sk, 'spine_03', s * 0.04, b.legLen + 0.02 + T - 0.13, 0.03); t.rotation.z = s * 0.05 }
      } else { // bandana: a knot at the throat and a triangle lying on the chest
        const m = M(fabricMat(it, v, THREE.DoubleSide)); ring(0.066, 0.008, m, T + 0.005, 0.25)
        const tri = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.09, 3, 1, true).rotateY(Math.PI / 6).scale(1, 1, 0.25).rotateX(Math.PI), m); onSurface(tri, body, sk, 'spine_03', 0, b.legLen + 0.02 + T - 0.04, 0.012)
      }
    } else if (g.k === 'bracelet') { const br = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0022, 6, 28), metal(v.c)); br.rotation.x = Math.PI / 2; br.position.set(0, -b.FA + 0.025, 0); br.scale.set(0.72, 1, 1); add('lowerarm_l', br) }
    else if (g.k === 'watch') {
      const w = new THREE.Group(), bracelet = v.c2 === v.c, sport = !!g.sport
      const strap = bracelet ? metal(v.c, 0.3) : M(plain(v.c2 ?? '#3a2416', sport ? 0.7 : 0.6)), face = sport ? M(plain(v.c, 0.4)) : metal(v.c)
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.029, sport ? 0.0055 : 0.0042, 6, 28), strap); band.rotation.x = Math.PI / 2; band.scale.set(0.74, 1, sport ? 1.9 : 1.6); w.add(band)
      const r = sport ? 0.017 : 0.014, cas = new THREE.Mesh(new THREE.CylinderGeometry(r, r, sport ? 0.009 : 0.006, 24), face); cas.rotation.z = Math.PI / 2; cas.position.x = -0.022; w.add(cas)
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.002, r - 0.002, sport ? 0.0092 : 0.0062, 24), M(plain(sport ? '#1a1c20' : '#f2ead8', 0.3))); glass.rotation.z = Math.PI / 2; glass.position.x = -0.0222; w.add(glass)
      w.position.set(0, -b.FA + 0.03, 0); add('lowerarm_l', w)
    } else if (g.k === 'bag') {
      const lea = M(fabricMat(it, v)), bag = new THREE.Group()
      const [w, h, dp, x, y, z] = g.kind === 'satchel' ? [0.055, 0.18, 0.22, -0.185, -0.06, 0.01] : g.kind === 'crossbody' ? [0.045, 0.11, 0.15, -0.178, -0.0, 0.03] : g.kind === 'shoulder' ? [0.065, 0.14, 0.21, -0.18, 0.1, -0.07] : [0.06, 0.3, 0.32, -0.2, -0.1, -0.03]
      const body0 = new THREE.Mesh(roundBox(w, h, dp, Math.min(0.02, w * 0.36), 4), lea); bag.add(body0)
      if (g.kind !== 'tote') { const flap = new THREE.Mesh(roundBox(w + 0.007, h * 0.4, dp + 0.006, 0.01, 3), lea); flap.position.set(-0.003, h * 0.33, 0); bag.add(flap) }
      if (g.kind === 'shoulder' || g.kind === 'crossbody') { const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.014, 0.022), metal('#d4b06a')); clasp.position.set(-w / 2 - 0.006, h * 0.18, 0); bag.add(clasp) }
      bag.position.set(x, y, z); bag.rotation.z = 0.08; add('pelvis', bag)
    }
  }
}
