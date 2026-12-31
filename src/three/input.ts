// Keyboard, mouse, touch-drag look and pointer lock for the game canvas. The touch joystick writes `stick` (x right, y down).
const MOVE_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ', 'c', 'alt']

export interface InputHandlers {
  rotate(dx: number, dy: number): void
  zoom(dy: number): void
  /** a tap or click that did not drag */
  click(e: PointerEvent): void
  wave(): void
  /** F: wings on or off */
  fly?(): void
  /** H: the car's horn */
  horn?(): void
  /** Space pressed (on foot: jump) */
  jump?(): void
  /** G: pull the partner along, let go, or pull free */
  drag?(): void
  /** Q: offer, take or let go of a hand */
  hand?(): void
  /** any other letter key (Nightfall: L, R, T, V) */
  key?(k: string): void
}

export class Input {
  stick = { x: 0, y: 0 }
  active = false // keys do nothing until the player presses Play on the home screen
  locked = false
  onLock?: (locked: boolean) => void
  private keys = new Set<string>()
  private looks = new Map<number, { x: number; y: number; moved: number; t: number; touch: boolean }>()
  private pinch = 0 // finger spread of a two-finger pinch on the canvas (0: none)
  private canvas: HTMLCanvasElement; private h: InputHandlers
  /** set by the game: while true Shift is a faster flight and C descends */
  flying = false
  /** touch up/down buttons for flight, -1..1 */
  lift = 0
  /** the touch Sprint button (Nightfall) */
  sprint = false
  /** separate throttle and brake 0..1: the motorcycle's touch pedals write `pedal`; a gamepad's triggers land in `pad` */
  pedal = { gas: 0, brake: 0 }
  readonly pad = { gas: 0, brake: 0, on: false }
  private padBtn: boolean[] = []
  readonly axes = { x: 0, y: 0, mag: 0, run: false, fast: false, slow: false, kb: false, lift: 0 }
  /** Caps Lock is on: the keyboard walk is a brisk one (read from every key event, so it follows the light on the key) */
  private caps = false

  constructor(canvas: HTMLCanvasElement, h: InputHandlers) {
    this.canvas = canvas; this.h = h
    addEventListener('keydown', this.kd); addEventListener('keyup', this.ku); addEventListener('blur', this.blur)
    canvas.addEventListener('pointerdown', this.pd); canvas.addEventListener('pointermove', this.pm); canvas.addEventListener('pointerup', this.pu); canvas.addEventListener('pointercancel', this.pu)
    document.addEventListener('pointerlockchange', this.plc)
    canvas.addEventListener('wheel', this.wheel, { passive: true })
    canvas.addEventListener('contextmenu', this.noMenu) // a long press while looking must not open the browser's menu
  }
  private noMenu = (e: Event) => e.preventDefault()

  /** a movement key (WASD, arrows, Shift, Space, C, Alt) is held right now */
  held(k: string) { return this.active && this.keys.has(k) }
  /** a menu is open: stop everything the keys and stick were doing, and ignore them until resumed */
  hold(on: boolean) { this.active = !on; if (on) this.release() }
  /** let go of everything held (a menu opened, or the page went to the background mid-touch and never got its pointerup) */
  release() { this.keys.clear(); this.stick.x = this.stick.y = 0; this.lift = 0; this.sprint = false; this.pedal.gas = this.pedal.brake = 0; this.looks.clear(); this.pinch = 0 }

  /** a gamepad, if one is connected: left stick moves, right stick looks, RT/LT are throttle and brake, A jumps, B interacts, Y sounds the horn */
  private gamepad(): { x: number; y: number } | null {
    const P = this.pad; P.gas = P.brake = 0
    let gp: Gamepad | null = null
    try { for (const g of navigator.getGamepads?.() ?? []) if (g && g.connected) { gp = g; break } } catch { /* not allowed here */ }
    P.on = !!gp; if (!gp || !this.active) return null
    const dz = (v = 0) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85), b = gp.buttons
    P.gas = b[7]?.value ?? 0; P.brake = b[6]?.value ?? 0
    const lx = dz(gp.axes[2]), ly = dz(gp.axes[3]); if (lx || ly) this.h.rotate(lx * 14, ly * 9)
    const press = (i: number, f?: () => void) => { const d = !!b[i]?.pressed; if (d && !this.padBtn[i]) f?.(); this.padBtn[i] = d }
    press(0, this.h.jump); press(1, () => this.h.wave()); press(3, this.h.horn)
    const x = dz(gp.axes[0]), y = -dz(gp.axes[1])
    return x || y ? { x, y } : null
  }

  /** movement intent this frame: x right, y forward (each -1..1, length at most 1), and whether to run */
  read() {
    const k = this.keys, a = this.axes
    let x = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0)
    let y = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0)
    a.kb = !!(x || y)
    const gp = this.gamepad()
    if (!x && !y) { x = this.stick.x; y = -this.stick.y }
    if (!x && !y && gp) { x = gp.x; y = gp.y }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l }
    a.x = x; a.y = y; a.mag = l
    // keyboard: Shift is a jog, and a sprint once held for a moment; Alt a slow walk, Caps Lock a brisk one (see Controller).
    // Joystick: the push picks the pace (Controller.stickSpeed); these flags only mark where it may run (0.76) or walk briskly (0.52)
    a.run = k.has('shift') || this.sprint || (!a.kb && l > 0.76)
    a.fast = !this.flying && !a.run && (a.kb ? this.caps : l > 0.52)
    a.slow = a.kb && k.has('alt')
    a.lift = Math.max(-1, Math.min(1, (k.has(' ') ? 1 : 0) - (this.flying && k.has('c') ? 1 : 0) + this.lift)) // Space up, C down
    return a
  }

  private kd = (e: KeyboardEvent) => {
    if (!this.active || (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return
    const k = (e.key ?? '').toLowerCase() // Chrome autofill sends key events without a key
    this.caps = e.getModifierState?.('CapsLock') ?? this.caps
    if (k === ' ' && !e.repeat) this.h.jump?.()
    if (k === 'q' && !e.repeat) this.h.hand?.()
    if (k === 'g' && !e.repeat) this.h.drag?.()
    if (MOVE_KEYS.includes(k)) { e.preventDefault(); this.keys.add(k) } else if (k === 'e' && !e.repeat) this.h.wave(); else if (k === 'f' && !e.repeat) this.h.fly?.(); else if (k === 'h' && !e.repeat) this.h.horn?.(); else if (!e.repeat && k.length === 1) this.h.key?.(k)
  }
  private ku = (e: KeyboardEvent) => {
    const k = (e.key ?? '').toLowerCase(); this.keys.delete(k); this.caps = e.getModifierState?.('CapsLock') ?? this.caps
    if (k === 'alt') e.preventDefault() // Windows would focus the browser's menu bar
    // some browsers click a focused button on Space's keyup: a chip clicked earlier (Just watch, Places) must not fire mid-jump
    if (this.active && k === ' ' && !(e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) e.preventDefault()
  }
  private blur = () => this.keys.clear()
  private plc = () => { this.locked = document.pointerLockElement === this.canvas; this.onLock?.(this.locked) }
  private wheel = (e: WheelEvent) => this.h.zoom(e.deltaY)
  private pd = (e: PointerEvent) => {
    try { this.canvas.setPointerCapture(e.pointerId) } catch { /* synthetic or already-ended pointer */ }
    this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0, t: e.timeStamp, touch: e.pointerType === 'touch' })
    this.pinch = 0
  }
  /** two fingers on the canvas: their spread zooms (and they stop turning the view) */
  private spread() { const t = [...this.looks.values()].filter((l) => l.touch); return t.length === 2 ? Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) : 0 }
  private pm = (e: PointerEvent) => {
    if (this.locked) { this.h.rotate(e.movementX, e.movementY); return }
    const l = this.looks.get(e.pointerId); if (!l) return
    const dx = e.clientX - l.x, dy = e.clientY - l.y, ms = Math.max(1, e.timeStamp - l.t)
    l.x = e.clientX; l.y = e.clientY; l.t = e.timeStamp; l.moved += Math.abs(dx) + Math.abs(dy)
    const s = this.spread()
    if (s) { if (this.pinch) this.h.zoom((this.pinch - s) * 4); this.pinch = s; l.moved += 8; return } // pinching: zoom, never a tap
    // touch: slow drags are precise, quick flicks turn further (an acceleration curve, capped so one jumpy event cannot spin the view)
    const k = l.touch ? 1.1 + Math.min(0.9, (Math.hypot(dx, dy) / ms) * 0.45) : 1
    this.h.rotate(Math.max(-90, Math.min(90, dx * k)), Math.max(-90, Math.min(90, dy * k)))
  }
  private pu = (e: PointerEvent) => {
    const l = this.looks.get(e.pointerId); this.looks.delete(e.pointerId); this.pinch = 0
    if (l && l.moved < 8 && e.type === 'pointerup') this.h.click(e)
  }

  dispose() {
    const c = this.canvas
    removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); removeEventListener('blur', this.blur)
    c.removeEventListener('pointerdown', this.pd); c.removeEventListener('pointermove', this.pm); c.removeEventListener('pointerup', this.pu); c.removeEventListener('pointercancel', this.pu); c.removeEventListener('wheel', this.wheel); c.removeEventListener('contextmenu', this.noMenu)
    document.removeEventListener('pointerlockchange', this.plc)
  }
}

/** a short buzz on phones that can (Android; iOS Safari ignores it), never with a mouse */
export function buzz(p: number | number[]) {
  try { if (typeof navigator !== 'undefined' && navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(p) } catch { /* not allowed here */ }
}
