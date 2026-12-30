import { Modal } from './Panels'
import { FINISHES, PAINTS, lookCode } from '../three/vehicles/motorcycle'
import { GARAGE_BIKE } from '../three/garage'
import { MOTO_PRICE, balance, buyMoto, setMotoLook, useShop } from '../shop'
import type { Game } from '../three/game'

const SPEC = ['349 cc air-oil cooled single', '20.2 bhp at 6100 rpm · 27 N·m at 4000', 'Five speeds · dual-channel ABS', '195 kg · 13 litre tank']

/** The Enfield garage: buy the Classic 350 with petals, choose its paint and finish (the bike in the world changes as you pick), fill the tank, bring it round. */
export function GaragePanel({ game, onClose, say }: { game: () => Game | null; onClose: () => void; say: (t: string) => void }) {
  const shop = useShop(), code = shop.mlook, paint = code & 7, dark = !!(code & 8), owned = shop.moto, bal = balance()
  const g = game(), m = g?.outer.moto, r = g?.mp?.remote, theirs = !!(m && r?.live && r.vehSeat?.kind === m.kind) // out with your partner: leave it be
  const pick = (c: number) => {
    setMotoLook(c)
    if (g && m && !theirs) { m.setLook(c); if (owned) { g.fleet.claim(m); g.mp?.sendNow() } } // painted where it stands; the partner sees it too
  }
  const buy = () => {
    const res = buyMoto()
    if (res === 'ok') say('The Classic 350 is yours. The key is in it.')
    else if (res === 'poor') say(`You need ${MOTO_PRICE} petals. Shells, fish, photos and new friends all bring more.`)
  }
  const fill = () => { m?.refuel(); say('A full tank.') }
  const bring = () => {
    if (!g || !m || theirs) return
    m.place(GARAGE_BIKE.x, GARAGE_BIKE.z, GARAGE_BIKE.yaw); m.setLook(code); g.fleet.claim(m); g.mp?.sendNow(); say('Wheeled in and up on its stand, by the door.')
  }
  return (
    <Modal title="Enfield Garage" onClose={onClose}>
      <div className="grid gap-1">
        <p className="text-lg font-semibold">Royal Enfield Classic 350</p>
        <ul className="grid gap-0.5 text-sm text-moss/80">{SPEC.map((s) => <li key={s}>{s}</li>)}</ul>
      </div>
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-moss/80">Paint · {PAINTS[paint].name}</p>
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Paint">
          {PAINTS.map((p, i) => (
            <button key={p.name} role="radio" aria-checked={i === paint} title={p.name} aria-label={p.name} onClick={() => pick(lookCode(i, dark))}
              className={`grid h-12 place-items-center rounded-xl border-2 ${i === paint ? 'border-[#f5c542]' : 'border-white/40'} bg-black/40`}>
              <span className="h-7 w-7 rounded-full shadow-inner" style={{ background: p.chrome ? `linear-gradient(135deg, #e9ebef 0 45%, ${p.c} 55%)` : p.c, filter: p.matte ? 'saturate(.8)' : undefined, boxShadow: p.matte ? undefined : 'inset 0 2px 4px rgba(255,255,255,.35)' }} />
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Finish">
          {FINISHES.map((f, i) => <button key={f} className="chip" role="radio" aria-checked={dark === !!i} aria-pressed={dark === !!i} onClick={() => pick(lookCode(paint, !!i))}>{f}</button>)}
        </div>
        {theirs && <p className="text-sm text-moss/70">It is out on the road with your person; the new paint goes on when you next ride it.</p>}
      </div>
      <div className="grid gap-2">
        {owned ? <>
          <p className="text-sm font-semibold text-moss/80">Yours · fuel {Math.round((m?.fuel ?? 1) * 100)}%</p>
          <div className="grid grid-cols-2 gap-2">
            <button className="chip" disabled={!m || m.fuel > 0.99} onClick={fill}>Fill the tank</button>
            <button className="chip" disabled={theirs} onClick={bring}>Bring it round</button>
          </div>
        </> : <>
          <p className="text-sm text-moss/80">{MOTO_PRICE} petals · you have {bal}</p>
          <button className="cta" disabled={bal < MOTO_PRICE} onClick={buy}>{bal < MOTO_PRICE ? `${MOTO_PRICE - bal} petals to go` : `Buy for ${MOTO_PRICE} petals`}</button>
        </>}
        <button className="chip" onClick={onClose}>Done</button>
      </div>
    </Modal>
  )
}
