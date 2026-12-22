// Keyboard, mouse, touch-drag look and pointer lock for the game canvas. The touch joystick writes `stick` (x right, y down).
const MOVE_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ', 'c']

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
  private looks = new Map<number, { x: number; y: number; moved: number }>()
  private canvas: HTMLCanvasElement; private h: InputHandlers
  /** set by the game: while true Shift is a faster flight and C descends */
  flying = false
  /** touch up/down buttons for flight, -1..1 */
  lift = 0
  /** the touch Sprint button (Nightfall) */
  sprint = false
  readonly axes = { x: 0, y: 0, mag: 0, run: false, fast: false, kb: false, lift: 0 }

  constructor(canvas: HTMLCanvasElement, h: InputHandlers) {
    this.canvas = canvas; this.h = h
    addEventListener('keydown', this.kd); addEventListener('keyup', this.ku); addEventListener('blur', this.blur)
    canvas.addEventListener('pointerdown', this.pd); canvas.addEventListener('pointermove', this.pm); canvas.addEventListener('pointerup', this.pu); canvas.addEventListener('pointercancel', this.pu)
    document.addEventListener('pointerlockchange', this.plc)
    canvas.addEventListener('wheel', this.wheel, { passive: true })
  }

  /** a menu is open: stop everything the keys and stick were doing, and ignore them until resumed */
  hold(on: boolean) { this.active = !on; if (on) { this.keys.clear(); this.stick.x = this.stick.y = 0; this.lift = 0; this.looks.clear() } }

  /** movement intent this frame: x right, y forward (each -1..1, length at most 1), and whether to run */
  read() {
    const k = this.keys, a = this.axes
    let x = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0)
    let y = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0)
    a.kb = !!(x || y)
    if (!x && !y) { x = this.stick.x; y = -this.stick.y }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l }
    a.x = x; a.y = y; a.mag = l
    // keyboard: Shift is a brisk walk, and a run once held for a moment (see Controller); joystick: a firm push is a brisk walk, a full push a run
    a.run = k.has('shift') || this.sprint || (!a.kb && l > 0.93)
    a.fast = !this.flying && !a.kb && !a.run && l > 0.62
    a.lift = Math.max(-1, Math.min(1, (k.has(' ') ? 1 : 0) - (this.flying && k.has('c') ? 1 : 0) + this.lift)) // Space up, C down
    return a
  }

  private kd = (e: KeyboardEvent) => {
    if (!this.active || (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return
    const k = (e.key ?? '').toLowerCase() // Chrome autofill sends key events without a key
    if (k === ' ' && !e.repeat) this.h.jump?.()
    if (k === 'q' && !e.repeat) this.h.hand?.()
    if (k === 'g' && !e.repeat) this.h.drag?.()
    if (MOVE_KEYS.includes(k)) { e.preventDefault(); this.keys.add(k) } else if (k === 'e' && !e.repeat) this.h.wave(); else if (k === 'f' && !e.repeat) this.h.fly?.(); else if (k === 'h' && !e.repeat) this.h.horn?.(); else if (!e.repeat && k.length === 1) this.h.key?.(k)
  }
  private ku = (e: KeyboardEvent) => {
    const k = (e.key ?? '').toLowerCase(); this.keys.delete(k)
    // some browsers click a focused button on Space's keyup: a chip clicked earlier (Just watch, Places) must not fire mid-jump
    if (this.active && k === ' ' && !(e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) e.preventDefault()
  }
  private blur = () => this.keys.clear()
  private plc = () => { this.locked = document.pointerLockElement === this.canvas; this.onLock?.(this.locked) }
  private wheel = (e: WheelEvent) => this.h.zoom(e.deltaY)
  private pd = (e: PointerEvent) => {
    try { this.canvas.setPointerCapture(e.pointerId) } catch { /* synthetic or already-ended pointer */ }
    this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 })
  }
  private pm = (e: PointerEvent) => {
    if (this.locked) { this.h.rotate(e.movementX, e.movementY); return }
    const l = this.looks.get(e.pointerId); if (!l) return
    const dx = e.clientX - l.x, dy = e.clientY - l.y, k = e.pointerType === 'touch' ? 1.3 : 1
    l.x = e.clientX; l.y = e.clientY; l.moved += Math.abs(dx) + Math.abs(dy)
    this.h.rotate(dx * k, dy * k)
  }
  private pu = (e: PointerEvent) => {
    const l = this.looks.get(e.pointerId); this.looks.delete(e.pointerId)
    if (l && l.moved < 8 && e.type === 'pointerup') this.h.click(e)
  }

  dispose() {
    const c = this.canvas
    removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); removeEventListener('blur', this.blur)
    c.removeEventListener('pointerdown', this.pd); c.removeEventListener('pointermove', this.pm); c.removeEventListener('pointerup', this.pu); c.removeEventListener('pointercancel', this.pu); c.removeEventListener('wheel', this.wheel)
    document.removeEventListener('pointerlockchange', this.plc)
  }
}
