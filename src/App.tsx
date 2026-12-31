import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Safe } from './ui/Safe'
import { NpcTalk } from './ui/NpcTalk'
import { Game } from './three/game'
import { AimPad } from './ui/AimPad'
import { Joystick } from './ui/Joystick'
import { HuntHud } from './ui/Hunt'
import { FlightPad } from './ui/FlightPad'
import { DrivePad } from './ui/DrivePad'
import { MotoHud } from './ui/MotoHud'
import type { VehView } from './three/outerworld'
import { Home } from './ui/Home'
import { Login, Splash, UsernameSetup, type Panel } from './ui/Onboarding'
import { AboutPanel, LeaveConfirm, PauseMenu, SettingsPanel } from './ui/Panels'
import { defaultLook } from './character/rig'
import { CharacterPicker } from './ui/CharacterPicker'
import { charCard, defaultChar, isCharId, saveChar, savedChar, type CharId } from './character/proc/registry'
import { loadAssets } from './three/models'
import { LoadBar } from './ui/LoadBar'
import { Multiplayer } from './three/multiplayer'
import { Net, api, configured, dummy, hasSession, oauthError, onSignedOut, rememberChar, rememberWardrobe, signOut } from './net/client'
import type { Me, Presence } from './net/state'
import { LoopNet, devMe } from './net/loopback'
import { localSaveState } from './net/local'
import { sound } from './audio/sound'
import type { AdventureView } from './three/adventure'
import type { HollowView } from './three/hollow'
import { JournalPanel, ActivityMenu } from './ui/Journal'
import type { ActView } from './three/activities'
import { update as bumpProgress, remember } from './progress'
import { canFullscreen, toggleFullscreen, useFullscreen } from './ui/Landscape'
import { Minimap } from './ui/Minimap'
import { Icon } from './ui/Icon'
import { HorrorHud, NightfallStart } from './ui/HorrorHud'
import { RealmHud, TravelPanel } from './ui/Travel'
import type { TravelView } from './three/travel'
import { RotateCard, goLandscape, useAutoFullscreen } from './ui/Landscape'
const Boutique = lazy(() => import('./ui/Boutique').then((m) => ({ default: m.Boutique }))) // the shop's UI loads the first time it opens
import { mergeAccount, shopHooks, useShop } from './shop'
import { isRed, type RedId } from './character/real/looks'
import { farmHub } from './farm/hub'
import type { DairyView } from './three/farm/dairy'
import type { FarmTab } from './ui/Farm'
const GaragePanel = lazy(() => import('./ui/Garage').then((m) => ({ default: m.GaragePanel }))) // the Enfield garage's panel loads the first time it opens
const FarmPanel = lazy(() => import('./ui/Farm').then((m) => ({ default: m.FarmPanel }))) // Meadowbrook Dairy's panel loads the first time it opens
const MazeMenu = lazy(() => import('./ui/Maze').then((m) => ({ default: m.MazeMenu }))) // Site Umbra's menu and HUD load the first time someone opens horror mode
const MazeHud = lazy(() => import('./ui/Maze').then((m) => ({ default: m.MazeHud })))
import type { MazeOptions } from './three/maze/mode'
const NO_DAIRY: DairyView = { inFarm: false, spot: null, label: '', cow: null, carrying: 0, tractor: false, parlour: false, tank: 0, hay: 0, vanOut: false, vanLoad: 0 }

type Act = [icon: string, label: string, fn: () => void, keepOpen?: boolean]
/** the Together panel: gestures that stay open for repeats, moves and shared moments that close it */
const TOGETHER = (sit: string, mp: () => Multiplayer | null | undefined, chained: boolean): { title: string; items: Act[] }[] => [
  { title: 'Show you care', items: [['wave', `Wave at ${sit}`, () => mp()?.wave(), true], ['heart', 'Send a heart', () => mp()?.heart(), true], ['hug', 'Give a hug', () => mp()?.hug()], ['kiss', 'Kiss', () => mp()?.smooch()], ['kiss', 'Blow a kiss', () => mp()?.kiss(), true], ['dance', 'Dance', () => mp()?.dance(), true], ['heart', 'Slow dance', () => mp()?.slowDance()]] },
  { title: 'Come closer', items: [['magnet', `Pull ${sit} close`, () => mp()?.pullClose()], [chained ? 'unchain' : 'chain', chained ? 'Unchain' : 'Chain up', () => mp()?.chain(), true], ['hand', 'Hold hands', () => mp()?.hand()], ['walk', 'Drag along', () => mp()?.drag()], ['flower', 'Give a flower', () => mp()?.flower()], ['walk', `Walk to ${sit}`, () => mp()?.goTo()], ['sit', `Sit beside ${sit}`, () => mp()?.sitBeside()]] },
  { title: 'Share a moment', items: [['picnic', 'Have a picnic', () => mp()?.picnic()], ['sunset', 'Watch the sunset', () => mp()?.sunset()], ['stars', 'Look at the stars', () => mp()?.stargaze()]] },
]

/** One standard on-screen hint pill. `fade` hides it 6 s after its text last changed (control help). */
function Hint({ t, fade }: { t: string; fade?: boolean }) {
  const [gone, setGone] = useState<string | null>(null) // the text that has already faded
  useEffect(() => { if (!fade) return; const id = window.setTimeout(() => setGone(t), 6000); return () => clearTimeout(id) }, [t, fade])
  return <span className={`hint ${fade && gone === t ? 'opacity-0' : ''}`}>{t}</span>
}

const PHASE: Record<string, string> = { in: 'Breathe in', hold: 'Hold gently', out: 'Breathe out' }

/** a small JPEG of a photo for the journal album (about 10-20 KB) */
async function thumb(blob: Blob) {
  try {
    const bmp = await createImageBitmap(blob), w = 320, h = Math.round((bmp.height / bmp.width) * w)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h); bmp.close()
    return c.toDataURL('image/jpeg', 0.72)
  } catch { return null }
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const game = useRef<Game | null>(null)
  const [started, setStarted] = useState(false)
  const [ready, setReady] = useState(false)
  const [msg, setMsg] = useState<{ id: number; t: string } | null>(null)
  const [quiet, setQuiet] = useState(false)
  const [breath, setBreath] = useState<{ phase: 'in' | 'hold' | 'out'; n: number } | null>(null)
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState('')
  const timer = useRef(0)
  const dev = import.meta.env.DEV ? new URLSearchParams(location.search).get('dev') : null // ?dev=bf|gf: pretend couple over a BroadcastChannel, no backend
  const [me, setMe] = useState<Me | null>(() => (dev === 'bf' || dev === 'gf' ? devMe(dev, defaultLook) : null))
  const [booting, setBooting] = useState(configured && !dev)
  const [notice, setNotice] = useState(() => (configured && !dummy ? oauthError() : '')) // what went wrong on the way back from Google, if anything
  const [autoOn, setAutoOn] = useState(!dev) // a returning player goes straight into the saved world, once per visit
  const [restoring, setRestoring] = useState(false)
  const [lost, setLost] = useState(false) // the world they had is gone
  const [solo, setSolo] = useState(() => { try { return sessionStorage.getItem('soothe-guest') === '1' } catch { return false } }) // a guest who leaves lands back on home, not the login
  const [link, setLink] = useState<Presence>('connecting')
  const [partner, setPartner] = useState<{ name: string; status: Presence } | null>(null)
  const partnerName = useRef('your person'); partnerName.current = partner?.name ?? 'your person'
  const [together, setTogether] = useState(false)
  const [coupled, setCoupled] = useState(false)
  const [sw, setSw] = useState({ near: false, on: false, pal: false }) // contextual swing menu
  const [bt, setBt] = useState({ near: false, on: false, pal: false, rowing: false }) // contextual boat menu
  const [bk, setBk] = useState({ near: false, on: false, front: false, pal: false }) // the tandem
  const [vh, setVh] = useState<VehView>({ near: null, on: null }) // the helicopter, jeep, tractor, motorboat, train, balloon
  const [cr, setCr] = useState({ near: false, on: false, drv: false, pal: false, kmh: 0, lights: false }) // contextual car menu
  const [bn, setBn] = useState({ i: -1, on: false, pal: false, bed: false }) // contextual bench menu
  const [flying, setFlying] = useState(false)
  const [swim, setSwim] = useState(false) // swimming: the touch pads dive and surface
  const [night, setNight] = useState(false) // Nightfall is running
  const [nfStart, setNfStart] = useState(false)
  const [chained, setChained] = useState(false)
  const [npc, setNpc] = useState<{ id: number; name: string } | null>(null); const [talkId, setTalkId] = useState<number | null>(null) // the person you could talk to, and the conversation open now
  const [av, setAv] = useState<ActView | null>(null); const [actOpen, setActOpen] = useState(false); const [huntOpen, setHuntOpen] = useState(false); const fs = useFullscreen()
  const [pup, setPup] = useState({ near: false, goat: false, fire: false, busy: false, follow: false, hold: false, house: false, inside: false, brew: false, cook: false }) // Paapie, Clover, the hearth and the house
  const [panel, setPanel] = useState<Panel | 'pause' | 'leave' | 'journal' | null>(null)
  const [myChar, setMyChar] = useState<CharId | null>(() => savedChar()) // the body I chose; null = my role's own
  const [shopUi, setShopUi] = useState<{ mode: 'shop' | 'wardrobe'; start: string } | null>(null) // the boutique or the wardrobe panel
  const [bq, setBq] = useState<{ door: boolean; inside: boolean; near: string | null }>({ door: false, inside: false, near: null }) // Linden Atelier chips
  const [garageUi, setGarageUi] = useState(false); const [atGarage, setAtGarage] = useState(false); const shop = useShop() // the Enfield garage and the Classic 350
  const [dv, setDv] = useState<DairyView>(NO_DAIRY); const [farmUi, setFarmUi] = useState<FarmTab | null>(null) // Meadowbrook Dairy: what is in reach, and the panel
  const [inMaze, setInMaze] = useState<'title' | 'world' | null>(null) // in Site Umbra, and where we came down from
  const mazeRef = useRef(inMaze); mazeRef.current = inMaze
  const [mazeErr, setMazeErr] = useState(''); const [mazeBusy, setMazeBusy] = useState(false)
  useAutoFullscreen(started || !!inMaze)
  const [adv, setAdv] = useState<AdventureView | null>(null) // Lumen Ridge panel
  const [drag, setDrag] = useState<string | null>(null) // G: Drag them / Let go / Pull free
  const [hand, setHand] = useState<string | null>(null) // hold hands anywhere: Offer your hand / Take their hand / Let go
  const [hol, setHol] = useState<HollowView | null>(null) // Emerald Hollow panel
  const [tv, setTv] = useState<TravelView | null>(null) // where we are (home or a destination) and what is near
  const [travelOpen, setTravelOpen] = useState(false)
  const [shot, setShot] = useState(false) // photo mode: the interface hides while the picture is taken
  const [flash, setFlash] = useState(false)
  const [muted, setMuted] = useState(sound.muted)
  useEffect(() => { sound.onChange = setMuted }, [])
  // fetch the couple's characters as soon as someone signs in (while they are on the home screen); Momo-only visits never need them
  useEffect(() => { if (me) void loadAssets().catch((e) => console.warn('character models failed to load', e)) }, [me])
  useEffect(() => {
    const id = setInterval(() => { try { tick() } catch (e) { console.error('[soothe] hud update failed', e) } }, 250)
    const tick = () => {
      const g = game.current; if (!g) return
      const n = { near: g.swingNear(), on: g.ctl.onSwing, pal: !!g.mp?.remoteSeated }
      setSw((o) => (o.near === n.near && o.on === n.on && o.pal === n.pal ? o : n))
      const b = { near: g.boatNear(), on: g.ctl.inBoat, pal: !!g.mp?.remoteInBoat, rowing: g.rowing }
      setBt((o) => (o.near === b.near && o.on === b.on && o.pal === b.pal && o.rowing === b.rowing ? o : b))
      const k = { near: g.carNear(), on: g.ctl.inCar, drv: g.driving, pal: g.mp?.remote?.carSeat === 1 || (g.mp?.remote?.carSeat === 2 && !g.ctl.inCar), kmh: g.ctl.inCar ? g.car.kmh : 0, lights: g.car.lights }
      setCr((o) => (o.near === k.near && o.on === k.on && o.drv === k.drv && o.pal === k.pal && o.kmh === k.kmh && o.lights === k.lights ? o : k))
      const y = { near: g.bikeNear(), on: g.ctl.onBike, front: g.pedaling, pal: !!g.mp?.remote?.bikeSeat }
      setBk((o) => (o.near === y.near && o.on === y.on && o.front === y.front && o.pal === y.pal ? o : y))
      { const v = g.travel.away ? { near: null, on: null } : g.outer.view(), j = JSON.stringify(v); setVh((o) => (JSON.stringify(o) === j ? o : v)) }
      { const v = g.adventure.view(), j = JSON.stringify(v); setAdv((o) => (o && JSON.stringify(o) === j ? o : v.inRegion && !g.travel.away ? v : null)); setHand(v.inRegion ? null : v.hand); setDrag(v.drag) } // off the mountain the hand chip sits under the partner pill
      { const v = g.hollow.view(g.ctl.pos, g.mp?.remote ? g.mp.name : null), j = JSON.stringify(v); setHol((o) => (o && JSON.stringify(o) === j ? o : v.inRegion && !g.horror.on && !g.travel.away ? v : null)) }
      { const v = g.travel.view(), j = JSON.stringify(v); setTv((o) => (o && JSON.stringify(o) === j ? o : v)) }
      setNight(g.horror.on)
      const ci = g.benchNear(), c = { i: ci, on: g.ctl.onBench, pal: ci >= 0 && g.partnerOnBench(ci), bed: ci >= 0 && g.benches[ci].spot.kind === 'kbed' }
      setBn((o) => (o.i === c.i && o.on === c.on && o.pal === c.pal && o.bed === c.bed ? o : c))
      { const n = g.travel.away ? null : g.crowd.near; setNpc((o) => ((o?.id ?? -1) === (n?.id ?? -1) ? o : n ? { id: n.id, name: n.name } : null)) }
      if (g.acts) { const v = { ...g.actView(), folk: g.villagerNear() }, j = JSON.stringify(v); setAv((o) => (o && JSON.stringify(o) === j ? o : v)) }
      setFlying(g.ctl.flying && g.ctl.flyPhase !== 'landing'); setSwim(g.ctl.swimming)
      setChained(g.tether.on)
      const u = { near: g.pupNear(), goat: g.goatNear(), fire: g.fireNear(), busy: g.paapie.fetching, follow: g.paapie.following, hold: g.holdingBall, house: g.houseNear(), inside: g.inHouse && !g.ctl.flying, brew: g.brewing, cook: g.cookBusy }
      { const v = { door: g.shopDoorNear(), inside: g.boutique.inside && !g.ctl.flying, near: g.boutique.near?.label ?? null }; setBq((o) => (o.door === v.door && o.inside === v.inside && o.near === v.near ? o : v)) }
      { const v = g.dairy.view(), j = JSON.stringify(v); setDv((o) => (JSON.stringify(o) === j ? o : v)) }
      setAtGarage(g.garageNear())
      setPup((o) => (o.near === u.near && o.goat === u.goat && o.fire === u.fire && o.busy === u.busy && o.follow === u.follow && o.hold === u.hold && o.house === u.house && o.inside === u.inside && o.brew === u.brew && o.cook === u.cook ? o : u))
    }
    return () => clearInterval(id)
  }, [])
  const state = useRef({ started: false, quiet: false })
  state.current = { started, quiet }

  const say = useCallback((t: string) => {
    setMsg({ id: Date.now(), t }); clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 6500)
  }, [])

  useEffect(() => {
    let g: Game
    try {
      g = new Game(canvas.current!, {
        message: (t) => { if (state.current.started && !state.current.quiet) say(t) },
        breath: (phase, n) => setBreath(phase ? { phase, n } : null),
      })
    } catch (e) { setError(String(e)); return }
    g.input.onLock = (l) => { setLocked(l); g.maze?.lockChanged(l) }
    g.onTalk = (id) => { if (document.pointerLockElement) document.exitPointerLock(); g.input.hold(true); setTalkId(id) }
    g.onShop = (slot) => { if (document.pointerLockElement) document.exitPointerLock(); g.input.hold(true); setShopUi({ mode: 'shop', start: slot }) }
    g.onGarage = () => { if (document.pointerLockElement) document.exitPointerLock(); g.input.hold(true); setGarageUi(true) }
    g.dairy.onPanel = (tab) => { if (document.pointerLockElement) document.exitPointerLock(); g.input.hold(true); setFarmUi(tab as FarmTab) }
    game.current = g
    if (import.meta.env.DEV) (window as unknown as { game: Game }).game = g
    const id = requestAnimationFrame(() => setReady(true))
    return () => { cancelAnimationFrame(id); g.dispose(); game.current = null }
  }, [say])

  useEffect(() => { if (game.current) game.current.ctl.quiet = quiet }, [quiet])

  useEffect(() => {
    if (!configured || dev) return
    void onSignedOut(() => { goHomeRef.current(); setMe(null); setSolo(false) }) // the session ended elsewhere: stop the world, back to the login
    const boot = dummy ? api('me').then(setMe) : hasSession().then((yes) => {
      if (yes) return api('me').then(setMe)
      // back from Google with a code but no session (opened in another browser, or the code was used): say so instead of a silent login screen
      if (new URLSearchParams(location.search).has('code')) { history.replaceState(null, '', location.pathname); setNotice('Sign-in did not finish. Please try again.') }
    })
    // an unreachable backend can stall auth for a long time; show the login anyway instead of an empty meadow
    const t = setTimeout(() => setBooting(false), 6000)
    boot.catch(() => setAutoOn(false)).finally(() => { clearTimeout(t); setBooting(false) })
  }, [])

  const enter = (g: Game, me: Me) => {
    const w = me.world!, mine = w.members.find((m) => m.userId === me.user.id)!, other = w.members.find((m) => m.userId !== me.user.id) ?? null
    g.mySlot = w.myRole === 'gf' ? 1 : 0
    const url = dev ? new URLSearchParams(location.search).get('char') : null
    const s = mine.state
    shopHooks.sync = rememberWardrobe; mergeAccount(me.user.wd) // owned clothes and outfits follow the account (real backend)
    g.equip(isCharId(url) ? url : me.user.cid ?? s?.cid ?? savedChar(me.user.id) ?? defaultChar(w.myRole!)) // the account's choice follows it to any device
    if (s) g.teleport(s.x, s.z, s.yaw, s.po === 'perch' ? 'stand' : s.po); else g.teleport(0, 0, 2.1)
    g.adventure.load(s, other?.state)
    const loop = dev || dummy, net = loop ? new LoopNet(mine, w.code, dev ? undefined : (st) => localSaveState(me.user.id, st)) : new Net(me), mp = new Multiplayer(g, net, dev ? null : other)
    mp.onNote = say
    mp.onPartner = (m, st) => setPartner(m ? { name: m.display, status: st } : null)
    mp.onDress = (id, from) => { equipRef.current(id); say(`${from} chose ${charCard(id).name} for you. Change it any time from the menu.`) }
    g.onPartnerClick = () => { g.input.hold(true); setPanel('dress') }
    net.onStatus = (s, why) => { setLink(s); if (why === 'kicked') say('Soothe is open somewhere else, so this window has gone quiet.') }
    setPartner(other ? { name: other.display, status: loop ? 'offline' : other.status } : null)
    farmHub.me = mine.display; farmHub.open(w.id, !loop) // the couple's farm: this browser's copy now, the world's saved one when it arrives
    g.mp = mp; g.restore(dev ? null : s, dev ? null : other?.state ?? null); g.cam.reveal() // arrive with a slow crane down to your shoulder
    setCoupled(true); try { localStorage.setItem(`soothe-had-world:${me.user.id}`, '1') } catch { /* private mode */ }
  }

  /** remember the body on this device and, when signed in, with the account */
  const keepChar = (id: CharId, m: Me | null) => { saveChar(id, m?.user.id); if (m) rememberChar(id) }
  const begin = (m: Me | null, guest: CharId | 'momo' = 'momo') => {
    setStarted(true)
    const g = game.current!
    g.input.active = true
    sound.setScene('world')
    void goLandscape() // phones: fullscreen + sideways where the browser allows (Play is a tap, so it may)
    if (m?.world?.myRole) { if (guest !== 'momo') { keepChar(guest, m); setMyChar(guest) } enter(g, m) } // the body picked on the home screen
    else { farmHub.me = ''; farmHub.open('solo', false) } // a visit without a world keeps its own farm in this browser
    if (!m?.world?.myRole && guest !== 'momo') { // a guest can walk as either character (solo, no account)
      g.mySlot = charCard(guest).role === 'gf' ? 1 : 0
      if (charCard(guest).kind !== 'glb') g.equip(guest) // built in code: no models to wait for
      else void loadAssets().then(() => { if (game.current === g && state.current.started) g.equip(guest) }).catch(() => say('That character could not load, so Momo is here instead.'))
    }
  }
  // Google login -> session restored -> back in the previous world, with no home screen and no room code
  useEffect(() => {
    if (!autoOn || started || !me || !ready || me.user.username === null) return
    setAutoOn(false)
    if (!me.world) { const k = `soothe-had-world:${me.user.id}`; if (localStorage.getItem(k)) { setLost(true); localStorage.removeItem(k) } return }
    if (!me.world.myRole) return // never picked a character: the home screen
    setRestoring(true)
    void loadAssets().catch((e) => console.warn('character models failed to load', e)).then(() => { if (game.current) begin(me) }).catch((e) => { console.warn('restore failed', e); say('Could not rejoin your world. Pick it up from the home screen.') }).finally(() => setRestoring(false))
  }) // eslint-disable-line react-hooks/exhaustive-deps
  const devBegun = useRef(false)
  useEffect(() => { if (dev && ready && !started && !devBegun.current) { devBegun.current = true; begin(me) } }) // dev shortcut: skip the welcome screen
  // the in-game menu: keys and stick are held off while any panel is open over the world
  const panelRef = useRef(panel); panelRef.current = panel
  const open = (p: typeof panel) => { setPanel(p); game.current?.input.hold(!!p) }
  const resume = () => open(null)
  /** wear a character: remembered for next time, and swapped at once when the world is running */
  const equipRef = useRef<(id: CharId) => void>(() => {})
  const equip = (id: CharId) => { keepChar(id, me); setMyChar(id); const g = game.current; if (state.current.started && g) { if (!g.mp) g.mySlot = charCard(id).role === 'gf' ? 1 : 0; g.equip(id) } }
  equipRef.current = equip
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && state.current.started && !panelRef.current && !document.pointerLockElement && !mazeRef.current) open('pause') }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])
  /** back to the home screen: close the partner connection, return to Momo and the home music. No page reload. */
  const goHome = () => {
    const g = game.current; if (!g) return
    g.reset(); setInMaze(null); sound.setScene('home'); farmHub.close(); setFarmUi(null)
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {})
    clearTimeout(timer.current)
    state.current.started = false; setAutoOn(false)
    setStarted(false); setCoupled(false); setPartner(null); setTogether(false); setLink('connecting'); setQuiet(false); setMsg(null); setBreath(null); setPanel(null)
  }
  const goHomeRef = useRef(goHome); goHomeRef.current = goHome
  /** down into Site Umbra (from the title screen or the pause menu), or start a run over */
  const startMaze = async (o: MazeOptions) => {
    const g = game.current; if (!g) return
    const from = mazeRef.current ?? (state.current.started ? 'world' : 'title')
    setTogether(false); setActOpen(false); setMsg(null); setMazeBusy(true)
    if (document.pointerLockElement) document.exitPointerLock()
    const ok = await g.enterMaze(o).finally(() => setMazeBusy(false))
    if (!ok) { if (!g.maze) setInMaze(null); setMazeErr('Site Umbra could not start on this device. Please try again.'); setPanel('horror'); return }
    setMazeErr(''); setPanel(null)
    setInMaze(from); void goLandscape()
  }
  /** back up: to the title screen or to the meadow, wherever we came from */
  const leaveMaze = () => {
    const g = game.current, from = mazeRef.current; if (!g) return
    g.exitMaze(); setInMaze(null); setPanel(null)
    if (from === 'world') { sound.setScene('world'); g.input.hold(false) } else { sound.setScene('home'); g.input.hold(true) }
  }

  const mp = () => game.current?.mp
  /** photo mode: hide the interface, save one frame to the downloads folder, bring the interface back */
  const photo = async () => {
    const g = game.current; if (!g || shot) return
    setShot(true)
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))) // let the hidden interface paint
    const blob = await g.photo().catch(() => null)
    if (blob) {
      const a = document.createElement('a'), d = new Date(), p = (n: number) => String(n).padStart(2, '0')
      a.href = URL.createObjectURL(blob); a.download = `soothe-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      setFlash(true); setTimeout(() => setFlash(false), 350)
    }
    if (blob) {
      bumpProgress((s) => { s.count.photo++; return s })
      const m = game.current?.mp, who = m?.remote ? m.name : null
      void thumb(blob).then((img) => remember(who ? `A photo with ${who}.` : 'A quiet photo.', img ?? undefined))
    }
    setShot(false); say(blob ? 'Saved to your downloads.' : "That one didn't come out. Try again?")
  }
  const photoRef = useRef(photo); photoRef.current = photo
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.key === 'p' || e.key === 'P') && state.current.started && !panelRef.current && !mazeRef.current && !(e.target as HTMLElement)?.closest?.('input,textarea')) void photoRef.current() }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])
  const getGame = useCallback(() => game.current, [])
  const sit = partner?.name ?? 'them'
  const act = (fn: () => void) => () => { setQuiet(false); fn() }
  const breathing = !!breath
  const ui = started && !quiet && !shot && !inMaze
  const away = !!tv && tv.id > 0 // in a destination: the meadow's own chips (pond, tree, boat, activities) step aside

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#cfe3ee]">
      <canvas ref={canvas} className="game-canvas absolute inset-0 h-full w-full touch-none" onPointerDown={() => quiet && setQuiet(false)} aria-label="A peaceful open meadow. Move Momo with WASD or the joystick, look with the mouse or by dragging." />
      {/* the in-game interface keeps clear of a landscape phone's notch and rounded corners; the picture stays full-bleed */}
      <div className="hud"><Safe name="hud">

      <div className={`pointer-events-none absolute left-5 top-4 text-2xl font-bold tracking-tight text-cream [text-shadow:0_2px_10px_rgba(47,74,54,.55)] transition-opacity duration-700 sm:left-8 sm:top-6 ${ui ? 'opacity-95' : 'opacity-0'}`}>soothe</div>

      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-[11%] flex justify-center px-6">
        {msg && !breathing && ui && (
          <p key={msg.id} className="msg max-w-[34ch] rounded-2xl bg-cream/90 px-4 py-2 text-center font-serif text-base italic leading-snug text-moss shadow-[0_8px_24px_-12px_rgba(47,74,54,.45)]">{msg.t}</p>
        )}
      </div>

      {breathing && breath && (
        <div className="pointer-events-none absolute inset-x-0 top-[9%] flex flex-col items-center gap-3">
          <div className="relative grid h-28 w-28 place-items-center sm:h-32 sm:w-32">
            <div key={`${breath.n}-${breath.phase}`} className={`absolute inset-0 rounded-full bg-cream/80 ${breath.phase === 'in' ? 'breath-in' : breath.phase === 'out' ? 'breath-out' : 'breath-hold'}`} />
          </div>
          <p className="rounded-full bg-cream/95 px-5 py-2 font-serif text-lg italic text-moss">{PHASE[breath.phase]}</p>
        </div>
      )}

      {hol && !adv && ui && (
        <aside aria-label="Emerald Hollow" className="absolute left-3 top-28 max-w-[15rem] rounded-2xl bg-cream/90 p-3 text-sm text-moss shadow">
          <p className="font-serif text-xs uppercase tracking-wide opacity-70">Emerald Hollow{hol.done ? ' · complete' : ''}</p>
          <ul className="mt-1 space-y-0.5">
            {hol.lines.map((l) => <li key={l.label} className={l.done ? 'opacity-60 line-through' : ''}>{l.label}{l.of > 1 ? ` · ${l.n}/${l.of}` : ''}</li>)}
          </ul>
          <p className="mt-1.5 text-xs opacity-80">{hol.hint}</p>
          {hol.partner && <p className="mt-1 text-xs opacity-70">Walk with {hol.partner}. Q holds hands.</p>}
          <button className="chip mt-2 !min-h-9 !px-3 !text-xs" onClick={() => { game.current?.input.hold(true); setNfStart(true) }}>Nightfall…</button>
        </aside>
      )}
      {adv && ui && (
        <aside aria-label="Lumen Ridge" className="absolute left-3 top-16 max-w-[15rem] rounded-2xl bg-cream/90 p-3 text-sm text-moss shadow">
          <p className="font-serif text-xs uppercase tracking-wide opacity-70">{adv.place} · {adv.done ? 'complete' : `chapter ${adv.chapter + 1} of 6`}</p>
          <p className="font-serif text-base">{adv.done ? 'You crossed the whole ridge.' : adv.title}</p>
          {!adv.done && <p className="mt-1 opacity-80">{adv.goal}</p>}
          {adv.partner && <p className="mt-1 text-xs opacity-70">{adv.partner}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {adv.prompt && <button className="chip !min-h-9 !px-3 !text-xs" onClick={() => game.current?.interact()}><Icon n="hand" size={15} />{adv.prompt.key ? `${adv.prompt.key} · ` : ''}{adv.prompt.text}</button>}
            {adv.hand && <button className="chip !min-h-9 !px-3 !text-xs" onClick={() => game.current?.hand()}><Icon n="hand" size={15} />Q · {adv.hand}</button>}
            {adv.chapter === 5 && !adv.done && adv.place === 'Lumen Summit' && <button className="chip !min-h-9 !px-3 !text-xs" onClick={() => game.current?.adventure.onPhoto()}>Summit photo</button>}
          </div>
        </aside>
      )}

      <nav aria-label="Things to do" className={`nav-chips absolute inset-x-0 bottom-0 flex gap-2 pl-[148px] pr-[5rem] pt-2 transition-all duration-700 [&>*:first-child]:ml-auto [&>*:last-child]:mr-auto sm:gap-2 sm:px-4 ${ui && !cr.on && !night && vh.on?.kind !== 5 ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'}`} style={{ paddingBottom: 'max(1.1rem, env(safe-area-inset-bottom))' }}>
        <button className="chip" aria-label="Travel" title="Travel" onClick={act(() => { game.current?.input.hold(true); setTravelOpen(true) })}><Icon n="globe" /><span className="lbl">Travel</span></button>
        {!away && <button className="chip" onClick={act(() => game.current?.ctl.pond())} aria-label="Sit by the pond" title="Sit by the pond"><Icon n="pond" /><span className="lbl">Sit by the pond</span></button>}
        {!away && <button className="chip" onClick={act(() => game.current?.ctl.treeRest())} aria-label="Rest under a tree" title="Rest under a tree"><Icon n="tree" /><span className="lbl">Rest under a tree</span></button>}
        {!away && <button className="chip" onClick={act(() => game.current?.ctl.hilltop())} aria-label="Climb a hill" title="Climb a hill"><Icon n="hill" /><span className="lbl">Climb a hill</span></button>}
        <button className="chip" aria-pressed={breathing} aria-label={breathing ? 'Stop breathing' : 'Breathe together'} title={breathing ? 'Stop breathing' : 'Breathe together'} onClick={act(() => (mp() ? mp()!.breathe() : game.current?.ctl.breathe()))}><Icon n="breathe" /><span className="lbl">{breathing ? 'Stop breathing' : 'Breathe together'}</span></button>
        {!away && <button className="chip" onClick={act(() => game.current?.boatBoard())} aria-label="Row on the river" title="Row on the river"><Icon n="boat" /><span className="lbl">Row on the river</span></button>}
        <button className="chip" onClick={act(() => game.current?.toMountain())} aria-label="Lumen Ridge" title="Lumen Ridge"><Icon n="ridge" /><span className="lbl">Lumen Ridge</span></button>
        <button className="chip" onClick={act(() => game.current?.toHollow())} aria-label="Emerald Hollow" title="Emerald Hollow"><Icon n="leaf" /><span className="lbl">Emerald Hollow</span></button>
        <button className="chip" onClick={act(() => game.current?.toDairy())} aria-label="Meadowbrook Dairy" title="Meadowbrook Dairy"><Icon n="barn" /><span className="lbl">Meadowbrook Dairy</span></button>
        {!away && shop.moto && <button className="chip" onClick={act(() => game.current?.callMoto())} aria-label="Call my Classic 350" title="Call my Classic 350"><Icon n="moto" /><span className="lbl">My Classic 350</span></button>}
        {coupled && <button className="chip" aria-pressed={together} aria-expanded={together} aria-label="Together" title="Together" onClick={() => setTogether(!together)}><Icon n="users" /><span className="lbl">Together</span></button>}
        {!away && <button className="chip" aria-pressed={huntOpen} aria-label="Treasure hunt" title="Treasure hunt" onClick={() => setHuntOpen(!huntOpen)}><Icon n="map" /><span className="lbl">Treasure hunt</span></button>}
        {!away && <button className="chip" aria-pressed={actOpen} aria-label="Activities" title="Activities" onClick={() => setActOpen(!actOpen)}><Icon n="fire" /><span className="lbl">Activities</span></button>}
        <button className="chip" aria-label="Just watch" title="Just watch" onClick={() => { game.current?.ctl.cancel(); setQuiet(true); setMsg(null) }}><Icon n="eye" /><span className="lbl">Just watch</span></button>
      </nav>

      <div className={`transition-opacity duration-700 ${ui ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <Joystick onMove={(x, y) => { if (game.current) { game.current.input.stick.x = x; game.current.input.stick.y = y } }} />
        {cr.on && cr.drv && <DrivePad kmh={cr.kmh} lights={cr.lights} onBrake={(v) => { if (game.current) game.current.input.lift = v }} onHorn={() => game.current?.horn()} onLights={() => game.current?.toggleLights()} />}
        {!cr.on && !vh.on && swim && <FlightPad flying altOnly onToggle={() => {}} onLift={(v) => { if (game.current) game.current.input.lift = v }} />}
        {!cr.on && !vh.on && !swim && <FlightPad flying={flying} onToggle={() => game.current?.toggleFlight()} onLift={(v) => { if (game.current) game.current.input.lift = v }} onJump={pup.hold ? undefined : () => game.current?.jump()} />}
        {vh.on?.kind === 5 && <MotoHud game={getGame} driver={vh.on.driver} />}
        {vh.on?.driver && vh.on.kind === 1 && <FlightPad flying altOnly onToggle={() => {}} onLift={(v) => { if (game.current) game.current.input.lift = v }} />}
      </div>

      {coupled && ui && (
        <div className="pointer-events-none absolute left-5 top-14 flex flex-col items-start gap-1.5 sm:left-8 sm:top-[4.2rem]" aria-live="polite">
          <span className="flex items-center gap-2 rounded-full bg-cream/90 px-3.5 py-1.5 text-sm font-semibold text-moss shadow-[0_6px_16px_-8px_rgba(47,74,54,.5)]">
            <span className={`h-2.5 w-2.5 rounded-full ${!partner ? 'bg-sand' : partner.status === 'online' ? 'bg-[#6fbf73]' : partner.status === 'reconnecting' ? 'animate-pulse bg-[#e8b04a]' : 'bg-moss/30'}`} />
            {!partner ? `Waiting for your person · ${me?.world?.code}` : partner.status === 'online' ? `${partner.name} is here` : partner.status === 'reconnecting' ? `${partner.name} is reconnecting…` : `${partner.name} is away`}
          </span>
          {link !== 'online' && <span className="hint !bg-[#f8e3b8]/95">{link === 'offline' ? 'Disconnected' : 'Reconnecting…'}</span>}
          {hand && <button className="chip pointer-events-auto !min-h-9 !px-3 !text-xs" onClick={() => game.current?.hand()}><Icon n="hand" size={15} />Q · {hand}</button>}
          {drag && <button className="chip pointer-events-auto !min-h-9 !px-3 !text-xs" onClick={() => game.current?.adventure?.drag()}><Icon n="hand" size={15} />G · {drag}</button>}
        </div>
      )}

      {ui && npc && talkId === null && !panel && (
        <div className="absolute left-1/2 top-[34%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Talk">
          <button className="chip" onClick={() => game.current?.talkVillager()}><Icon n="chat" />E · Talk to {npc.name}</button>
        </div>
      )}
      {ui && !panel && !shopUi && talkId === null && (bq.door || bq.inside) && (
        <div className="absolute left-1/2 top-[30%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Linden Atelier">
          {bq.door && <button className="chip" onClick={act(() => game.current?.enterShop())}><Icon n="home" />Step into Linden Atelier</button>}
          {bq.inside && bq.near && <button className="chip" onClick={() => game.current?.interact()}><Icon n="hand" />E · {bq.near}</button>}
          {bq.inside && !bq.near && <button className="chip" onClick={() => game.current?.onShop?.('all')}><Icon n="eye" />Browse the whole shop</button>}
          {bq.inside && <button className="chip" onClick={act(() => game.current?.leaveShop())}><Icon n="exit" />Step outside</button>}
        </div>
      )}
      {ui && !panel && !shopUi && !farmUi && talkId === null && dv.inFarm && (
        <div className="absolute left-1/2 top-[28%] flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2" role="group" aria-label="Meadowbrook Dairy">
          {(() => { const d = game.current?.dairy, panel = (t: FarmTab) => () => d?.onPanel?.(t), c = dv.cow, out: ReactNode[] = []
            if (c) {
              out.push(<button key="pet" className="chip" onClick={act(() => d?.pet())}><Icon n="hand" />E · Pet {c.name}</button>)
              if (c.milk) out.push(<button key="milk" className="chip" onClick={act(() => d?.milk())}><Icon n="coffee" />Milk {c.name}</button>)
              out.push(<button key="about" className="chip" onClick={panel('herd')}><Icon n="eye" />About {c.name}</button>)
            }
            switch (dv.spot) {
              case 'hay': if (!dv.carrying) out.push(<button key="h" className="chip" onClick={act(() => d?.takeHay())}><Icon n="leaf" />E · Take an armful of hay ({dv.hay})</button>)
                out.push(<button key="hb" className="chip" onClick={() => d?.do({ k: 'hay', n: 10 })}>Buy 10 bales</button>)
                if (dv.tractor) out.push(<button key="hf" className="chip" onClick={() => d?.do({ k: 'bale' })}>Bale the fields</button>); break
              case 'trough': if (dv.carrying) out.push(<button key="t" className="chip" onClick={act(() => d?.fillTrough())}><Icon n="leaf" />E · Fill the trough ({dv.carrying} bales)</button>)
                else if (dv.tractor) out.push(<button key="t" className="chip" onClick={act(() => d?.fillTrough(true))}><Icon n="leaf" />E · Unload the hay wagon</button>)
                else out.push(<span key="t" className="chip">Carry hay here from the hay barn</span>); break
              case 'pump': out.push(<button key="p" className="chip" onClick={act(() => d?.pump())}><Icon n="pond" />E · Pump water for the troughs</button>); break
              case 'barn': out.push(<button key="b" className="chip" onClick={act(() => d?.muck())}><Icon n="home" />E · Muck out the stalls</button>); break
              case 'parlour': out.push(dv.parlour ? <button key="m" className="chip" onClick={act(() => d?.parlour())}><Icon n="users" />E · Run the milking parlour</button> : <span key="m" className="chip">Stand by a cow to milk her by hand</span>); break
              case 'milkroom': out.push(<button key="c" className="chip" onClick={() => d?.do({ k: 'coop' })} disabled={!dv.tank}>Sell {dv.tank} L to the co-op</button>, <button key="d" className="chip" onClick={panel('dairy')}>E · Milk tank</button>); break
              case 'bay': out.push(<button key="v" className="chip" onClick={panel('orders')}><Icon n="car" />E · Load the van</button>); if (dv.vanLoad && !dv.vanOut) out.push(<button key="vs" className="chip" onClick={() => d?.do({ k: 'send' })}>Send the van</button>); break
              case 'calves': out.push(<button key="cv" className="chip" onClick={act(() => d?.calves())}><Icon n="heart" />E · Visit the calves</button>); break
              case null: break
              default: out.push(<button key="o" className="chip" onClick={() => game.current?.interact()}><Icon n="barn" />E · {dv.label}</button>)
            }
            out.push(<button key="f" className="chip" onClick={panel('farm')} aria-label="Farm panel"><Icon n="menu" />Farm</button>)
            return out })()}
        </div>
      )}
      {talkId !== null && game.current && <NpcTalk crowd={game.current.crowd} id={talkId} onClose={() => { setTalkId(null); game.current?.input.hold(!!panelRef.current) }} />}

      {ui && (sw.near || sw.on) && (
        <div className="absolute left-1/2 top-[24%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Swing">
          {sw.on ? <>
            <button className="chip" onClick={() => game.current?.swingLeave()}><Icon n="exit" />Get off the swing</button>
          </> : <>
            <button className="chip" onClick={act(() => game.current?.swingMount())}><Icon n="seat" />Sit on the swing</button>
            {sw.pal && <button className="chip" onClick={() => game.current?.swingPush()}><Icon n="push" />Give a push</button>}
          </>}
        </div>
      )}

      {ui && !sw.near && !sw.on && (bt.near || bt.on) && (
        <div className="absolute left-1/2 top-[24%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Boat">
          {bt.on ? <>
            <button className="chip" onClick={() => game.current?.boatLeave()}><Icon n="exit" />Step out of the boat</button>
            <Hint fade t={bt.rowing ? 'W/S row · A/D steer · hold S to turn' : `${sit} is rowing`} />
          </> : <button className="chip" onClick={act(() => game.current?.boatBoard())}><Icon n="boat" />{bt.pal ? `Get in with ${sit}` : 'Get in the boat'}</button>}
        </div>
      )}

      {ui && (vh.near || vh.on) && !cr.on && !bk.on && (
        <div className="absolute left-1/2 top-[24%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label={vh.on?.name ?? vh.near?.name}>
          {vh.on ? <>
            <div className="flex gap-2">
              <button className="chip" disabled={!vh.on.canLeave} onClick={() => game.current?.outer.leave()}>{vh.on.kind === 1 ? 'Climb out' : vh.on.kind === 8 ? 'Step off' : vh.on.kind === 5 ? 'Get off' : 'Get out'}</button>
              {vh.on.kind === 1 && <button className="chip" aria-pressed={vh.on.cockpit} onClick={() => game.current?.outer.toggleCockpit()}>{vh.on.cockpit ? 'Outside view' : 'Cockpit view'}</button>}
            </div>
            <Hint fade t={vh.on.hint} />
            {vh.on.driver && vh.on.speed > 0 && vh.on.kind !== 5 && <span className="hint">{vh.on.speed} km/h</span>}
          </> : <button className="chip" disabled={!!vh.near!.note} onClick={act(() => game.current?.outer.board())}>{vh.near!.note || (vh.near!.kind === 5 ? (vh.near!.pal ? `Hop on behind ${sit}` : vh.near!.driver ? 'Ride the Classic 350' : 'Hop on the back') : vh.near!.pal ? `Join ${sit} in the ${vh.near!.name.toLowerCase()}` : vh.near!.driver ? `Take the ${vh.near!.name.toLowerCase()}` : `Ride the ${vh.near!.name.toLowerCase()}`)}</button>}
        </div>
      )}

      {ui && atGarage && !vh.on && (
        <div className="absolute left-1/2 top-[33%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Enfield Garage">
          <button className="chip" onClick={act(() => game.current?.onGarage?.())}><Icon n="moto" />{shop.moto ? 'Garage · paint and fuel' : 'Garage · the Classic 350'}</button>
        </div>
      )}

      {ui && !vh.near && !vh.on && !sw.near && !sw.on && !bt.near && !bt.on && !cr.on && (bk.near || bk.on) && (
        <div className="absolute left-1/2 top-[24%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Tandem bicycle">
          {bk.on ? <>
            <div className="flex gap-2">
              <button className="chip" onClick={() => game.current?.bikeLeave()}>Hop off</button>
              <button className="chip" onClick={() => game.current?.horn()}>🔔 Ring</button>
            </div>
            <Hint fade t={bk.front ? 'W pedal · S brake · A/D steer · H bell' : `${sit} is steering`} />
          </> : <button className="chip" onClick={act(() => game.current?.bikeBoard())}>{bk.pal ? `Hop on behind ${sit}` : '🚲 Ride the tandem'}</button>}
        </div>
      )}

      {ui && !sw.near && !sw.on && !bt.near && !bt.on && !bk.on && (cr.near || cr.on) && (
        <div className="absolute left-1/2 top-[24%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Car">
          {cr.on ? <>
            <button className="chip" onClick={() => game.current?.carLeave()}><Icon n="exit" />Step out of the car</button>
            <Hint fade t={cr.drv ? 'W/S drive · A/D steer · Space brake · H horn' : `${sit} is driving`} />
          </> : <button className="chip" onClick={act(() => game.current?.carBoard())}><Icon n="car" />{cr.pal ? `Ride with ${sit}` : 'Get in the Maybach'}</button>}
        </div>
      )}

      {ui && !sw.near && !sw.on && !bt.near && !bt.on && !cr.near && !cr.on && bn.i >= 0 && (
        <div className="absolute left-1/2 top-[24%] flex -translate-x-1/2 flex-col items-center gap-2" role="group" aria-label="Bench">
          {bn.on ? <>
            <button className="chip" onClick={() => game.current?.ctl.leaveSeat()}><Icon n="exit" />Stand up</button>
          </> : <>
            <button className="chip" onClick={act(() => game.current?.benchSit(bn.i))}><Icon n="seat" />{bn.pal ? `Sit with ${sit}` : 'Sit on the bench'}</button>
            {bn.bed && <button className="chip" onClick={act(() => game.current?.lieOnBed(bn.i))}><Icon n="bed" />Lie down</button>}
          </>}
        </div>
      )}

      {ui && started && (
        <div className="absolute right-3 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-2 max-[560px]:top-[44%]" role="group" aria-label="Paapie">
          <button className="chip ico" onClick={act(() => (mp() ? mp()!.pullClose() : say('Pull close works when you play together with your person.')))} aria-label={`Pull ${sit} close`} title={`Pull ${sit} close`}><Icon n="magnet" /></button>
          <button className="chip ico" aria-pressed={chained} onClick={act(() => (mp() ? mp()!.chain() : say('The chain works when you play together with your person.')))} aria-label={chained ? 'Unchain' : 'Chain up'} title={chained ? 'Unchain' : 'Chain up'}><Icon n={chained ? 'unchain' : 'chain'} /></button>
          <button className="chip ico" aria-pressed={pup.follow} onClick={act(() => game.current?.whistle())} aria-label={pup.follow ? 'Let Paapie roam' : 'Whistle for Paapie'} title={pup.follow ? 'Let Paapie roam' : 'Whistle for Paapie'}><Icon n="whistle" /></button>
          <button className="chip ico" aria-pressed={pup.hold} onClick={act(() => game.current?.ballToHand())} disabled={pup.busy && !pup.hold} aria-label={pup.hold ? 'Put the ball away' : 'Take out the ball'} title={pup.hold ? 'Put the ball away' : 'Take out the ball'}><Icon n="ball" /></button>
        </div>
      )}
      {ui && started && pup.hold && <AimPad onAim={(x, y) => game.current?.setAim(x, y)} onEnd={(fire) => game.current?.endAim(fire)} />}

      {ui && !sw.on && !bt.on && !bn.on && (pup.near || pup.goat || pup.fire || pup.house || pup.inside) && (
        <div className="absolute bottom-[26%] left-1/2 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2" role="group" aria-label="Paapie and the fire">
          {pup.near && <>
            <button className="chip" onClick={act(() => game.current?.petPup())}><Icon n="paw" />Pet Paapie</button>
            <button className="chip" onClick={act(() => game.current?.sleepWithPup())}><Icon n="moon" />Sleep beside Paapie</button>
          </>}
          {pup.goat && <button className="chip" onClick={act(() => game.current?.petGoat())}><Icon n="paw" />Pet Clover</button>}
          {pup.house && <button className="chip" onClick={act(() => game.current?.enterHouse())}><Icon n="home" />Go into the house</button>}
          {pup.fire && <button className="chip" onClick={act(() => game.current?.fireSit())}><Icon n="fire" />Sit by the fire</button>}
          {pup.inside && <button className="chip" disabled={pup.brew} aria-busy={pup.brew} onClick={act(() => game.current?.makeCoffee())}><Icon n="coffee" />{pup.brew ? 'Brewing…' : 'Make a cup of coffee'}</button>}
          {pup.inside && <button className="chip" disabled={pup.cook} aria-busy={pup.cook} onClick={act(() => game.current?.cook('pancakes'))}><Icon n="fire" />{pup.cook ? 'Cooking…' : 'Make pancakes'}</button>}
          {pup.inside && !pup.cook && <button className="chip" onClick={act(() => game.current?.cook('soup'))}><Icon n="fire" />Make soup</button>}
          {pup.inside && <button className="chip" onClick={act(() => game.current?.leaveHouse())}><Icon n="exit" />Go outside</button>}
        </div>
      )}

      {ui && started && !away && game.current && <HuntHud game={game.current} open={huntOpen} onClose={() => setHuntOpen(false)} />}
      {ui && actOpen && av && game.current && <ActivityMenu v={av} g={game.current} pupNear={pup.near} folk={av.folk} inside={av.inside} onClose={() => setActOpen(false)} />}
      {ui && av && av.fish !== 'idle' && !actOpen && <div className="absolute left-1/2 top-[24%] -translate-x-1/2"><button className="chip" onClick={() => game.current?.fish()}>{av.fish === 'bite' ? '🎣 Reel in now!' : '🎣 Reel in'}</button></div>}
      {ui && av && av.fire && av.fireNear && !actOpen && <div className="absolute bottom-[34%] left-1/2 -translate-x-1/2"><button className="chip" disabled={av.toasting} onClick={() => game.current?.toast()}>🍡 {av.toasting ? 'Toasting…' : 'Toast a marshmallow'}</button></div>}

      {coupled && ui && together && (
        <div className="together absolute bottom-[14.5rem] right-3 grid w-[min(18.5rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-17rem)] gap-3 overflow-y-auto overscroll-contain glass rounded-[26px] p-3 shadow-[0_14px_36px_-14px_rgba(47,74,54,.5)] sm:bottom-24 sm:right-6 sm:max-h-[calc(100dvh-8rem)]" role="group" aria-label="Together">
          {TOGETHER(sit, mp, chained).map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3 className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-[.14em] text-moss/55">{g.title}</h3>
              <div className="grid grid-cols-2 gap-1.5 [@media(max-height:500px)]:grid-cols-1">
                {g.items.map(([icon, label, fn, keep]) => (
                  <button key={label} className="tile" aria-pressed={icon === 'unchain' || undefined} onClick={() => { setQuiet(false); if (!keep) setTogether(false); fn() }}><Icon n={icon} size={17} /><span>{label}</span></button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {locked && !inMaze && <div className="reticle" aria-hidden="true"><i /></div>}
      {ui && (
        <div className="pointer-events-none absolute right-5 top-[15.6rem] hidden [@media(max-height:500px)]:!hidden sm:block">
          <Hint fade t={locked ? 'WASD move · Shift jog, hold to sprint · Esc free mouse' : 'Click to look · WASD move · M map · P photo'} />
        </div>
      )}
      {quiet && <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center"><Hint fade t="Tap anywhere to come back" /></div>}

      <Minimap game={getGame} visible={ui && !away} />
      {started && !inMaze && <HorrorHud game={game.current} mobile={matchMedia('(pointer: coarse)').matches} />}
      {travelOpen && game.current && tv && <TravelPanel game={game.current} v={tv} onClose={() => { setTravelOpen(false); game.current?.input.hold(false) }} />}
      {ui && tv && game.current && !night && <RealmHud game={game.current} v={tv} />}
      {nfStart && game.current && <NightfallStart game={game.current} onClose={() => { setNfStart(false); game.current?.input.hold(false) }} />}
      {flash && <div className="pointer-events-none absolute inset-0 z-50 bg-white/80 transition-opacity duration-300" />}
      <RotateCard />
      <LoadBar />
      <div className={`absolute right-3 z-30 flex gap-2 transition-opacity sm:right-5 ${shot || inMaze ? 'pointer-events-none opacity-0' : ''} ${ui ? 'top-[9.4rem] sm:top-[12.6rem] [@media(max-height:500px)]:top-2 [@media(max-height:500px)]:right-[7.4rem]' : 'top-3 sm:top-4'}`} style={{ marginTop: 'env(safe-area-inset-top)' }}>
        <button aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={!muted} title={muted ? 'Sound off' : 'Sound on'} className="chip ico" onClick={() => sound.toggle()}><Icon n={muted ? 'mute' : 'sound'} /></button>
        {started && <button aria-label="Take a photo" title="Photo (P)" className="chip ico" onClick={() => void photo()}><Icon n="photo" /></button>}
        {started && canFullscreen() && <button aria-label={fs ? 'Exit fullscreen' : 'Fullscreen'} title="Fullscreen" className="chip ico" onClick={() => void toggleFullscreen()}>{fs ? '⤡' : '⤢'}</button>}
        {started && <button aria-label="Menu" title="Menu (Esc)" className="chip ico" onClick={() => open('pause')}><Icon n="menu" /></button>}
      </div>
      </Safe></div>
      <Safe name="panels">
      {panel === 'pause' && <PauseMenu coupled={coupled} code={me?.world?.code} onResume={resume} onSettings={() => setPanel('settings')} onCharacters={() => setPanel('characters')} onWardrobe={() => { setPanel(null); game.current?.input.hold(true); setShopUi({ mode: 'wardrobe', start: 'all' }) }} onJournal={() => setPanel('journal')} onHome={() => (coupled ? setPanel('leave') : goHome())} onHorror={() => setPanel('horror')} />}
      {panel === 'characters' && <CharacterPicker current={myChar ?? defaultChar(me?.world?.myRole ?? 'bf')} onEquip={equip} onClose={() => (started ? setPanel('pause') : setPanel(null))} />}
      {panel === 'dress' && <CharacterPicker forName={partner?.name ?? 'them'} current={game.current?.mp?.remote?.charId ?? 'gf'} onEquip={(id) => { game.current?.mp?.dress(id); say(`You chose ${charCard(id).name} for ${partner?.name ?? 'them'}.`); resume() }} onClose={resume} />}
      {shopUi && <Suspense fallback={null}><Boutique mode={shopUi.mode} start={shopUi.start} current={game.current?.charId ?? null}
        body={(() => { const c = game.current?.charId ?? myChar; return c && isRed(c) ? c : ((game.current?.mySlot ?? 0) === 1 ? 'rg' : 'rb') as RedId })()}
        onClose={() => { setShopUi(null); game.current?.input.hold(!!panelRef.current) }}
        onWear={(id, now) => { const g = game.current; if (now) equip(id); else if (g && g.charId === id) g.equip(id) }} /></Suspense>}
      {garageUi && <Suspense fallback={null}><GaragePanel game={getGame} say={say} onClose={() => { setGarageUi(false); game.current?.input.hold(!!panelRef.current) }} /></Suspense>}
      {farmUi && <Suspense fallback={null}><FarmPanel key={farmUi} tab={farmUi} near={dv.spot} onClose={() => { setFarmUi(null); game.current?.input.hold(!!panelRef.current) }} /></Suspense>}
      {panel === 'leave' && <LeaveConfirm code={me?.world?.code} onStay={() => setPanel('pause')} onLeave={goHome} />}
      {panel === 'settings' && <SettingsPanel me={me} onMe={setMe} onClose={() => (started && !inMaze ? setPanel('pause') : setPanel(null))} />}
      {panel === 'horror' && <Suspense fallback={null}><MazeMenu error={mazeErr} busy={mazeBusy} from={inMaze ? 'maze' : started ? 'world' : 'title'} onStart={(o) => void startMaze(o)} onClose={() => setPanel(started && !inMaze ? 'pause' : null)} /></Suspense>}
      {inMaze && game.current && <Suspense fallback={null}><Safe name="maze"><MazeHud game={game.current} from={inMaze} blocked={!!panel} onExit={leaveMaze} onRestart={(o) => void startMaze(o)} onMenu={() => setPanel('horror')} onSettings={() => setPanel('settings')} /></Safe></Suspense>}
      {panel === 'journal' && <JournalPanel shared={coupled} onClose={() => setPanel('pause')} />}
      {panel === 'about' && <AboutPanel onClose={() => setPanel(null)} />}
      {!inMaze && (booting || restoring || (autoOn && !started && !!me?.world?.myRole && me.user.username !== null && !error)) && <Splash text={restoring || me ? 'Returning to your world…' : 'Opening soothe…'} />}
      {lost && !inMaze && !started && !booting && me && !me.world && <p role="status" className="absolute inset-x-4 top-4 z-30 mx-auto max-w-md rounded-2xl bg-cream/95 px-4 py-3 text-center text-sm font-semibold text-moss shadow">Your previous world is no longer available. Create a new room below, or join your partner's code.</p>}
      {!started && !inMaze && !booting && me && me.user.username === null && <UsernameSetup me={me} onMe={setMe} onPanel={setPanel} onSignOut={() => { signOut().finally(() => location.reload()) }} />}
      {!started && !inMaze && !booting && !me && !solo && <Login notice={notice} onPanel={setPanel} onMe={setMe} onGuest={() => { try { sessionStorage.setItem('soothe-guest', '1') } catch { /* fine */ } setSolo(true) }} />}
      {!started && !inMaze && !booting && !restoring && (solo || (me && me.user.username !== null)) && !(autoOn && !!me?.world?.myRole && !error) && (
        <Home onPanel={setPanel} me={me} onMe={setMe} ready={ready} error={error} onPlay={begin}
          onAccount={() => { try { sessionStorage.removeItem('soothe-guest') } catch { /* fine */ } signOut().finally(() => location.reload()) }} />
      )}
      </Safe>
    </div>
  )
}
