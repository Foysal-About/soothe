// Every destination you can travel to. Only the small land modules are in the main bundle; each scene is its own lazy chunk.
import type { RealmInfo } from './types'
import { ALPS } from './alps'
import { PEAKS } from './peaks'
import { ISLES } from './isles'
import { SAKURA } from './sakura'
import { CITY } from './city'
import { MISTWOOD } from './mistwood'

export const REALMS: RealmInfo[] = [ALPS, PEAKS, ISLES, SAKURA, CITY, MISTWOOD]
export const realmById = (id: number) => REALMS.find((r) => r.id === id) ?? null
export type { RealmInfo, RealmScene, RealmSpot, RealmZone } from './types'
