import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { POSTURES, applyEmote, clone } from '../character/pose'
import type { Look, Role } from '../three/humanoid'
import { makeRig } from '../three/skinned'

/** A small turntable preview of a character. Owns its own tiny renderer and tears it down on unmount. */
export function CharacterPreview({ role, look, className = '' }: { role: Role; look: Look; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }) } catch { return }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.toneMapping = THREE.NeutralToneMapping
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight('#fff2dd', '#b9d3a5', 2.1))
    const sun = new THREE.DirectionalLight('#fff0d0', 2.2); sun.position.set(2, 4, 3); scene.add(sun)
    const rig = makeRig(role, look); rig.terrain = false; scene.add(rig.root)
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
    const mid = rig.height * 0.5
    cam.position.set(0, mid + 0.1, rig.height * 2.25); cam.lookAt(0, mid + 0.05, 0)
    const size = () => {
      const w = canvas.clientWidth || 200, h = canvas.clientHeight || 260
      renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix()
    }
    size()
    const pose = clone(POSTURES.stand); let raf = 0, t = 0, last = performance.now(), spin = 0.5, drag = false, lx = 0
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt
      if (!drag) spin += dt * 0.35
      rig.root.rotation.y = spin
      const p = clone(pose); applyEmote(p, 'wave', t % 6, 2.6) // a friendly wave every few seconds
      if (t % 6 > 2.6) { p.smile = 0.7 }
      rig.apply({ p: t % 6 < 2.6 ? p : pose, walkW: 0, phase: 0, run: 0, speed: 0, swim: 0, swimCycle: 0, swimSpeed: 0, t, blink: Math.max(0, Math.sin(t * 2.3) - 0.96) * 25, idleBreath: Math.sin(t * 1.7) * 0.5 + 0.5, lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0 })
      renderer.render(scene, cam); raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const down = (e: PointerEvent) => { drag = true; lx = e.clientX; canvas.setPointerCapture(e.pointerId) }
    const move = (e: PointerEvent) => { if (drag) { spin += (e.clientX - lx) * 0.012; lx = e.clientX } }
    const up = () => { drag = false }
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up)
    addEventListener('resize', size)
    return () => {
      cancelAnimationFrame(raf); removeEventListener('resize', size)
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up)
      rig.dispose?.(); renderer.dispose()
    }
  }, [role, look])
  return <canvas ref={ref} className={`touch-none ${className}`} aria-label={`Preview of your ${role === 'bf' ? 'boyfriend' : 'girlfriend'} character. Drag to turn.`} />
}
