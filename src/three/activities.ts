// Small solo-or-together pastimes: fishing, campfire + marshmallows + tea, star-shell hunt, flower garden.
// All local (saved in progress.ts); nothing here touches the network.
import * as THREE from 'three'
import { ISLANDS, LAKES, POND, height, waterDepth, waterLevel } from './terrain'
import { inRidge } from './ridge'
import { getProgress, update, COLLECT_TOTAL } from '../progress'

const rnd = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

export interface Fish { name: string; rare?: boolean }
export const FISH: Record<string, Fish[]> = {
  Pond: [{ name: 'Silver minnow' }, { name: 'Golden carp' }, { name: 'Moon koi', rare: true }],
  River: [{ name: 'River trout' }, { name: 'Dusk perch' }, { name: 'Glass eel', rare: true }],
  Lake: [{ name: 'Willow bream' }, { name: 'Mirror pike' }, { name: 'Lantern fish', rare: true }],
  Sea: [{ name: 'Blue tang' }, { name: 'Sunset wrasse' }, { name: 'Pearl angelfish', rare: true }],
}
export const FISH_NAMES = Object.values(FISH).flat().map((f) => f.name)
const bodyAt = (x: number, z: number) => { if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 8) return 'Pond'; const L = LAKES.find((q) => Math.hypot(x - q.x, z - q.z) < q.r * 1.4); return L ? (L.sea ? 'Sea' : 'Lake') : 'River' }
const BLOOMS = ['#f2a0b8', '#f7d65a', '#fff4f0', '#b99be8', '#ef7d6a']
const SPOTS = (() => { // 24 star shell spots: dry, walkable, outside the ridge, fixed seed so both partners hunt the same shells
  const r = rnd(4242), out: THREE.Vector3[] = ISLANDS.map((i) => { const x = i.x + i.r * 0.2; return new THREE.Vector3(x, height(x, i.z) + 0.6, i.z) }) // one on every island
  for (let i = 0; out.length < COLLECT_TOTAL && i < 4000; i++) {
    const a = r() * 6.283, d = 25 + Math.sqrt(r()) * 255, x = Math.cos(a) * d, z = Math.sin(a) * d
    if (waterDepth(x, z) > 0 || inRidge(x, z) || out.some((p) => Math.hypot(p.x - x, p.z - z) < 30)) continue
    out.push(new THREE.Vector3(x, height(x, z) + 0.5, z))
  }
  return out
})()

export interface ActView {
  fish: 'idle' | 'wait' | 'bite'; canFish: boolean
  fire: boolean; fireNear: boolean; toasting: boolean; tea: boolean
  canWater: boolean; folk: string | null; inside: boolean; plants: number; shells: number; hint: string
}

export class Activities {
  readonly group = new THREE.Group()
  private say: (t: string) => void
  // fishing
  private fishState: 'idle' | 'wait' | 'bite' = 'idle'; private ft = 0; private spot = new THREE.Vector3(); private body = 'Pond'
  private bobber = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: '#e8503a' }))
  private line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#f4f0e0', transparent: true, opacity: 0.8 }))
  // fire
  private fire = new THREE.Group(); private light = new THREE.PointLight('#ff9a4a', 0, 14, 1.6); private flames: THREE.Mesh[] = []
  private toast = 0; private brew = 0; private nearFire = false
  // shells and garden
  private shells: THREE.InstancedMesh; private stems: THREE.InstancedMesh; private blooms: THREE.InstancedMesh
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private c = new THREE.Color()
  private hint = ''; private hintT = 0

  constructor(say: (t: string) => void) {
    this.say = say
    this.bobber.visible = this.line.visible = false; this.line.frustumCulled = false
    const log = new THREE.CylinderGeometry(0.07, 0.07, 0.9, 6).rotateZ(Math.PI / 2), wood = new THREE.MeshLambertMaterial({ color: '#5a3d28' })
    for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(log, wood); l.rotation.y = (i / 4) * Math.PI; l.position.y = 0.07 + (i % 2) * 0.1; l.castShadow = true; this.fire.add(l) }
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.2 - i * 0.04, 0.7 + i * 0.1, 7), new THREE.MeshBasicMaterial({ color: ['#ff6a2a', '#ffa83a', '#ffe27a'][i], transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }))
      f.position.y = 0.4 + i * 0.03; this.flames.push(f); this.fire.add(f)
    }
    this.light.position.y = 0.9; this.fire.add(this.light); this.fire.visible = false
    const shellGeo = new THREE.OctahedronGeometry(0.22, 0)
    this.shells = new THREE.InstancedMesh(shellGeo, new THREE.MeshBasicMaterial({ color: '#fff2a8' }), COLLECT_TOTAL); this.shells.frustumCulled = false
    this.stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.015, 0.02, 0.4, 5).translate(0, 0.2, 0), new THREE.MeshLambertMaterial({ color: '#5f9a4a' }), 40)
    this.blooms = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.11, 1).translate(0, 0.42, 0), new THREE.MeshLambertMaterial({ color: '#ffffff' }), 40)
    this.stems.frustumCulled = this.blooms.frustumCulled = false
    this.group.add(this.bobber, this.line, this.fire, this.shells, this.stems, this.blooms)
    this.shells.count = SPOTS.length
    this.layoutPlants()
  }

  // ---- helpers
  private ahead(pos: THREE.Vector3, yaw: number, d: number) { return new THREE.Vector3(pos.x + Math.sin(yaw) * d, 0, pos.z + Math.cos(yaw) * d) }
  private shore(pos: THREE.Vector3, yaw: number) { // water 2.5 to 6 m in front of you
    for (let d = 2.5; d <= 6; d += 0.7) { const p = this.ahead(pos, yaw, d); if (waterDepth(p.x, p.z) > 0.35) { p.y = waterLevel(p.x, p.z); return p } }
    return null
  }

  // ---- fishing
  fishing() { return this.fishState !== 'idle' }
  cast(pos: THREE.Vector3, yaw: number) {
    if (this.fishState !== 'idle') return this.reel()
    const p = this.shore(pos, yaw); if (!p) return this.say('Face the water first, close to the edge.')
    this.spot.copy(p); this.body = bodyAt(p.x, p.z); this.fishState = 'wait'; this.ft = 4 + Math.random() * 7
    this.bobber.visible = this.line.visible = true; this.say('Cast out. Wait for the float to dip.')
  }
  private reel() {
    if (this.fishState === 'bite') {
      const t = FISH[this.body], f = Math.random() < 0.15 ? t[2] : t[Math.floor(Math.random() * 2)]
      const fresh = !getProgress().fish[f.name]
      update((p) => { p.fish[f.name] = (p.fish[f.name] ?? 0) + 1; return p })
      this.say(`${f.rare ? 'A rare one! ' : ''}You caught a ${f.name.toLowerCase()}.${fresh ? ' New for the journal.' : ' Back it goes.'}`)
    } else this.say('Too early. The fish noticed. Try again.')
    this.fishState = 'idle'; this.bobber.visible = this.line.visible = false
  }
  stopFishing() { this.fishState = 'idle'; this.bobber.visible = this.line.visible = false }

  // ---- campfire, marshmallows, tea
  light_fire(pos: THREE.Vector3, yaw: number): THREE.Vector3 | null {
    const p = this.ahead(pos, yaw, 1.6)
    if (waterDepth(p.x, p.z) > 0 || inRidge(p.x, p.z)) { this.say('Find dry ground for a fire.'); return null }
    this.lightAt(p.x, p.z); update((s) => { s.count.fire++; return s }); this.say('The fire catches. Warm and crackling.')
    return p
  }
  /** also used for the partner's fire (their event carries the spot) */
  lightAt(x: number, z: number) { this.fire.position.set(x, height(x, z), z); this.fire.visible = true }
  putOut() { this.fire.visible = false; this.toast = this.brew = 0 }
  douse() { this.putOut(); this.say('The embers settle and go out.') }
  toastMallow() { if (!this.toast && this.nearFire) { this.toast = 3.5; this.say('Hold it close to the flame…') } }
  makeTea(inside: boolean) { if (!this.brew && (this.nearFire || inside)) { this.brew = 3; this.say('Water on to boil…') } }

  // ---- garden
  plant(pos: THREE.Vector3, yaw: number) {
    const p = this.ahead(pos, yaw, 1.2)
    if (waterDepth(p.x, p.z) > 0 || inRidge(p.x, p.z)) return this.say('Flowers need dry soil.')
    if (getProgress().plants.length >= 40) return this.say('The garden is full. It is lovely like this.')
    update((s) => { s.plants.push({ x: p.x, z: p.z, kind: s.plants.length % BLOOMS.length, water: 0 }); return s })
    this.layoutPlants(); this.say('Planted. A little water will help it along.')
  }
  waterNearest(pos: THREE.Vector3) {
    const ps = getProgress().plants; let bi = -1, bd = 3.2
    ps.forEach((p, i) => { const d = Math.hypot(p.x - pos.x, p.z - pos.z); if (d < bd && p.water < 3) { bd = d; bi = i } })
    if (bi < 0) return this.say(ps.some((p) => Math.hypot(p.x - pos.x, p.z - pos.z) < 3.2) ? 'That one is in full bloom.' : 'No flower close by to water.')
    update((s) => { s.plants[bi].water++; return s }); this.layoutPlants()
    this.say(getProgress().plants[bi].water >= 3 ? 'It opens into full bloom.' : 'A drink of water. It stands a little taller.')
  }
  private layoutPlants() {
    const ps = getProgress().plants
    ps.forEach((p, i) => {
      const k = 0.45 + p.water * 0.3
      this.m.compose(this.s.set(p.x, height(p.x, p.z), p.z), this.q.identity(), new THREE.Vector3(k, k, k)); this.stems.setMatrixAt(i, this.m); this.blooms.setMatrixAt(i, this.m)
      this.blooms.setColorAt(i, this.c.set(BLOOMS[p.kind]))
    })
    this.stems.count = this.blooms.count = ps.length
    this.stems.instanceMatrix.needsUpdate = this.blooms.instanceMatrix.needsUpdate = true
    if (this.blooms.instanceColor) this.blooms.instanceColor.needsUpdate = true
  }

  // ---- per frame
  update(dt: number, t: number, pos: THREE.Vector3, yaw: number, night: number, inside: boolean) {
    // fishing: walking away ends it; a bite dips the float, and a missed bite escapes
    if (this.fishState !== 'idle') {
      if (Math.hypot(pos.x - this.spot.x, pos.z - this.spot.z) > 9) { this.stopFishing(); this.say('You reeled in and wandered off.') }
      else {
        this.ft -= dt
        if (this.fishState === 'wait' && this.ft <= 0) { this.fishState = 'bite'; this.ft = 2.4; this.say('A bite! Reel in now.') }
        else if (this.fishState === 'bite' && this.ft <= 0) { this.fishState = 'wait'; this.ft = 4 + Math.random() * 6; this.say('It got away. The float settles again.') }
        const dip = this.fishState === 'bite' ? -0.1 + Math.sin(t * 30) * 0.03 : Math.sin(t * 2) * 0.012
        this.bobber.position.set(this.spot.x, this.spot.y + dip, this.spot.z)
        const a = this.line.geometry.attributes.position as THREE.BufferAttribute
        a.setXYZ(0, pos.x + Math.sin(yaw) * 0.5, pos.y + 1.5, pos.z + Math.cos(yaw) * 0.5); a.setXYZ(1, this.bobber.position.x, this.bobber.position.y, this.bobber.position.z); a.needsUpdate = true
      }
    }
    // fire
    const fp = this.fire.position
    this.nearFire = this.fire.visible && Math.hypot(pos.x - fp.x, pos.z - fp.z) < 3.4
    if (this.fire.visible) {
      this.light.intensity = (1.4 + Math.sin(t * 13) * 0.25 + Math.sin(t * 7.3) * 0.2) * (0.8 + night * 1.6)
      this.flames.forEach((f, i) => { f.scale.set(1 + Math.sin(t * 9 + i) * 0.12, 1 + Math.sin(t * 11 + i * 2) * 0.2, 1) })
    }
    if (this.toast > 0 && (this.toast -= dt) <= 0) { update((s) => { s.count.marshmallow++; return s }); this.say('Golden outside, soft inside. Perfect.') }
    if (this.brew > 0 && (this.brew -= dt) <= 0) { update((s) => { s.count.tea++; return s }); this.say('Tea is ready. It smells like chamomile and honey.') }
    // star shells: bob, spin, pick up
    const found = new Set(getProgress().found); let n = 0, nearest = 1e9
    SPOTS.forEach((p, i) => {
      if (found.has(i)) { this.m.makeScale(0, 0, 0) } else {
        const d = Math.hypot(p.x - pos.x, p.z - pos.z)
        if (d < 2) { update((s) => { s.found.push(i); return s }); this.say(`A star shell! ${found.size + 1} of ${COLLECT_TOTAL}.`); found.add(i) }
        nearest = Math.min(nearest, d)
        this.m.compose(this.s.set(p.x, p.y + Math.sin(t * 1.6 + i) * 0.12, p.z), this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t * 0.8 + i), new THREE.Vector3(1, 1, 1))
      }
      this.shells.setMatrixAt(n++, this.m)
    })
    this.shells.instanceMatrix.needsUpdate = true
    this.hintT -= dt; if (this.hintT <= 0) { this.hintT = 1; this.hint = nearest > 1e8 ? '' : nearest < 20 ? 'Very warm' : nearest < 55 ? 'Warm' : nearest < 120 ? 'Cool' : 'Cold' }
    void inside
  }

  view(pos: THREE.Vector3, yaw: number, inside: boolean): ActView {
    const ps = getProgress().plants
    return {
      fish: this.fishState, canFish: this.fishState !== 'idle' || !!this.shore(pos, yaw),
      fire: this.fire.visible, fireNear: this.nearFire, toasting: this.toast > 0, tea: this.brew > 0 || this.nearFire || inside,
      inside, folk: null,
      canWater: ps.some((p) => p.water < 3 && Math.hypot(p.x - pos.x, p.z - pos.z) < 3.2), plants: ps.length,
      shells: getProgress().found.length, hint: this.hint,
    }
  }
}
