// Dev-only: the real Game with a Red body as the player and the other Red beside them, framed close.
// ?me=rg|rb&sky=day|sunset|night&wx=clear|rain&cy=<camera yaw offset>&d=<camera distance>&walk=1
import * as THREE from 'three'
import { Game } from '../src/three/game'
import { setSettings } from '../src/settings'
import { RedHuman } from '../src/character/real/RedHuman'
import { DEFAULT_LOOK, type RedId } from '../src/character/real/looks'
import { idleFrame } from '../src/three/charPreview'
import { height } from '../src/three/terrain'

const q = new URLSearchParams(location.search), me = (q.get('me') ?? 'rg') as RedId, other: RedId = me === 'rg' ? 'rb' : 'rg'
setSettings({ sky: (q.get('sky') ?? 'day') as 'day', weather: (q.get('wx') ?? 'clear') as 'clear', quality: (q.get('ql') ?? 'high') as 'high', cycle: false })
const g = new Game(document.getElementById('c') as HTMLCanvasElement, new Proxy({}, { get: () => () => {} }) as never) as unknown as Record<string, any>
g.equip(me)
const o = new RedHuman(other, DEFAULT_LOOK[other]); g.scene.add(o.root); o.ground = height
let t = 0
const tick = () => {
  t += 1 / 60
  const c = g.ctl, yaw = c.yaw, rx = Math.cos(yaw), rz = -Math.sin(yaw)
  o.root.position.set(c.pos.x + rx * 0.75, 0, c.pos.z + rz * 0.75); o.root.position.y = height(o.root.position.x, o.root.position.z); o.root.rotation.y = yaw - 0.35
  o.apply(idleFrame(t, 1 / 60, null))
  if (q.get('d')) g.cam.dist = Number(q.get('d')); if (q.get('p')) g.cam.pitch = Number(q.get('p')) // otherwise the game's own camera
  g.cam.yaw = yaw + Math.PI + Number(q.get('cy') ?? 0.5)
  requestAnimationFrame(tick)
}
tick()
