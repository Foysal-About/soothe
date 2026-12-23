// Long Mere (the lake district in the south-east corner): where things stand and what there is to do. Plain data in the
// main bundle; the meshes are mereScene.ts, a lazy chunk.
import type { RealmSpot } from '../realms/types'
import { MERE } from '../outer'
import { LAKES, addDeck, height } from '../terrain'

/** a point `r` metres from the lake's middle at angle `a` (x = cos, z = sin), facing the middle */
const at = (a: number, r: number) => ({ x: MERE.x + Math.cos(a) * r, z: MERE.z + Math.sin(a) * r, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) })

/** log cabins on the dry shore, each facing the water */
export const CABINS = [at(0.1, 58), at(0.75, 59), at(4.62, 60), at(2.55, 61), at(5.45, 48)]
/** jetties: they start a couple of metres up the bank and run `len` metres out over the water, toward the middle */
export const JETTIES = [{ ...at(1.2, 47), len: 22 }, { ...at(3.2, 43), len: 20 }]
export const CAMP = at(5.9, 50)
export const TREEHOUSE = at(2.2, 72)
export const HERON = at(0.4, 47)
export const LILIES = at(4.4, 44)

export const MERE_HELIPAD = { ...at(4.9, 70), yaw: 0 }
/** the motorboat's mooring: beside the end of the first jetty, in deep enough water, bow toward the middle */
export const MOTORBOAT_SPOT = (() => {
  const j = JETTIES[0], ex = j.x + Math.sin(j.yaw) * (j.len - 2), ez = j.z + Math.cos(j.yaw) * (j.len - 2)
  return { x: ex + Math.cos(j.yaw) * 3, z: ez - Math.sin(j.yaw) * 3, yaw: j.yaw }
})()

/** near the far end of a jetty, out over the water (where its sit spot is) */
const jettyEnd = (j: (typeof JETTIES)[number]) => ({ x: j.x + Math.sin(j.yaw) * (j.len - 1.6), z: j.z + Math.cos(j.yaw) * (j.len - 1.6) })
// the boards are walkable: the jetties at the scene's deck height, and the treehouse floor up in the oak (the ladder spot climbs it)
{ const deckY = LAKES.find((l) => l.name === 'Long Mere')!.level + 0.35
  for (const j of JETTIES) addDeck(j.x + Math.sin(j.yaw) * j.len / 2, j.z + Math.cos(j.yaw) * j.len / 2, j.yaw, j.len / 2, 0.95, deckY) }
// the scene's footing (yaw 0, ±1 m), taken before the floor exists
const T = TREEHOUSE, ty = (() => { const c = 1, s = 0; let lo = height(T.x, T.z); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) lo = Math.min(lo, height(T.x + a * c + b * s, T.z - a * s + b * c)); return lo })()
/** the treehouse floor's top and a spot on it by the ladder */
export const TREEHOUSE_FLOOR = { y: ty + 4.8, x: T.x + Math.sin(T.yaw) * 1.3, z: T.z + Math.cos(T.yaw) * 1.3, yaw: T.yaw + Math.PI }
addDeck(T.x, T.z, T.yaw, 2.05, 2.05, TREEHOUSE_FLOOR.y)

export const MERE_SPOTS: RealmSpot[] = [
  { key: 'mere-treehouse', x: TREEHOUSE.x + Math.sin(TREEHOUSE.yaw) * 3, z: TREEHOUSE.z + Math.cos(TREEHOUSE.yaw) * 3, r: 2.6, kind: 'find', label: 'The treehouse', note: 'Someone built a little house up in the old oak. There is a ladder, and a view.' },
  { key: 'mere-heron', x: HERON.x, z: HERON.z, r: 3, kind: 'find', label: 'Heron point', note: 'A grey heron stands perfectly still in the shallows. So can you.' },
  { key: 'mere-lilies', x: LILIES.x, z: LILIES.z, r: 3, kind: 'find', label: 'The lily bay', note: 'Water lilies, open to the sky. A dragonfly rests on one.' },
  { key: 'mere-jetty-a', ...jettyEnd(JETTIES[0]), r: 2, kind: 'sit', label: 'Sit at the end of the jetty', yaw: JETTIES[0].yaw },
  { key: 'mere-jetty-b', ...jettyEnd(JETTIES[1]), r: 2, kind: 'sit', label: 'Sit at the end of the jetty', yaw: JETTIES[1].yaw },
  { key: 'mere-ladder', x: TREEHOUSE.x + Math.sin(TREEHOUSE.yaw) * 2.7, z: TREEHOUSE.z + Math.cos(TREEHOUSE.yaw) * 2.7, r: 1.7, kind: 'use', label: 'Climb the ladder' },
  { key: 'mere-camplog', x: CAMP.x + Math.cos(CAMP.yaw) * 2.2, z: CAMP.z - Math.sin(CAMP.yaw) * 2.2, r: 1.8, kind: 'sit', label: 'Sit by the fire ring', yaw: CAMP.yaw - Math.PI / 2 },
  { key: 'mere-campfire', x: CAMP.x, z: CAMP.z + 1.6, r: 2.2, kind: 'use', label: 'Light the campfire' },
  { key: 'mere-skip', x: JETTIES[1].x, z: JETTIES[1].z, r: 2.2, kind: 'use', label: 'Skip a stone' },
]
