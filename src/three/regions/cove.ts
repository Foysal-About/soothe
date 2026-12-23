// Palm Cove (north-west corner): plain data for the main bundle. The meshes are coveScene.ts (lazy).
import type { RealmSpot } from '../realms/types'
import { COVE, COVE_ISLE } from '../outer'
import { addDeck, landHeight } from '../terrain'

/** a point on the cove's sand, `a` radians round the lagoon and `r` metres from its middle */
const at = (a: number, r: number) => ({ x: COVE.x + Math.cos(a) * r, z: COVE.z + Math.sin(a) * r })

/** a flat stretch of beach on the landward side, clear of the bar, the huts and the loungers */
export const COVE_HELIPAD = { x: -265, z: -268, yaw: -2.4 }
/** angles round the lagoon (radians, 0 = +x) where the scene puts things; the landward side is 0..1.6 */
export const COVE_AT = { pier: 0.1, tiki: 0.3, hammock: -0.25, loungers: [1.05, 1.5] as const, huts: [1.65, 2.0] as const }
/** the heading (yaw) that looks from the shore at angle a out over the lagoon */
const facing = (a: number) => -Math.PI / 2 - a
const PIER_END = at(COVE_AT.pier, 66), TIKI = at(COVE_AT.tiki, 79), HAM = at(COVE_AT.hammock, 82), BOTTLE = at(1.35, 78), CLAM = at(0.55, 30)

export const COVE_SPOTS: RealmSpot[] = [
  { key: 'tiki', x: TIKI.x, z: TIKI.z, r: 2.4, kind: 'use', label: 'Order a warm cocoa', mug: true },
  { key: 'hammock', x: HAM.x, z: HAM.z, r: 1.8, kind: 'sit', label: 'Sit in the hammock', yaw: facing(COVE_AT.hammock) },
  { key: 'pier', x: PIER_END.x, z: PIER_END.z, r: 1.8, kind: 'sit', label: 'Sit on the pier', yaw: facing(COVE_AT.pier) },
  { key: 'isle-chest', x: COVE_ISLE.x + 2, z: COVE_ISLE.z - 1.5, r: 2, kind: 'find', label: 'A half-buried chest', note: 'Sand, shells and a note inside: "For whoever swam all this way."' },
  { key: 'message-bottle', x: BOTTLE.x, z: BOTTLE.z, r: 2, kind: 'find', label: 'A message in a bottle', note: 'The ink has run, but you can still read "wish you were here".' },
  { key: 'giant-clam', x: CLAM.x, z: CLAM.z, r: 3, kind: 'find', label: 'The giant clam', note: 'Down on the reef, a clam as big as a bathtub, slowly breathing.' },
]

// the pier is walkable: the same boards the scene builds (from 2.5 m up the sand, 24 m out over the lagoon)
{ const a = COVE_AT.pier, pt = (rr: number) => ({ x: COVE.x + Math.cos(a) * rr, z: COVE.z + Math.sin(a) * rr })
  let r0 = 38; while (r0 < 140 && landHeight(pt(r0).x, pt(r0).z) < COVE.level) r0 += 0.5
  r0 += 2.5; const p0 = pt(r0), deckY = Math.max(COVE.level + 0.65, landHeight(p0.x, p0.z) + 0.12), mid = pt(r0 - 12)
  addDeck(mid.x, mid.z, Math.atan2(-Math.cos(a), -Math.sin(a)), 12.2, 1.1, deckY) }
