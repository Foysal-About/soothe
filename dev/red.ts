// Dev-only stage for the Red characters: ?who=rg|rb|both&look=<code>&view=full|face|hands|back&pose=idle|walk|sit|wave&sky=day|sunset|night
import * as THREE from 'three'
import { RedHuman } from '../src/character/real/RedHuman'
import { decodeLook, DEFAULT_LOOK, type RedId } from '../src/character/real/looks'
import { idleFrame } from '../src/three/charPreview'
import { POSTURES, clone } from '../src/character/pose'

const q = new URLSearchParams(location.search)
const who = q.get('who') ?? 'both', view = q.get('view') ?? 'full', pose = q.get('pose') ?? 'idle', sky = q.get('sky') ?? 'day', yaw = Number(q.get('yaw') ?? 0.35), T = Number(q.get('t') ?? 1.2)
const canvas = document.getElementById('c') as HTMLCanvasElement, stat = document.getElementById('s')!
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
r.setPixelRatio(1); r.setSize(innerWidth, innerHeight, false); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping
r.shadowMap.enabled = q.get('shadow') !== '0'; r.shadowMap.type = THREE.PCFSoftShadowMap
const scene = new THREE.Scene()
const looks = { day: ['#bcd6ea', '#fff3df', 2.4, '#dfeaf2', '#7c8f5a', 1.1], sunset: ['#f0b58a', '#ffbe7a', 1.9, '#f6c79a', '#6b5a48', 0.8], night: ['#1b2540', '#9fb4ff', 0.35, '#3a4a78', '#1d2430', 0.45] }[sky]!
scene.background = new THREE.Color(looks[0] as string); scene.fog = new THREE.Fog(looks[0] as string, 8, 30)
scene.add(new THREE.HemisphereLight(looks[3] as string, looks[4] as string, looks[5] as number))
const sun = new THREE.DirectionalLight(looks[1] as string, looks[2] as number); sun.position.set(3, sky === 'sunset' ? 1.6 : 5, 3.5); sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048); const SB = Number(q.get('sbox') ?? 0) // ?sbox=30: the game's shadow texel size and biases
if (SB) { Object.assign(sun.shadow.camera, { left: -SB, right: SB, top: SB, bottom: -SB, far: 200 }); sun.position.multiplyScalar(8); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04 } else { Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2.5, bottom: -0.5 }); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02 }
scene.add(sun)
const ground = new THREE.Mesh(new THREE.CircleGeometry(12, 48), new THREE.MeshStandardMaterial({ color: '#6f8a4a', roughness: 0.95 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground)
const ids: RedId[] = who === 'both' ? ['rb', 'rg'] : [who as RedId]
const rigs = ids.map((id, i) => {
  const t0 = performance.now(), code = q.get('look'), rig = new RedHuman(id, code ? decodeLook(id, Number(code)) : DEFAULT_LOOK[id], Number(q.get('q') ?? 1))
  if (q.get('hide')) rig.root.traverse((o) => { if (o.name === q.get('hide')) o.visible = false })
  rig.terrain = false; rig.root.position.x = ids.length > 1 ? (i - 0.5) * 0.85 : 0; rig.root.rotation.y = yaw; scene.add(rig.root)
  stat.textContent = (stat.textContent === 'building…' ? '' : stat.textContent + '\n') + `${id}: ${rig.red.build.tris} tris, ${Math.round(performance.now() - t0)} ms (${Math.round(rig.red.build.ms)} build)\n  ${rig.red.build.parts}`
  return rig
})
const frame = (t: number, dt: number) => {
  const f = idleFrame(t, dt, pose === 'wave' ? { n: 'wave', t: t % 2.6, d: 2.6 } : pose === 'hug' ? { n: 'hug', t: 1, d: 3 } : null)
  if (pose === 'walk') Object.assign(f, { walkW: 1, phase: t * 1.9 * Math.PI * 2 / 2, speed: 1.4, run: 0.1 })
  if (pose === 'run') Object.assign(f, { walkW: 1, phase: t * 2.8 * Math.PI, speed: 4.2, run: 1 })
  if (pose === 'sit') { f.p = clone(POSTURES.sit); f.post = 'sit' }
  if (pose === 'blink') f.blink = 1
  if (pose === 'smile') { f.p.smile = 1.1; f.p.arc = 0.8; f.p.mouth = 0.5 }
  return f
}
let t = 0
for (let i = 0; i < (pose === 'bind' ? 0 : Math.round(T * 60)); i++) { t += 1 / 60; for (const g of rigs) g.apply(frame(t, 1 / 60)) }
const h = rigs[0].height, cam = new THREE.PerspectiveCamera(view === 'face' ? 20 : 30, innerWidth / innerHeight, 0.05, 60)
const head = rigs[0].headWorld.clone()
if (view === 'face') { cam.position.set(rigs[0].root.position.x, head.y - 0.17, 0.75); cam.lookAt(rigs[0].root.position.x, head.y - 0.19, 0) }
else if (view === 'hands') { cam.position.set(0.9, h * 0.5, 1.1); cam.lookAt(0, h * 0.48, 0) }
else if (view === 'back') { cam.position.set(0, h * 0.62, -3.6); cam.lookAt(0, h * 0.5, 0) }
else if (view === 'upper') { cam.position.set(0, h * 0.82, 1.7); cam.lookAt(0, h * 0.78, 0) }
else { cam.position.set(0, h * 0.62, 3.9); cam.lookAt(0, h * 0.5, 0) }
r.render(scene, cam)
;(window as unknown as { done: boolean }).done = true
