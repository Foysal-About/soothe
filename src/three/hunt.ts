import * as THREE from 'three'
import { rng } from './noise'
import { POND, height, slope, waterLevel } from './terrain'
import { DOCK, GARDEN, PASTURE, SCENIC, SWING, cottageWorld, inCottage } from './landmarks'
import { inRidge } from './ridge'
import { VILLAGE } from './village'
import { GROTTO, OUTLET, inCave } from './caves'
import { HOLLOW_GATE } from './hollow'

// The daily treasure hunt. Everyone gets the same hunt on the same (UTC) day: three riddles, each pointing at a landmark,
// then an X to dig at near the last one and a chest that opens with both of you beside it. The souvenir inside goes in
// the journal. Progress is shared in the optional `ht` state field (the higher stage wins); nothing is stored online.

export interface Souvenir { key: string; name: string; icon: string; note: string }
export const SOUVENIRS: Souvenir[] = [
  { key: 'seaglass', name: 'Sea-glass heart', icon: '💚', note: 'Worn smooth by a hundred tides.' },
  { key: 'compass', name: 'Brass compass', icon: '🧭', note: 'It always points a little toward home.' },
  { key: 'edelweiss', name: 'Pressed edelweiss', icon: '🌼', note: 'Kept between two pages of a letter.' },
  { key: 'musicbox', name: 'Tiny music box', icon: '🎶', note: 'Three notes, then a pause, then three more.' },
  { key: 'pebble', name: 'Painted pebble', icon: '🪨', note: 'Someone painted two small stars on it.' },
  { key: 'quill', name: 'Feather quill', icon: '🪶', note: 'For writing in the journal you share.' },
  { key: 'starmap', name: 'Star map', icon: '🗺️', note: 'The summer sky, drawn by hand.' },
  { key: 'crane', name: 'Paper crane', icon: '🕊️', note: 'Folded from an old love letter.' },
  { key: 'honey', name: 'Jar of wild honey', icon: '🍯', note: 'From the meadow, sealed with wax.' },
  { key: 'lantern', name: 'Lantern charm', icon: '🏮', note: 'A little light to find each other by.' },
  { key: 'acorn', name: 'Acorn whistle', icon: '🌰', note: 'Paapie comes running when you blow it.' },
  { key: 'moonstone', name: 'Moonstone', icon: '🌙', note: 'It glows faintly when you hold hands.' },
  { key: 'shell', name: 'Spiral shell', icon: '🐚', note: 'Hold it up and hear the lake.' },
  { key: 'ring', name: 'Woven grass ring', icon: '💍', note: 'Plaited by someone with patient fingers.' },
]

interface Site { key: string; x: number; z: number; clue: string }
/** a dry spot near (x, z) on the side facing the world's middle (for landmarks that sit in or over water) */
const shore = (x: number, z: number, r: number) => { for (let rr = r; rr < r + 30; rr += 1) for (let k = 0; k < 24; k++) { const a = Math.atan2(-z, -x) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.26, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr; if (waterLevel(px, pz) < -1e5 && slope(px, pz) < 0.5) return { x: px, z: pz } } return { x, z } }
export const SITES: Site[] = (() => {
  const porch = cottageWorld(1.0, 5.0), pond = shore(POND.x, POND.z, POND.r + 4), look = SCENIC.filter((s) => s.kind === 'lookout'), pic = SCENIC.filter((s) => s.kind === 'picnic')
  const out: Site[] = [
    { key: 'swing', x: SWING.x, z: SWING.z, clue: 'Two can fly here without wings, under the oldest tree by the water.' },
    { key: 'dock', ...shore(DOCK.x, DOCK.z, 3), clue: 'Wooden boards over the river, where a boat waits for two rowers.' },
    { key: 'pasture', x: PASTURE.x, z: PASTURE.z, clue: 'Count the woolly clouds that walk on the grass.' },
    { key: 'garden', x: GARDEN.x, z: GARDEN.z, clue: 'Through the rose arch, where a heart is planted in red.' },
    { key: 'porch', ...porch, clue: 'Where the porch light waits for you both to come home.' },
    { key: 'pond', ...pond, clue: 'Lotus flowers and lily pads, and an old fisher who never hurries.' },
    { key: 'grotto', x: GROTTO.x, z: GROTTO.z, clue: 'Glowworms keep a sky of their own beneath the stone.' },
    { key: 'outlet', x: OUTLET.x, z: OUTLET.z, clue: 'A small cave where the old passage comes up for air.' },
    { key: 'village', x: VILLAGE.x, z: VILLAGE.z, clue: 'Linden trees, open doors, and a well at the heart of it all.' },
    { key: 'jungle', x: HOLLOW_GATE.x, z: HOLLOW_GATE.z, clue: 'Where the red trail slips under a green roof.' },
    ...look.slice(0, 3).map((s, i) => ({ key: `look${i}`, x: s.x, z: s.z, clue: `High on ${s.name}, with the whole world at your feet.` })),
    ...pic.slice(0, 2).map((s, i) => ({ key: `pic${i}`, x: s.x, z: s.z, clue: `${s.name.replace(/ picnic$/, '')}: a bench where a picnic would be perfect.` })),
  ]
  return out
})()

export const huntDay = (now = Date.now()) => Math.floor(now / 86400000)
/** the day's hunt: three landmarks in order, then where to dig (8 to 14 m from the last, on open dry ground) */
export function huntFor(day: number) {
  const R = rng(day * 7919 + 13), pool = [...SITES], stops: Site[] = []
  while (stops.length < 3 && pool.length) stops.push(pool.splice(Math.floor(R() * pool.length), 1)[0])
  const last = stops[stops.length - 1]; let dig = { x: last.x + 9, z: last.z }
  for (let k = 0; k < 60; k++) {
    const a = R() * Math.PI * 2, d = 8 + R() * 6, x = last.x + Math.cos(a) * d, z = last.z + Math.sin(a) * d
    if (waterLevel(x, z) < -1e5 && slope(x, z) < 0.4 && !inCottage(x, z) && !inRidge(x, z) && !inCave(GROTTO, x, z) && !inCave(OUTLET, x, z)) { dig = { x, z }; break }
  }
  return { stops, dig, souvenir: SOUVENIRS[((day % SOUVENIRS.length) + SOUVENIRS.length) % SOUVENIRS.length] }
}

/** stages: 0, 1, 2 = following clue n; 3 = dig at the X; 4 = the chest is up; 5 = opened */
export interface HuntView { stage: number; clue: string; warmth: string; dig: boolean; open: boolean; wait: string; souvenir: Souvenir; done: boolean }

export class Hunt {
  readonly group = new THREE.Group()
  day = huntDay(); stage = 0
  private plan = huntFor(this.day)
  private chest = new THREE.Group(); private lid = new THREE.Group(); private mark = new THREE.Group(); private hint: THREE.Sprite
  private rise = 0
  /** said aloud: the next clue, finding the chest, the souvenir */
  onSay?: (s: string) => void
  /** the chest opened (both screens): award the souvenir */
  onOpen?: (s: Souvenir, day: number) => void

  constructor(saved?: { day: number; stage: number }) {
    if (saved && saved.day === this.day) this.stage = Math.max(0, Math.min(5, saved.stage))
    const wood = new THREE.MeshLambertMaterial({ color: '#7a4e2e' }), band = new THREE.MeshLambertMaterial({ color: '#c9a04a' })
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; return o }
    this.chest.add(box(0.7, 0.38, 0.45, wood, 0, 0.19, 0), box(0.72, 0.05, 0.47, band, 0, 0.3, 0), box(0.08, 0.12, 0.03, band, 0, 0.3, 0.24))
    this.lid.position.set(0, 0.38, -0.225); this.lid.add(box(0.7, 0.12, 0.45, wood, 0, 0.06, 0.225)); this.chest.add(this.lid)
    // the X: two crossed lines of pale stones
    const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.09, 0), new THREE.MeshLambertMaterial({ color: '#e8e0cc', flatShading: true }), 14), m4 = new THREE.Matrix4()
    for (let i = 0; i < 14; i++) { const t = ((i % 7) - 3) * 0.17, a = i < 7 ? Math.PI / 4 : -Math.PI / 4; stones.setMatrixAt(i, m4.makeTranslation(Math.cos(a) * t, 0.03, Math.sin(a) * t)) }
    this.mark.add(stones)
    const cv = document.createElement('canvas'); cv.width = cv.height = 64
    const x = cv.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,226,140,0.95)'); g.addColorStop(1, 'rgba(255,200,90,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64)
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace
    this.hint = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    this.hint.scale.setScalar(1.6)
    this.group.add(this.chest, this.mark, this.hint)
    this.place()
  }

  private target() { return this.stage < 3 ? this.plan.stops[this.stage] : this.plan.dig }
  private place() {
    const d = this.plan.dig, y = height(d.x, d.z)
    this.chest.position.set(d.x, y, d.z); this.mark.position.set(d.x, y, d.z)
  }
  private advance(to: number, quiet = false) {
    if (to <= this.stage) return
    this.stage = to
    if (quiet) return
    if (to < 3) this.onSay?.(`A little golden mark here. Next clue: ${this.plan.stops[to].clue}`)
    else if (to === 3) this.onSay?.('The last mark. X marks the spot, somewhere close by. Look for pale stones and dig.')
    else if (to === 4) this.onSay?.('A chest! Open it together.')
  }

  /** what the partner's screen says (`ht`): same day, take the higher stage */
  receive(ht: number | undefined) {
    if (ht === undefined) return
    const day = Math.floor(ht / 8), st = ht % 8
    if (day !== this.day % 1000 || st <= this.stage) return
    const opened = st >= 5 && this.stage < 5
    this.advance(Math.min(5, st), true)
    if (st === 4) this.onSay?.('Your person dug up the chest. Go and open it together.')
    else if (st < 4) this.onSay?.(`Your person found the next mark. ${this.view(null, null, null).clue}`)
    if (opened) this.onOpen?.(this.plan.souvenir, this.day)
  }
  /** the optional state field: only once today's hunt has started */
  payload() { return this.stage > 0 ? { ht: (this.day % 1000) * 8 + this.stage } : {} }

  /** dig at the X (the controller has already crouched and reached) */
  dig() { if (this.stage === 3) this.advance(4) }
  open(alone: boolean) {
    if (this.stage !== 4) return false
    this.advance(5, true); this.onOpen?.(this.plan.souvenir, this.day)
    this.onSay?.(`${alone ? 'Inside' : 'Together you lift the lid. Inside'}: ${this.plan.souvenir.icon} ${this.plan.souvenir.name}. ${this.plan.souvenir.note}`)
    return true
  }

  /** per frame: a new day starts a new hunt; reaching a mark moves you on; the chest rises and opens */
  update(dt: number, t: number, me: THREE.Vector3) {
    const day = huntDay()
    if (day !== this.day) { this.day = day; this.plan = huntFor(day); this.stage = 0; this.rise = 0; this.place() }
    const tg = this.target(), d = Math.hypot(tg.x - me.x, tg.z - me.z)
    if (this.stage < 3 && d < 5) this.advance(this.stage + 1)
    // the hint: a soft glow over the next mark once you are close, the X while digging is next
    this.hint.visible = this.stage < 3 && d < 14
    if (this.hint.visible) { this.hint.position.set(tg.x, height(tg.x, tg.z) + 1.2 + Math.sin(t * 2) * 0.1, tg.z); this.hint.material.opacity = 0.5 + 0.3 * Math.sin(t * 3) }
    this.mark.visible = this.stage === 3
    this.rise += ((this.stage >= 4 ? 1 : 0) - this.rise) * (1 - Math.exp(-dt * 2.5))
    this.chest.visible = this.rise > 0.01
    this.chest.position.y = height(this.plan.dig.x, this.plan.dig.z) - 0.45 * (1 - this.rise)
    this.lid.rotation.x += ((this.stage >= 5 ? -1.9 : 0) - this.lid.rotation.x) * (1 - Math.exp(-dt * 3))
  }

  /** for the HUD. `pal` is the partner's position when they are online here, `palName` their name */
  view(me: THREE.Vector3 | null, pal: THREE.Vector3 | null, palName: string | null): HuntView {
    const tg = this.target(), d = me ? Math.hypot(tg.x - me.x, tg.z - me.z) : 999, chest = this.plan.dig
    const near = (p: THREE.Vector3 | null) => !!p && Math.hypot(p.x - chest.x, p.z - chest.z) < 3.5
    const warmth = this.stage >= 5 ? '' : d < 8 ? 'Very close!' : d < 25 ? 'Warm' : d < 70 ? 'Getting warmer' : 'Cold'
    const clue = this.stage < 3 ? this.plan.stops[this.stage].clue : this.stage === 3 ? 'X marks the spot, close to the last mark. Look for pale stones.' : this.stage === 4 ? 'The chest is up. Open it together.' : `Found today: ${this.plan.souvenir.icon} ${this.plan.souvenir.name}. A new hunt tomorrow.`
    const open = this.stage === 4 && near(me) && (!pal || near(pal))
    return { stage: this.stage, clue, warmth, dig: this.stage === 3 && !!me && Math.hypot(me.x - chest.x, me.z - chest.z) < 2, open, wait: this.stage === 4 && near(me) && pal && !near(pal) ? `Wait for ${palName ?? 'your person'}` : '', souvenir: this.plan.souvenir, done: this.stage >= 5 }
  }
  /** where to dig, for walking there */
  get digSpot() { return this.plan.dig }
}
