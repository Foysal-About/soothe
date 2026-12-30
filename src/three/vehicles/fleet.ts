// Every vehicle beyond the car and the tandem, in one place: who runs each one, what goes on the wire, who sits where.
// Driven vehicles (helicopter, jeep, tractor, motorboat) follow the car's rule: whoever sits in seat 0 simulates it and
// sends its pose; the other screen follows. Timetabled rides (train, balloon) run on the wall clock on both screens, so
// only "which one and which seat" is sent. All the fields are optional in NetState (`vk vs vq vx..va`).
import * as THREE from 'three'
import type { NetState } from '../../net/state'
import { VK, type DriveIn, type Seated, type Vehicle, type VehPose } from './vehicle'

/** a ride on the clock (the train, the balloon) */
export interface Timed extends Seated { update(nowSec: number, dt: number): void }

export interface FleetPeer {
  /** the partner's vehicle and seat (0-based), or null; and whether their stream is fresh */
  seat: { kind: number; slot: number } | null
  live: boolean
}

export class Fleet {
  readonly driven: Vehicle[]
  readonly timed: Timed[]
  readonly all: Seated[]
  private owner = new Map<Vehicle, 'me' | 'remote' | 'none'>()
  /** the last driven vehicle I ran: its pose keeps going out (parked too) so a partner who arrives later sees where it is */
  private mine: Vehicle | null = null
  /** seconds the partner's stream has been silent about the vehicle they owned (its driver vanished mid-air: take over) */
  private orphanT = new Map<Vehicle, number>()
  constructor(driven: Vehicle[], timed: Timed[]) {
    this.driven = driven; this.timed = timed; this.all = [...driven, ...timed]
    for (const v of driven) this.owner.set(v, 'none')
  }
  byKind(k: number): Seated | null { return this.all.find((v) => v.kind === k) ?? null }
  isDriven(v: Seated): v is Vehicle { return this.driven.includes(v as Vehicle) }
  ownerOf(v: Vehicle) { return this.owner.get(v) ?? 'none' }

  /**
   * One frame. `me`: the vehicle and seat I am in (or null); `input`: my stick (only used for the vehicle I drive).
   * Returns a line to say when someone else took the wheel first.
   */
  update(dt: number, nowSec: number, me: { v: Seated; slot: number } | null, input: DriveIn, peer: FleetPeer, mySlotRank: number): string | null {
    let said: string | null = null
    for (const v of this.driven) {
      const iDrive = me?.v === v && me.slot === 0, theyDrive = peer.live && peer.seat?.kind === v.kind && peer.seat.slot === 0
      if (iDrive && theyDrive && mySlotRank === 1) { this.owner.set(v, 'remote'); said = 'Someone got to the controls first.' } // both jumped in at once: bf keeps it
      else if (iDrive) { this.owner.set(v, 'me'); this.mine = v }
      else if (theyDrive) { this.owner.set(v, 'remote'); if (this.mine === v) this.mine = null }
      // the partner owned it and has gone quiet (closed the tab mid-flight): this screen takes over and brings it down gently
      let own = this.owner.get(v)!
      if (own === 'remote' && !theyDrive) { const t = (this.orphanT.get(v) ?? 0) + dt; this.orphanT.set(v, t); if (t > 1.5 && !peer.live) { this.owner.set(v, 'none'); own = 'none' } } else this.orphanT.set(v, 0)
      v.update(dt, iDrive && own === 'me' ? input : null, own !== 'remote')
    }
    for (const v of this.timed) v.update(nowSec, dt)
    return said
  }

  /** what goes out in my state message */
  payload(me: { v: Seated; slot: number } | null): Partial<NetState> {
    const out: Partial<NetState> = me ? { vk: me.v.kind, vs: me.slot + 1 } : {}
    const v = this.mine
    if (v && this.owner.get(v) === 'me') { const p = v.pose(), m = v.extra(); Object.assign(out, { vq: v.kind, vx: p.x, vy: p.y, vz: p.z, vw: p.yaw, vv: p.v, vp: p.p, vr: p.r, va: p.a }, m === undefined ? {} : { vm: m }) }
    return out
  }
  /** a key that changes whenever my seat changes (sent at once, not on the next tick) */
  sendKey(me: { v: Seated; slot: number } | null) { return me ? `${me.v.kind}.${me.slot}` : '-' }
  /** the partner's message: follow the vehicle they run (unless I am driving it) */
  receive(s: NetState) {
    if (s.vq === undefined || s.vx === undefined || s.vz === undefined) return
    const v = this.driven.find((d) => d.kind === s.vq); if (!v) return
    if (this.owner.get(v) === 'me' && this.mine === v && !(s.vk === v.kind && s.vs === 1)) return // I run it; their echo of an old pose loses
    const pose: VehPose = { x: s.vx, y: s.vy ?? 0, z: s.vz, yaw: s.vw ?? 0, v: s.vv ?? 0, p: s.vp ?? 0, r: s.vr ?? 0, a: s.va ?? 0 }
    v.receive(pose); if (s.vm !== undefined) v.takeExtra(s.vm); this.owner.set(v, 'remote'); if (this.mine === v) this.mine = null
  }
  /** I moved it without driving it (called it over, parked it): this screen runs it and sends where it is */
  claim(v: Vehicle) { this.owner.set(v, 'me'); this.mine = v }
  /** which seat to take: the driver's if it is free, else the first seat the partner is not in */
  seatFor(v: Seated, peer: FleetPeer): number {
    const taken = peer.live && peer.seat?.kind === v.kind ? peer.seat.slot : -1
    for (let i = 0; i < v.slots; i++) if (i !== taken) return i
    return -1
  }
  /** the nearest vehicle you could climb into from x,z (within `reach` metres) */
  nearest(x: number, z: number, reach = 3): { v: Seated; d: number } | null {
    let best: { v: Seated; d: number } | null = null
    for (const v of this.all) { const d = v.distTo(x, z); if (d < reach && (!best || d < best.d)) best = { v, d } }
    return best
  }
  /** back to their homes (leaving the world, a fresh start) */
  reset() { for (const v of this.driven) { v.goHome(); this.owner.set(v, 'none') } this.mine = null }
  /** groups to add to the scene / hide while away */
  get groups(): THREE.Object3D[] { return this.all.map((v) => v.group) }
  static readonly KINDS = VK
}
