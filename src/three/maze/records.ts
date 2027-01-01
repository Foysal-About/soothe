// Silent Maze's records on this device: runs, escapes, deaths and the best escape time per map and difficulty (the
// `facility` field holds the last map's id).
const KEY = 'soothe-maze'
export interface Records { runs: number; escapes: number; deaths: number; best: Record<string, number>; last: { facility: string; diff: string } }
const EMPTY: Records = { runs: 0, escapes: 0, deaths: 0, best: {}, last: { facility: 'scp', diff: 'hunted' } }

/** whatever is stored is whitelisted and clamped */
export function cleanRecords(raw: unknown): Records {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const n = (v: unknown) => (typeof v === 'number' && isFinite(v) && v >= 0 ? Math.floor(v) : 0)
  const best: Record<string, number> = {}
  if (o.best && typeof o.best === 'object') for (const [k, v] of Object.entries(o.best as Record<string, unknown>)) if (/^[a-z]+:[a-z]+$/.test(k) && typeof v === 'number' && v > 0 && v < 1e6) best[k] = v
  const l = (o.last && typeof o.last === 'object' ? o.last : {}) as Record<string, unknown>
  return { runs: n(o.runs), escapes: n(o.escapes), deaths: n(o.deaths), best, last: { facility: typeof l.facility === 'string' ? l.facility.slice(0, 20) : EMPTY.last.facility, diff: typeof l.diff === 'string' ? l.diff.slice(0, 20) : EMPTY.last.diff } }
}
export function records(): Records { try { return cleanRecords(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { return { ...EMPTY, best: {} } } }
export function saveRecords(f: (r: Records) => void) { const r = records(); f(r); try { localStorage.setItem(KEY, JSON.stringify(r)) } catch { /* private mode: this visit only */ } return r }
export const bestKey = (facility: string, diff: string) => `${facility}:${diff}`
export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
