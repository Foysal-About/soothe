import type { Item, Variant } from '../character/real/catalog'

/** a flat drawing of what an item is, filled with its colourway (the shop's thumbnails: no 3D render per item) */
const P: Record<string, string> = {
  tee: 'M17 8 L9 12 L5 20 L11 23 L13 19 L13 41 L35 41 L35 19 L37 23 L43 20 L39 12 L31 8 Q24 13 17 8 Z',
  tank: 'M18 7 L18 14 Q15 19 14 24 L14 41 L34 41 L34 24 Q33 19 30 14 L30 7 L27 7 Q24 14 21 7 Z',
  long: 'M17 8 L10 11 L6 40 L11 41 L14 22 L14 42 L34 42 L34 22 L37 41 L42 40 L38 11 L31 8 Q24 13 17 8 Z',
  shirt: 'M17 8 L10 11 L6 40 L11 41 L14 22 L14 42 L34 42 L34 22 L37 41 L42 40 L38 11 L31 8 L24 16 Z M24 16 L24 42',
  crop: 'M17 10 L9 14 L6 21 L12 23 L13 21 L14 30 L34 30 L35 21 L36 23 L42 21 L39 14 L31 10 Q24 15 17 10 Z',
  hoodie: 'M16 10 Q24 2 32 10 L39 12 L43 40 L37 41 L35 24 L35 42 L13 42 L13 24 L11 41 L5 40 L9 12 Z M19 31 L29 31 L30 37 L18 37 Z',
  dress: 'M18 6 L18 12 Q15 15 16 20 L19 22 Q12 34 9 43 L39 43 Q36 34 29 22 L32 20 Q33 15 30 12 L30 6 L27 6 Q24 11 21 6 Z',
  jacket: 'M17 7 L9 11 L6 41 L12 41 L14 22 L14 41 L22 41 L22 22 L18 12 Z M31 7 L39 11 L42 41 L36 41 L34 22 L34 41 L26 41 L26 22 L30 12 Z',
  coat: 'M17 5 L9 9 L6 38 L12 38 L14 20 L13 44 L22 44 L22 20 L18 10 Z M31 5 L39 9 L42 38 L36 38 L34 20 L35 44 L26 44 L26 20 L30 10 Z',
  vest: 'M17 8 Q15 14 14 18 L14 40 L23 42 L23 24 L18 9 Z M31 8 Q33 14 34 18 L34 40 L25 42 L25 24 L30 9 Z',
  braces: 'M15 6 L18 6 L18 40 L15 40 Z M30 6 L33 6 L33 40 L30 40 Z M12 38 L36 38 L36 42 L12 42 Z',
  pants: 'M14 6 L34 6 L37 44 L27 44 L24 18 L21 44 L11 44 Z',
  shorts: 'M13 10 L35 10 L38 32 L27 33 L24 20 L21 33 L10 32 Z',
  skirt: 'M16 8 L32 8 L33 13 Q39 30 41 40 L7 40 Q9 30 15 13 Z',
  sneaker: 'M6 30 L8 20 L16 20 Q20 26 28 26 L40 28 Q44 30 43 34 L43 37 L6 37 Z',
  boot: 'M12 8 L24 8 L25 24 Q28 28 37 29 Q43 30 42 35 L42 39 L10 39 L11 24 Z',
  tall: 'M14 3 L25 3 L25 26 Q28 30 37 31 Q43 32 42 36 L42 40 L12 40 L13 26 Z',
  heel: 'M6 26 Q10 22 15 26 Q22 32 34 30 L43 33 L42 35 L30 36 L12 36 L12 44 L9 44 L9 34 Q6 30 6 26 Z',
  sandal: 'M6 33 L43 33 L43 37 L6 37 Z M14 33 L16 25 L19 33 M26 33 L28 26 L31 33',
  hat: 'M4 31 Q24 38 44 31 Q41 27 34 27 L33 15 Q24 10 15 15 L14 27 Q7 27 4 31 Z',
  cowboy: 'M2 26 Q8 33 24 33 Q40 33 46 26 Q42 30 34 27 L33 13 Q28 16 24 13 Q20 16 15 13 L14 27 Q6 30 2 26 Z',
  sun: 'M2 30 Q24 40 46 30 Q40 25 32 26 L31 18 Q24 14 17 18 L16 26 Q8 25 2 30 Z',
  cap: 'M10 30 Q10 14 24 13 Q36 14 37 28 L45 31 Q42 34 34 33 L10 32 Z',
  beanie: 'M10 30 Q10 10 24 10 Q38 10 38 30 Z M9 30 L39 30 L39 37 L9 37 Z',
  glasses: 'M4 20 L44 20 L44 23 L40 23 Q39 32 31 31 Q26 30 26 23 L22 23 Q22 30 17 31 Q9 32 8 23 L4 23 Z',
  watch: 'M19 4 L29 4 L29 14 Q35 17 35 24 Q35 31 29 34 L29 44 L19 44 L19 34 Q13 31 13 24 Q13 17 19 14 Z',
  bracelet: 'M24 10 A14 14 0 1 1 23.9 10 Z M24 15 A9 9 0 1 0 24.1 15 Z',
  necklace: 'M10 8 Q11 26 24 30 Q37 26 38 8 L36 8 Q35 24 24 27 Q13 24 12 8 Z M24 30 m-5 0 a5 6 0 1 0 10 0 a5 6 0 1 0 -10 0',
  pearls: 'M10 8 Q11 26 24 31 Q37 26 38 8 L35 8 Q34 23 24 27 Q14 23 13 8 Z',
  scarf: 'M12 12 Q24 20 36 12 L38 18 Q30 23 29 26 L32 44 L24 44 L22 26 Q16 22 10 18 Z',
  earrings: 'M14 10 a3 3 0 1 0 0.1 0 Z M14 16 a6 7 0 1 0 0.1 0 Z M34 10 a3 3 0 1 0 0.1 0 Z M34 16 a6 7 0 1 0 0.1 0 Z',
  bag: 'M17 18 Q17 8 24 8 Q31 8 31 18 L28 18 Q28 11 24 11 Q20 11 20 18 Z M9 18 L39 18 L41 42 L7 42 Z',
  belt: 'M3 19 L45 19 L45 29 L3 29 Z M19 16 L29 16 L29 32 L19 32 Z M22 20 L26 20 L26 28 L22 28 Z',
}
function shape(it: Item): string {
  const g = it.g
  switch (g.k) {
    case 'tee': return g.crop ? 'crop' : g.sleeve === 'none' ? 'tank' : g.sleeve === 'long' ? 'long' : 'tee'
    case 'shirt': return 'shirt'
    case 'bodice': return g.crop ? 'crop' : g.sleeve === 'none' ? 'tank' : g.sleeve === 'long' ? 'long' : 'tee'
    case 'hoodie': return 'hoodie'
    case 'dress': return 'dress'
    case 'jacket': return g.long ? 'coat' : 'jacket'
    case 'vest': return 'vest'
    case 'braces': return 'braces'
    case 'pants': return g.short ? 'shorts' : 'pants'
    case 'skirt': return 'skirt'
    case 'shoe': return g.kind === 'sneakers' || g.kind === 'hightops' || g.kind === 'flats' || g.kind === 'loafers' || g.kind === 'brogues' ? 'sneaker' : g.kind === 'heels' ? 'heel' : g.kind === 'sandals' ? 'sandal' : g.kind === 'boots' ? 'boot' : 'tall'
    case 'hat': return g.kind === 'felt' ? 'hat' : g.kind
    case 'glasses': return 'glasses'
    case 'watch': return 'watch'
    case 'bracelet': return 'bracelet'
    case 'necklace': return g.kind === 'pearls' ? 'pearls' : g.kind === 'scarf' || g.kind === 'bandana' ? 'scarf' : 'necklace'
    case 'earrings': return 'earrings'
    case 'bag': return 'bag'
    case 'belt': return 'belt'
  }
}

export function ItemIcon({ it, v, size = 56 }: { it: Item; v: Variant; size?: number }) {
  const fill = v.p?.[0] ?? v.c, accent = v.p?.[2] ?? v.c2, id = `p${it.id}${v.n.replace(/\W/g, '')}`
  const print = it.m.print
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" style={{ filter: 'drop-shadow(0 3px 4px rgba(47,74,54,.22))' }}>
      {print && <defs><pattern id={id} width={print === 'check' ? 8 : 10} height={print === 'check' ? 8 : 10} patternUnits="userSpaceOnUse">
        <rect width="10" height="10" fill={fill} />
        {print === 'check' ? <><rect width="3" height="8" fill={accent} opacity=".55" /><rect width="8" height="3" fill={accent} opacity=".55" /></> : <><circle cx="3" cy="3" r="1.8" fill={accent} /><circle cx="8" cy="7.5" r="1.3" fill={v.p?.[1] ?? '#fff'} /></>}
      </pattern></defs>}
      <path d={P[shape(it)]} fill={print ? `url(#${id})` : fill} fillRule="evenodd" stroke="rgba(30,40,30,.45)" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  )
}
