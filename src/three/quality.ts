// Graphics quality: the fixed tiers of the Settings panel and the Auto governor that walks a finer ladder by frame rate.

/**
 * a quality step: pixel ratio cap, sun shadow map size (0 = off; contact shadows then take over) and reach, grass distance,
 * and `fx`, the extra effects: 0 none, 1 water reflections at low resolution every other frame plus sunbeams, 2 reflections
 * at half resolution every frame and softer shadow edges, 3 sharper reflections still (see FX)
 */
export type Tier = { pr: number; sm: number; ext: number; gf: number; fx: number }
export const TIERS: Record<'low' | 'medium' | 'high' | 'ultra', Tier> = {
  low: { pr: 1, sm: 0, ext: 22, gf: 0.7, fx: 0 }, medium: { pr: 1.25, sm: 1024, ext: 24, gf: 0.85, fx: 1 }, high: { pr: 2, sm: 2048, ext: 30, gf: 1, fx: 2 }, ultra: { pr: 2.5, sm: 4096, ext: 42, gf: 1.35, fx: 3 },
}
/** Auto's steps, best first, each a little cheaper; desktops start at 0, phones at 2, low-end phones at 3 */
export const LADDER: Tier[] = [
  { pr: 2, sm: 2048, ext: 30, gf: 1, fx: 2 }, { pr: 1.5, sm: 2048, ext: 30, gf: 1, fx: 2 }, { pr: 1.5, sm: 1024, ext: 22, gf: 1, fx: 1 }, { pr: 1.25, sm: 1024, ext: 22, gf: 0.85, fx: 0 },
  { pr: 1, sm: 1024, ext: 20, gf: 0.8, fx: 0 }, { pr: 1, sm: 0, ext: 20, gf: 0.7, fx: 0 }, { pr: 0.8, sm: 0, ext: 20, gf: 0.6, fx: 0 },
]
/** what each `fx` level costs: reflection resolution (fraction of the canvas) and every how many frames it is redrawn, sunbeam count, shadow softness (texels) */
export const FX = [
  { refl: 0, every: 1, beams: 0, soft: 1 },
  { refl: 0.3, every: 2, beams: 14, soft: 1.2 },
  { refl: 0.5, every: 1, beams: 36, soft: 2 },
  { refl: 0.62, every: 1, beams: 48, soft: 2.4 },
]

/**
 * Auto quality: measures the frame rate over 3 s windows and moves one LADDER step at a time. Down below 26 fps (not 30:
 * iPhones in Low Power Mode cap at 30 and must not be pushed down), up only after 20 s above 50 fps and never above the
 * starting step, never back to a step it had to leave again within a minute of reaching it, and never turning sun shadows
 * back on (that recompiles every material, a hitch of its own). Hitches (a frame over 0.25 s: loading, a shader compile,
 * a hidden tab) are not counted at all.
 */
export class Governor {
  start = 0; lvl = 0
  private at = 0; private n = 0; private t = 0; private prev = 0; private up = false; private good = 0; private banned = new Set<number>()
  reset(now: number) { this.lvl = this.start; this.banned.clear(); this.at = now; this.skip() }
  /** throw away the current sample (a rotation, a resume, a restored context) */
  skip() { this.n = this.t = 0; this.prev = 0 }
  /** call every frame; `count` false while the frame rate means nothing (hidden, a transition). Returns the new step, or null */
  frame(now: number, count = true): number | null {
    const d = (now - this.prev) / 1000; this.prev = now
    if (!count || d <= 0 || d > 0.25) return null
    this.n++; this.t += d
    if (this.t < 3) return null
    const fps = this.n / this.t, since = now - this.at; this.n = this.t = 0
    this.good = fps > 50 ? this.good + 3 : 0
    let to = this.lvl
    if (fps < 26 && since > 4000 && this.lvl < LADDER.length - 1) { if (this.up && since < 60000) this.banned.add(this.lvl); to = this.lvl + 1 }
    else if (this.good >= 20 && since > 20000 && this.lvl > this.start && !this.banned.has(this.lvl - 1) && (LADDER[this.lvl].sm || !LADDER[this.lvl - 1].sm)) to = this.lvl - 1
    if (to === this.lvl) return null
    this.up = to < this.lvl; this.lvl = to; this.at = now; this.good = 0
    return to
  }
}
