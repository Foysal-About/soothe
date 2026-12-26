// Meadowbrook Dairy's panel (a lazy chunk): a glass sheet down the right side, so the farm stays in view on the left.
// Every button is a farm action (src/farm/hub.ts), checked by the rules in sim.ts; trading, loading the van, the farm shop
// and the machines want you standing at the right place on the farm, the rest can be done from anywhere on it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { farmHub, useFarm } from '../farm/hub'
import type { Cow, Farm, FarmAction } from '../farm/state'
import { ACHIEVEMENTS, BREEDS, COST, GEST_DAYS, MACHINES, MACHINE_IDS, PRODUCTS, PRODUCT_IDS, UPGRADES, WORKERS, WORKER_IDS, BARN_CAP, TANK_CAP, STORE_CAP, VAN_CAP, DAY_MS, type UpgradeId } from '../farm/data'
import { ageDays, barnCap, canBreed, contractOffers, cowValue, farmDay, farmValue, hayCap, isDry, lactation, level, listings, milkPrice, openOrders, pastures, potential, priceOf, sellPrice, stage, storeCap, stored, tankCap, troughCap, udderCap, vanCap, vanLoad, waterCap, xpFor } from '../farm/sim'
import type { SpotKind } from '../three/farm/site'

export type FarmTab = 'farm' | 'herd' | 'market' | 'dairy' | 'inventory' | 'buildings' | 'staff' | 'orders' | 'expand'
const TABS: [FarmTab, string][] = [['farm', 'Overview'], ['herd', 'Livestock'], ['market', 'Market'], ['dairy', 'Dairy'], ['inventory', 'Inventory'], ['orders', 'Orders'], ['buildings', 'Buildings'], ['staff', 'Employees'], ['expand', 'Expansion']]
const n0 = (v: number) => Math.round(v).toLocaleString()
const coins = (v: number) => `${n0(v)} ◎`
const STAGE = { calf: 'Calf', heifer: 'Heifer', cow: 'Cow', bull: 'Bull' }

function Bar({ v, max = 100, label, warn = 30 }: { v: number; max?: number; label: string; warn?: number }) {
  const k = Math.max(0, Math.min(1, v / max)), low = (v / max) * 100 < warn
  return (
    <div className="grid gap-0.5" title={`${label}: ${Math.round(k * 100)}%`}>
      <span className="flex justify-between text-[11px] font-semibold opacity-75"><span>{label}</span><span className="tabular-nums">{Math.round(k * 100)}%</span></span>
      <span className="h-1.5 overflow-hidden rounded-full bg-moss/15"><span className={`block h-full rounded-full ${low ? 'bg-[#c4704f]' : 'bg-moss/70'}`} style={{ width: `${k * 100}%` }} /></span>
    </div>
  )
}
const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => <section className={`grid gap-2 rounded-2xl bg-cream/90 p-3 text-sm text-moss shadow-sm ${className}`}>{children}</section>
const H = ({ children }: { children: ReactNode }) => <h3 className="text-xs font-bold uppercase tracking-wide opacity-60">{children}</h3>
const Stat = ({ k, v }: { k: string; v: ReactNode }) => <div className="grid rounded-xl bg-white/55 px-2.5 py-1.5"><span className="text-[11px] font-semibold opacity-60">{k}</span><span className="font-bold tabular-nums">{v}</span></div>
function Btn({ a, children, off, hint, small }: { a: FarmAction; children: ReactNode; off?: boolean; hint?: string; small?: boolean }) {
  return <button className={`chip ${small ? '!min-h-[34px] !px-3 !text-xs' : ''}`} disabled={off} title={hint} onClick={() => act(a)}>{children}</button>
}
let note: ((s: string) => void) | null = null
function act(a: FarmAction) { const r = farmHub.do(a); note?.(r ? r.msg[0].toUpperCase() + r.msg.slice(1) : 'Asked the farm…') }
const Hint = ({ children }: { children: ReactNode }) => <p className="rounded-xl bg-[#f3e6d2] px-3 py-2 text-xs font-semibold text-moss/80">{children}</p>

export function FarmPanel({ tab: start, near, onClose }: { tab: FarmTab; near: SpotKind | null; onClose: () => void }) {
  const f = useFarm(), [tab, setTab] = useState<FarmTab>(start), [msg, setMsg] = useState(''), [, tick] = useState(0), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { note = (s) => setMsg(s); return () => { note = null } }, [])
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id) }, []) // countdowns
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    addEventListener('keydown', k, true); ref.current?.focus(); return () => removeEventListener('keydown', k, true)
  }, [onClose])
  if (!f) return null
  const now = Date.now(), lvl = level(f.xp)
  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-label="Meadowbrook Dairy" onKeyDown={(e) => e.stopPropagation()}
      className="fixed inset-y-0 right-0 z-50 flex w-[min(460px,62vw)] flex-col gap-2 overflow-hidden border-l border-white/50 bg-[rgba(251,244,228,.62)] text-moss shadow-2xl outline-none backdrop-blur-xl max-[560px]:w-full"
      style={{ padding: 'max(.7rem, env(safe-area-inset-top)) max(.75rem, env(safe-area-inset-right)) max(.7rem, env(safe-area-inset-bottom)) .75rem' }}>
      <header className="flex items-center gap-2">
        <div className="grid flex-1 leading-tight"><h2 className="font-[Lora] text-lg font-bold italic">Meadowbrook Dairy</h2>
          <span className="text-xs font-semibold opacity-70">Level {lvl} · {coins(f.coins)} · {f.cows.length}/{barnCap(f)} animals</span></div>
        <button className="chip ico" aria-label="Close" onClick={onClose}>✕</button>
      </header>
      <div className="nav-chips flex gap-1.5 pb-1" role="tablist">{TABS.map(([id, name]) => <button key={id} role="tab" aria-selected={tab === id} aria-pressed={tab === id} className="chip !min-h-[36px] !px-3 !text-xs" onClick={() => setTab(id)}>{name}</button>)}</div>
      {msg && <p role="status" className="rounded-xl bg-moss/85 px-3 py-1.5 text-xs font-semibold text-cream">{msg}</p>}
      {!farmHub.authority && <p className="text-[11px] font-semibold opacity-60">Your partner's screen runs the farm right now; what you do is sent to it.</p>}
      <div className="grid content-start gap-2 overflow-y-auto overscroll-contain pb-6 pr-0.5">
        {tab === 'farm' && <Overview f={f} now={now} />}
        {tab === 'herd' && <Herd f={f} now={now} near={near} />}
        {tab === 'market' && <Market f={f} now={now} near={near} />}
        {tab === 'dairy' && <Dairy f={f} now={now} near={near} />}
        {tab === 'inventory' && <Inventory f={f} now={now} near={near} />}
        {tab === 'orders' && <Orders f={f} now={now} near={near} />}
        {tab === 'buildings' && <Buildings f={f} ids={['feeder', 'milker', 'water', 'tank', 'factory', 'store', 'tractor']} />}
        {tab === 'expand' && <><Hint>The barn grows 5 → 15 → 35 → 70. Each pasture feeds about nine cows on grass, so they need less hay and are happier.</Hint><Buildings f={f} ids={['barn', 'land', 'truck']} /></>}
        {tab === 'staff' && <Staff f={f} now={now} />}
      </div>
    </div>
  )
}

/* ---------------- tabs ---------------- */
type P = { f: Farm; now: number; near?: SpotKind | null }
function Overview({ f, now }: P) {
  const lvl = level(f.xp), next = xpFor(lvl + 1), prev = xpFor(lvl), d = f.ledger.at(-1), adults = f.cows.filter((c) => lactation(c, now) > 0)
  const tips: string[] = []
  if (f.trough < troughCap(f) * 0.2) tips.push(f.hay < 1 ? 'The hay barn is empty: buy hay in Inventory.' : 'The feed troughs are low: carry hay from the hay barn.')
  if (f.water < waterCap(f) * 0.2) tips.push('The water troughs are low: work the pump by the barn.')
  if (f.clean < 40) tips.push('The stalls need mucking out.')
  if (adults.some((c) => c.udder > udderCap(c) * 0.8)) tips.push('Some cows are full of milk: milk them by hand or in the parlour.')
  if (f.cows.some((c) => c.sick)) tips.push('A cow is feeling poorly: call the vet from Employees.')
  if (f.tank.n > tankCap(f) * 0.9) tips.push('The milk tank is nearly full: make something, or sell to the co-op.')
  if (!f.cows.length) tips.push('No animals yet: visit the livestock market.')
  const best = Math.max(1, ...f.ledger.map((x) => Math.max(x.r, x.e)))
  return <>
    <Card>
      <div className="grid grid-cols-3 gap-1.5"><Stat k="Coins" v={coins(f.coins)} /><Stat k="Farm value" v={coins(farmValue(f, now))} /><Stat k="Today" v={<span className={d && d.r - d.e < 0 ? 'text-[#9a4b3c]' : ''}>{d ? `${d.r - d.e >= 0 ? '+' : ''}${n0(d.r - d.e)}` : '0'}</span>} /></div>
      <Bar label={`Farm level ${lvl} · ${n0(f.xp - prev)}/${n0(next - prev)} xp`} v={f.xp - prev} max={next - prev} warn={0} />
    </Card>
    {tips.length > 0 && <Card><H>Needs a hand</H><ul className="grid gap-1 text-xs">{tips.map((t) => <li key={t}>• {t}</li>)}</ul></Card>}
    <Card>
      <H>The farm today</H>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        <Bar label={`Hay barn ${Math.floor(f.hay)}/${hayCap(f)}`} v={f.hay} max={hayCap(f)} />
        <Bar label={`Feed troughs ${f.trough.toFixed(1)}`} v={f.trough} max={troughCap(f)} />
        <Bar label="Water troughs" v={f.water} max={waterCap(f)} />
        <Bar label="Clean stalls" v={f.clean} />
        <Bar label={`Milk tank ${Math.floor(f.tank.n)}/${tankCap(f)} L`} v={f.tank.n} max={tankCap(f)} warn={0} />
        <Bar label={`Cold store ${Math.floor(stored(f))}/${storeCap(f)}`} v={stored(f)} max={storeCap(f)} warn={0} />
      </div>
      <p className="text-xs opacity-70">Milk quality {Math.round(f.tank.q)} · {adults.length} cow{adults.length === 1 ? '' : 's'} in milk · {pastures(f)} pasture{pastures(f) > 1 ? 's' : ''}</p>
    </Card>
    <Card>
      <H>Last days · revenue and expenses</H>
      <div className="flex h-16 items-end gap-1.5">{f.ledger.map((x) => <div key={x.d} className="flex flex-1 items-end gap-0.5" title={`Day ${x.d % 1000}: +${x.r} / -${x.e}`}>
        <span className="flex-1 rounded-t bg-moss/70" style={{ height: `${(x.r / best) * 100}%` }} /><span className="flex-1 rounded-t bg-[#c4704f]/70" style={{ height: `${(x.e / best) * 100}%` }} /></div>)}</div>
      <div className="grid grid-cols-3 gap-1.5"><Stat k="Earned" v={n0(f.stats.revenue)} /><Stat k="Spent" v={n0(f.stats.expense)} /><Stat k="Milk" v={`${n0(f.stats.milk)} L`} /></div>
    </Card>
    <Card>
      <H>Achievements {f.ach.length}/{ACHIEVEMENTS.length}</H>
      <ul className="flex flex-wrap gap-1">{ACHIEVEMENTS.map((a) => <li key={a.id} title={a.note} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${f.ach.includes(a.id) ? 'bg-moss text-cream' : 'bg-white/50 opacity-55'}`}>{a.name}</li>)}</ul>
    </Card>
    {f.log.length > 0 && <Card><H>Lately</H><ul className="grid gap-0.5 text-xs opacity-85">{[...f.log].reverse().map((l) => <li key={l.n}>{l.t}</li>)}</ul></Card>}
  </>
}

function cowLine(c: Cow, now: number) {
  const s = stage(c, now), age = ageDays(c, now), L = potential(c, now)
  const due = c.preg ? Math.max(0, (c.preg + GEST_DAYS * DAY_MS - now) / DAY_MS) : 0
  return `${BREEDS[c.breed].name} · ${STAGE[s]} · ${age.toFixed(1)} days${L > 0 ? ` · ${L.toFixed(0)} L/day` : isDry(c, now) ? ' · dry' : ''}${c.preg ? ` · calf due in ${due.toFixed(1)} d` : ''}${c.sick ? ' · unwell' : ''}`
}
function Herd({ f, now, near }: P) {
  const [open, setOpen] = useState<number | null>(null), trade = near === 'market' || near === 'office'
  if (!f.cows.length) return <Hint>No animals yet. The livestock market has six for sale every farm day.</Hint>
  return <>
    {!trade && <Hint>Selling happens at the livestock market or the farm office. Breeding and the vet can be arranged from anywhere on the farm.</Hint>}
    {f.cows.map((c) => (
      <Card key={c.id}>
        <button className="flex items-center gap-2 text-left" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
          <span className="h-7 w-7 shrink-0 rounded-full border border-white" style={{ background: BREEDS[c.breed].patch ? `radial-gradient(circle at 35% 40%, ${BREEDS[c.breed].patch} 30%, ${BREEDS[c.breed].coat} 32%)` : BREEDS[c.breed].coat }} />
          <span className="grid flex-1"><b>{c.name} {c.sex === 'm' ? '♂' : '♀'}</b><span className="text-[11px] opacity-70">{cowLine(c, now)}</span></span>
          <span className="text-xs font-bold tabular-nums">{coins(cowValue(c, now))}</span>
        </button>
        <div className="grid grid-cols-4 gap-2"><Bar label="Health" v={c.health} /><Bar label="Fed" v={c.hunger} /><Bar label="Water" v={c.thirst} /><Bar label="Happy" v={c.happy} /></div>
        {open === c.id && <>
          {c.sex === 'f' && c.calved > 0 && <Bar label={`Udder ${c.udder.toFixed(1)} / ${udderCap(c).toFixed(0)} L`} v={c.udder} max={udderCap(c)} warn={0} />}
          <p className="text-xs opacity-75">{BREEDS[c.breed].note} Genetics ×{c.gen.toFixed(2)}{c.paid ? ` · bought for ${c.paid}` : ' · born here'}.</p>
          <div className="flex flex-wrap gap-1.5">
            {c.sex === 'f' && <Btn small a={{ k: 'breed', id: c.id }} off={!canBreed(c, now)} hint="The vet brings a straw of the same breed">Breed · {COST.aiFee}</Btn>}
            <Btn small a={{ k: 'sell', id: c.id }} off={!trade}>Sell · {coins(sellPrice(c, now))}</Btn>
            <button className="chip !min-h-[34px] !px-3 !text-xs" onClick={() => { const name = prompt(`A new name for ${c.name}`, c.name); if (name?.trim()) act({ k: 'rename', id: c.id, name: name.trim().slice(0, 20) }) }}>Rename</button>
          </div>
        </>}
      </Card>
    ))}
  </>
}

function Market({ f, now, near }: P) {
  const list = listings(farmDay(now)), trade = near === 'market' || near === 'office', left = Math.ceil(((farmDay(now) + 1) * DAY_MS - now) / 60000)
  return <>
    {!trade && <Hint>Walk over to the livestock market (south of the cold store) to buy. You can browse from here.</Hint>}
    <p className="px-1 text-xs opacity-70">New animals arrive in {left} min. Barn {f.cows.length}/{barnCap(f)}.</p>
    {list.map((l) => {
      const c = l.cow, gone = f.bought.includes(l.id), L = BREEDS[c.breed].milk * c.gen
      return (
        <Card key={l.id} className={gone ? 'opacity-50' : ''}>
          <div className="flex items-center gap-2">
            <span className="h-8 w-8 shrink-0 rounded-full border border-white" style={{ background: BREEDS[c.breed].patch ? `radial-gradient(circle at 35% 40%, ${BREEDS[c.breed].patch} 30%, ${BREEDS[c.breed].coat} 32%)` : BREEDS[c.breed].coat }} />
            <span className="grid flex-1"><b>{c.name} {c.sex === 'm' ? '♂' : '♀'} · {BREEDS[c.breed].name}</b><span className="text-[11px] opacity-70">{STAGE[stage(c, now)]} · {ageDays(c, now).toFixed(1)} days · health {c.health}{c.preg ? ' · in calf' : ''}</span></span>
            <span className="font-bold tabular-nums">{coins(l.price)}</span>
          </div>
          <p className="text-xs opacity-75">{c.sex === 'm' ? 'A bull calf: grows quickly, sells later.' : `Up to ${L.toFixed(0)} L a day at her best · butterfat ${BREEDS[c.breed].fat}%${c.calved ? '' : ' · gives milk after her first calf'}.`}</p>
          {gone ? <p className="text-xs font-bold">Already yours</p> : <Btn a={{ k: 'buy', id: l.id }} off={!trade || f.coins < l.price || f.cows.length >= barnCap(f)} hint={f.cows.length >= barnCap(f) ? 'The barn is full' : f.coins < l.price ? 'Not enough coins' : ''}>Buy {c.name}</Btn>}
        </Card>
      )
    })}
  </>
}

function Dairy({ f, now, near }: P) {
  const here = near === 'factory' || near === 'milkroom', day = farmDay(now)
  return <>
    <Card>
      <H>Milk tank</H>
      <Bar label={`${Math.floor(f.tank.n)} of ${tankCap(f)} litres · quality ${Math.round(f.tank.q)}`} v={f.tank.n} max={tankCap(f)} warn={0} />
      <div className="flex flex-wrap gap-1.5">
        <Btn a={{ k: 'coop' }} off={f.tank.n < 1 || !(near === 'milkroom' || f.staff.includes('driver'))}>Sell to the co-op · {coins(Math.floor(f.tank.n) * milkPrice(f.tank.q, day))}</Btn>
        {f.up.milker >= 1 && <Btn a={{ k: 'parlour' }} off={near !== 'parlour'}>Run the parlour</Btn>}
      </div>
      {near !== 'milkroom' && <p className="text-[11px] opacity-60">The co-op tanker collects at the milk room.</p>}
    </Card>
    {f.up.factory < 1 && <Hint>Build the dairy factory (Buildings) to bottle milk, separate cream, churn butter and more.</Hint>}
    {f.up.factory >= 1 && !here && <Hint>Stand at the creamery door to start a machine.</Hint>}
    {MACHINE_IDS.map((id) => <Machine key={id} f={f} id={id} now={now} here={here} />)}
  </>
}
function Machine({ f, id, now, here }: { f: Farm; id: typeof MACHINE_IDS[number]; now: number; here: boolean }) {
  const m = MACHINES[id], out = PRODUCTS[m.out], job = f.jobs[id], locked = f.up.factory < m.factory
  const can = Math.max(0, Math.min(m.batch, m.milk ? Math.floor(f.tank.n / m.milk) : 99, m.from ? Math.floor(f.inv[m.from.p].n / m.from.n) : 99, Math.floor(f.coins / Math.max(0.01, m.supply))))
  const [n, setN] = useState(Math.max(1, Math.min(m.batch, 10)))
  const k = Math.max(1, Math.min(n, can))
  return (
    <Card className={locked ? 'opacity-55' : ''}>
      <div className="flex items-center gap-2"><span className="text-lg">{out.icon}</span><span className="grid flex-1"><b>{m.name}</b>
        <span className="text-[11px] opacity-70">{[m.milk ? `${m.milk} L milk` : '', m.from ? `${m.from.n} ${PRODUCTS[m.from.p].name.toLowerCase()}` : ''].filter(Boolean).join(' + ')} → 1 {out.unit} · {m.secs}s each · sells ~{priceOf(m.out, 70, farmDay(now)).toFixed(2)}</span></span></div>
      {locked ? <p className="text-xs font-semibold">Needs factory level {m.factory}</p>
        : job ? <Bar label={job.t1 > now ? `Making ${job.n} ${out.unit}s · ${Math.ceil((job.t1 - now) / 1000)} s` : 'Done: waiting for room in the cold store'} v={Math.min(1, (now - job.t0) / Math.max(1, job.t1 - job.t0))} max={1} warn={0} />
        : <div className="flex items-center gap-2">
          <input type="range" min={1} max={m.batch} value={n} onChange={(e) => setN(+e.target.value)} aria-label="How many" className="flex-1 accent-[#2f4a36]" />
          <Btn small a={{ k: 'make', m: id, n: k }} off={!here || can < 1}>Make {k}</Btn>
        </div>}
    </Card>
  )
}

function Inventory({ f, now, near }: P) {
  const day = farmDay(now), shop = near === 'shop', bay = near === 'bay', room = vanCap(f) - vanLoad(f.van.items), out = f.van.t1 > now
  return <>
    <Card>
      <H>Cold store {Math.floor(stored(f))}/{storeCap(f)}</H>
      {!shop && !bay && <p className="text-[11px] opacity-60">Sell at the farm shop (75 % of the price, at once) or load the van at the delivery bay (full price when it returns).</p>}
      <ul className="grid gap-1.5">{PRODUCT_IDS.map((p) => { const s = f.inv[p], have = Math.floor(s.n); return (
        <li key={p} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/55 px-2.5 py-1.5">
          <span className="text-base">{PRODUCTS[p].icon}</span><span className="grid flex-1"><b className="text-xs">{PRODUCTS[p].name} · {have}</b><span className="text-[11px] opacity-65">{have ? `quality ${Math.round(s.q)} · ` : ''}{priceOf(p, have ? s.q : 70, day).toFixed(2)} each today</span></span>
          {shop && <><Btn small a={{ k: 'shop', p, n: 1 }} off={!have}>Sell 1</Btn><Btn small a={{ k: 'shop', p, n: have }} off={!have}>Sell all</Btn></>}
          {bay && <Btn small a={{ k: 'load', p, n: Math.min(have, room) }} off={!have || room < 1 || out}>Load {Math.min(have, room)}</Btn>}
        </li>) })}</ul>
    </Card>
    <Card>
      <H>Hay and feed</H>
      <Bar label={`Hay barn ${Math.floor(f.hay)}/${hayCap(f)} bales`} v={f.hay} max={hayCap(f)} />
      <div className="flex flex-wrap gap-1.5">
        <Btn small a={{ k: 'hay', n: 10 }}>Buy 10 bales · {10 * COST.hay}</Btn>
        <Btn small a={{ k: 'hay', n: 50 }}>Buy 50 · {50 * COST.hay}</Btn>
        {f.up.tractor > 0 && <Btn small a={{ k: 'bale' }} off={f.baled >= day}>Bale the fields (free hay)</Btn>}
      </div>
      <p className="text-[11px] opacity-60">A cow eats about two bales a farm day, less when there is grass for her.</p>
    </Card>
  </>
}

function Orders({ f, now, near }: P) {
  const day = farmDay(now), lvl = level(f.xp), bay = near === 'bay' || f.staff.includes('driver'), out = f.van.t1 > now
  const orders = openOrders(f, now), offers = contractOffers(day, lvl, f.up.factory, f.cows.length).filter((c) => !f.contractsSeen.includes(c.id))
  const name = (p: string) => (p === 'milk' ? 'L milk' : PRODUCTS[p as keyof typeof PRODUCTS].name.toLowerCase())
  return <>
    <Card>
      <H>The {['van', 'truck', 'lorry'][f.up.truck]} · {vanLoad(f.van.items)}/{vanCap(f)}</H>
      {out ? <Bar label={`Out on its round · back in ${Math.ceil((f.van.t1 - now) / 1000)} s · ${coins(f.van.pay)}`} v={1 - (f.van.t1 - now) / 90000} max={1} warn={0} />
        : f.van.items.length ? <ul className="text-xs">{f.van.items.map((i, k) => <li key={k}>• {i.n} {name(i.p)}{i.order !== undefined ? ' (order)' : ''}</li>)}</ul> : <p className="text-xs opacity-65">Empty. Load products from Inventory or an order below.</p>}
      {!bay && <p className="text-[11px] opacity-60">Load and send it from the delivery bay (or hire a driver).</p>}
      <div className="flex gap-1.5"><Btn a={{ k: 'send' }} off={!bay || out || !f.van.items.length}>Send the van</Btn><Btn a={{ k: 'unload' }} off={!bay || out || !f.van.items.length}>Unload</Btn></div>
    </Card>
    <Card>
      <H>Customer orders</H>
      {!orders.length && <p className="text-xs opacity-65">All delivered. New orders come every farm day.</p>}
      {orders.map((o) => { const ok = o.items.every((i) => (i.p === 'milk' ? f.tank.n : f.inv[i.p].n) >= i.n); return (
        <div key={o.id} className="grid gap-1 rounded-xl bg-white/55 px-2.5 py-2">
          <span className="flex justify-between text-xs"><b>{o.who}</b><span className="font-bold">{coins(o.reward)}</span></span>
          <span className="text-[11px] opacity-75">{o.items.map((i) => `${i.n} ${name(i.p)}`).join(' + ')} · {o.day < day ? 'last day' : 'until tomorrow'}</span>
          <Btn small a={{ k: 'loadOrder', id: o.id }} off={!bay || out || !ok}>{ok ? 'Load this order' : 'Not enough in store'}</Btn>
        </div>) })}
    </Card>
    <Card>
      <H>Wholesale contracts</H>
      {f.contract ? <><p className="text-xs"><b>{f.contract.who}</b>: {f.contract.per} {name(f.contract.p)} a day at {f.contract.price.toFixed(2)} for {f.contract.days} days. Collected each morning from the {f.contract.p === 'milk' ? 'tank' : 'cold store'}.</p>
        <Bar label={`${f.contract.done} delivered · ${f.contract.missed} missed`} v={f.contract.done + f.contract.missed} max={f.contract.days} warn={0} /></>
        : lvl < 3 ? <p className="text-xs opacity-65">Buyers offer contracts to farms of level 3 and up.</p>
          : offers.length ? offers.map((c) => <div key={c.id} className="grid gap-1 rounded-xl bg-white/55 px-2.5 py-2"><span className="text-xs"><b>{c.who}</b>: {c.per} {name(c.p)} a day for {c.days} days at {c.price.toFixed(2)} (+15 % if none is missed)</span><Btn small a={{ k: 'contract', id: c.id }}>Sign</Btn></div>)
            : <p className="text-xs opacity-65">No new offers just now.</p>}
    </Card>
  </>
}

function Buildings({ f, ids }: { f: Farm; ids: UpgradeId[] }) {
  const lvl = level(f.xp)
  const cap: Partial<Record<UpgradeId, string>> = { barn: `${BARN_CAP[f.up.barn]} animals`, tank: `${TANK_CAP[f.up.tank]} L`, store: `${STORE_CAP[f.up.store]} items`, truck: `${VAN_CAP[f.up.truck]} items` }
  return <>{ids.map((u) => {
    const U = UPGRADES[u], at = f.up[u], next = U.levels[at]
    return (
      <Card key={u}>
        <div className="flex items-center justify-between"><b>{U.name}</b><span className="text-xs font-semibold opacity-70">level {at}/{U.levels.length}{cap[u] ? ` · ${cap[u]}` : ''}</span></div>
        <p className="text-xs opacity-75">Now: {at ? U.levels[at - 1].say : U.base}.</p>
        {next ? <><p className="text-xs">Next: {next.say}.</p><Btn small a={{ k: 'upgrade', u }} off={lvl < next.need || f.coins < next.cost} hint={lvl < next.need ? `Needs farm level ${next.need}` : ''}>{lvl < next.need ? `Farm level ${next.need}` : `Build · ${coins(next.cost)}`}</Btn></> : <p className="text-xs font-bold">Complete</p>}
      </Card>
    )
  })}</>
}

function Staff({ f, now }: P) {
  const lvl = level(f.xp), wages = f.staff.reduce((s, w) => s + WORKERS[w].wage, 0)
  return <>
    <Card><p className="text-xs">Wages are paid each farm day: {coins(wages)} now. A worker who is not paid rests until there is enough.</p></Card>
    {WORKER_IDS.map((w) => { const W = WORKERS[w], has = f.staff.includes(w); return (
      <Card key={w}>
        <div className="flex items-center justify-between"><b>{W.name} · {W.job}</b><span className="text-xs font-semibold">{coins(W.wage)}/day</span></div>
        <p className="text-xs opacity-75">{W.does}.{has && f.unpaid.includes(w) ? ' Resting today (unpaid).' : ''}</p>
        {has ? <Btn small a={{ k: 'fire', w }}>Let {W.name} go</Btn> : <Btn small a={{ k: 'hire', w }} off={lvl < W.need || f.coins < W.wage}>{lvl < W.need ? `Farm level ${W.need}` : `Hire ${W.name}`}</Btn>}
      </Card>) })}
    <Card>
      <b>The vet</b>
      <p className="text-xs opacity-75">A visit costs {COST.vetCall}, plus {COST.vetPerCow} for each cow treated. She also does the breeding ({COST.aiFee} a cow).</p>
      {f.vet > now ? <p className="text-xs font-bold">On her way · {Math.ceil((f.vet - now) / 1000)} s</p> : <Btn small a={{ k: 'vet' }}>Call the vet</Btn>}
    </Card>
  </>
}
