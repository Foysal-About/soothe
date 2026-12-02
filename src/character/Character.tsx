import { memo } from 'react'
import type { Pose } from './pose'

const BODY = '#f2a07b', BODY_D = '#d98a6c', CREAM = '#fff0d8', SCARF = '#8cc6e6', INK = '#2e2a3a'
const L1 = 20, L2 = 20

/** Static SVG skeleton. Joints are tagged data-j and driven imperatively by makeRig (no React re-renders). */
export const Character = memo(function Character() {
  const limb = (id: string, col: string, w: number, len: number, child: React.ReactNode) => (
    <g data-j={id}>
      <line x1="0" y1="0" x2="0" y2={len} stroke={col} strokeWidth={w} strokeLinecap="round" />
      {child}
    </g>
  )
  const leg = (s: 'L' | 'R', col: string) =>
    limb(`leg${s}`, col, 12.5, L1,
      <g data-j={`shin${s}`} transform={`translate(0 ${L1})`}>
        <line x1="0" y1="0" x2="0" y2={L2} stroke={col} strokeWidth="11.5" strokeLinecap="round" />
        <g data-j={`foot${s}`} transform={`translate(0 ${L2})`}>
          <ellipse cx="5" cy="0" rx="9" ry="5" fill={col === BODY ? '#e8896a' : '#c97558'} />
        </g>
      </g>)
  const arm = (s: 'L' | 'R', col: string) =>
    limb(`arm${s}`, col, 9.5, 14,
      <g data-j={`fore${s}`} transform="translate(0 14)">
        <line x1="0" y1="0" x2="0" y2="13" stroke={col} strokeWidth="9" strokeLinecap="round" />
        <circle cx="0" cy="14" r="5.4" fill={col} />
      </g>)

  return (
    <g data-j="root">
      <defs>
        <radialGradient id="bodyG" cx=".38" cy=".3" r=".8"><stop offset="0" stopColor="#ffc3a0" /><stop offset=".6" stopColor="#f2a07b" /><stop offset="1" stopColor="#e07f69" /></radialGradient>
        <radialGradient id="rim" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#ffb7e0" stopOpacity=".55" /><stop offset="1" stopColor="#ffb7e0" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse data-j="shadow" cx="0" cy="2" rx="30" ry="7" fill="#2f4a36" opacity=".2" />
      <g data-j="body">
        <g data-j="tail"><circle cx="-20" cy="-8" r="9" fill={CREAM} /></g>
        <g data-j="legLg">{leg('L', BODY_D)}</g>
        <g data-j="tBack">
          <g data-j="shoulderL" transform="translate(2 -32)">{arm('L', BODY_D)}</g>
        </g>
        <g data-j="tMain">
          <ellipse cx="0" cy="-22" rx="52" ry="62" fill="url(#rim)" /><ellipse data-j="torsoShape" cx="0" cy="-20" rx="20" ry="26" fill="url(#bodyG)" />
          <ellipse data-j="belly" cx="4" cy="-16" rx="12.5" ry="16" fill={CREAM} />
          <g data-j="scarfTail" transform="translate(-14 -40)">
            <path d="M0 0 q-12 4 -16 16 q8 -2 18 -8z" fill={SCARF} />
          </g>
          <ellipse cx="0" cy="-42" rx="18" ry="6.5" fill={SCARF} />
          <g data-j="head" transform="translate(0 -50)">
            <circle cx="-15" cy="-19" r="8.5" fill={BODY_D} />
            <circle cx="15" cy="-21" r="8.5" fill={BODY} />
            <circle cx="15" cy="-21" r="4.5" fill="#f7b9a0" />
            <g data-j="sprout" transform="translate(1 -24)">
              <path d="M0 2 q-1 -10 3 -16" stroke="#6ea46f" strokeWidth="3" fill="none" strokeLinecap="round" />
              <ellipse cx="-4" cy="-15" rx="8" ry="4.5" transform="rotate(-30 -4 -15)" fill="#8bc58a" />
              <ellipse cx="9" cy="-17" rx="8.5" ry="4.5" transform="rotate(25 9 -17)" fill="#a9d796" />
            </g>
            <circle cx="0" cy="0" r="26" fill="url(#bodyG)" />
            <g data-j="face">
              <circle data-j="cheekL" cx="-12" cy="8" r="5" fill="#f2808a" />
              <circle data-j="cheekR" cx="14" cy="8" r="5" fill="#f2808a" />
              <g data-j="eyeL">
                <ellipse data-j="eyeLo" rx="5" ry="6.8" fill={INK} />
                <circle cx="1.6" cy="-2.6" r="2" fill="#fff" /><circle cx="-1.6" cy="2.4" r="1" fill="#fff" opacity=".7" />
                <path data-j="arcUp" d="M-5.5 2.5 Q0 -6 5.5 2.5" stroke={INK} strokeWidth="2.8" fill="none" strokeLinecap="round" opacity="0" />
                <path data-j="arcDn" d="M-5.5 -1 Q0 5.5 5.5 -1" stroke={INK} strokeWidth="2.8" fill="none" strokeLinecap="round" opacity="0" />
              </g>
              <g data-j="eyeR">
                <ellipse data-j="eyeRo" rx="5" ry="6.8" fill={INK} />
                <circle cx="1.6" cy="-2.6" r="2" fill="#fff" /><circle cx="-1.6" cy="2.4" r="1" fill="#fff" opacity=".7" />
                <path data-j="arcUp" d="M-5.5 2.5 Q0 -6 5.5 2.5" stroke={INK} strokeWidth="2.8" fill="none" strokeLinecap="round" opacity="0" />
                <path data-j="arcDn" d="M-5.5 -1 Q0 5.5 5.5 -1" stroke={INK} strokeWidth="2.8" fill="none" strokeLinecap="round" opacity="0" />
              </g>
              <g data-j="mouthG">
                <ellipse data-j="mouthO" cx="0" cy="2" rx="4" ry="0" fill="#7a3a3f" />
                <path data-j="mouthP" d="M-6 0 Q0 6 6 0" stroke={INK} strokeWidth="2.4" fill="none" strokeLinecap="round" />
              </g>
            </g>
          </g>
        </g>
        <g data-j="legRg">{leg('R', BODY)}</g>
        <g data-j="tFront">
          <g data-j="shoulderR" transform="translate(2 -32)">{arm('R', BODY)}</g>
        </g>
      </g>
    </g>
  )
})

export interface Frame {
  x: number; y: number; s: number
  facing: number           // -1..1 smoothed, sign = direction
  p: Pose
  walkW: number; phase: number
  t: number; blink: number; idleBreath: number
  shadowBoost?: number
}

const rad = Math.PI / 180
const set = (el: Element | undefined, v: string) => el && el.setAttribute('transform', v)
const f2 = (n: number) => n.toFixed(2)

export function makeRig(root: SVGGElement) {
  const J: Record<string, SVGElement> = {}
  root.querySelectorAll<SVGElement>('[data-j]').forEach((e) => { J[e.dataset.j!] = e })
  // eyes share data-j names for their arcs; fetch them per-eye
  const arcs = (eye: SVGElement) => ({
    up: eye.querySelector('[data-j="arcUp"]') as SVGElement, dn: eye.querySelector('[data-j="arcDn"]') as SVGElement,
    o: eye.querySelector('ellipse') as SVGElement, hi: eye.querySelector('circle') as SVGElement,
  })
  const eL = arcs(J.eyeL), eR = arcs(J.eyeR)
  root.setAttribute('transform', 'translate(-999 -999)')

  return function apply(f: Frame) {
    const { p, walkW: w, phase, t, s } = f
    const phL = phase, phR = phase + Math.PI
    const sL = Math.sin(phL), sR = Math.sin(phR)
    const A = 34, K = 52

    const hipL = p.hipL - w * A * sL, hipR = p.hipR - w * A * sR
    const kneeL = p.kneeL + w * K * Math.max(0, Math.cos(phL)), kneeR = p.kneeR + w * K * Math.max(0, Math.cos(phR))
    const drop = (h: number, k: number) => L1 * Math.cos(h * rad) + L2 * Math.cos((h + k) * rad)
    // ground the lowest foot -> weight, natural bob, no sliding feet
    const hipY = Math.max(drop(hipL, kneeL), drop(hipR, kneeR)) + p.lift + w * 1.2 * Math.abs(Math.cos(phase))

    const breath = f.idleBreath
    const ba = p.breathAmt
    const lean = p.torso + w * (6 + 2.2 * Math.sin(2 * phase + 0.6)) - ba * 4
    const sway = w * 2.4 * Math.sin(phase + 0.3)
    const sign = f.facing < 0 ? -1 : 1
    const turnT = Math.abs(f.facing)
    const sx = s * sign * (0.62 + 0.38 * turnT)
    const squash = 1 - 0.015 * Math.abs(Math.cos(phase)) * w

    root.setAttribute('transform', `translate(${f2(f.x)} ${f2(f.y)}) scale(${f2(sx)} ${f2(s * squash)})`)
    set(J.body, `translate(${f2(sway)} ${f2(-hipY)})`)
    set(J.shadow, `translate(0 0) scale(${f2(1 - Math.min(0.35, (hipY - 30) / 140))} 1)`)
    J.shadow.setAttribute('opacity', f2(0.2 + (f.shadowBoost ?? 0)))

    set(J.legLg, `rotate(${f2(hipL)})`); set(J.legRg, `rotate(${f2(hipR)})`)
    // leg groups: leg* inside legLg/Rg wrapper -> rotate the inner limb
    set(J.legL, `rotate(0)`); set(J.legR, `rotate(0)`)
    set(J.shinL, `translate(0 ${L1}) rotate(${f2(kneeL)})`); set(J.shinR, `translate(0 ${L1}) rotate(${f2(kneeR)})`)
    set(J.footL, `translate(0 ${L2}) rotate(${f2(-(hipL + kneeL) * 0.85)})`); set(J.footR, `translate(0 ${L2}) rotate(${f2(-(hipR + kneeR) * 0.85)})`)

    const tr = `translate(0 0) rotate(${f2(lean)}) scale(1 ${f2(1 + 0.018 * breath + 0.09 * ba)})`
    set(J.tBack, tr); set(J.tMain, tr); set(J.tFront, tr)

    const armSwing = (ph: number) => 30 * Math.sin(ph) * w
    const shL = p.shL + armSwing(phL) - ba * 10, shR = p.shR + armSwing(phR) - ba * 10
    set(J.armL, `rotate(${f2(shL)})`); set(J.armR, `rotate(${f2(shR)})`)
    set(J.foreL, `translate(0 14) rotate(${f2(p.elL - w * (12 + 10 * Math.max(0, sL)))})`)
    set(J.foreR, `translate(0 14) rotate(${f2(p.elR - w * (12 + 10 * Math.max(0, sR)))})`)

    // head with a little lag against the body + look
    const headRot = p.head - lean * 0.55 - w * 2.5 * Math.sin(phase + 1.1) + 1.2 * breath
    set(J.head, `translate(${f2(Math.sin(t * 0.7) * 0.4)} ${f2(-50 + breath * -0.5)}) rotate(${f2(headRot)})`)
    set(J.sprout, `translate(1 -24) rotate(${f2(-lean * 0.8 + 9 * Math.sin(t * 2.1) + w * 14 * Math.sin(phase * 2 - 1))})`)
    set(J.scarfTail, `translate(-14 -40) rotate(${f2(-14 * w + 12 * Math.sin(t * 2.6 + phase) * (0.4 + w) - 6)})`)
    set(J.tail, `translate(0 0) rotate(${f2(Math.sin(t * 3.1) * 8 + w * 16 * Math.sin(phase))})`)

    // face
    const fr = p.front, ex = 5.5 * (1 - fr) + p.lookX * 5 * (1 - fr * 0.4), ey = -2 + p.lookY * 3.2
    set(J.face, `translate(${f2(ex)} ${f2(ey)})`)
    const sep = 9 + 1.5 * fr
    set(J.eyeL, `translate(${f2(-sep + 6 * (1 - fr) - 2)} 0)`); set(J.eyeR, `translate(${f2(sep + 4 * (1 - fr))} 0)`)
    const open = Math.max(0.05, p.open * (1 - f.blink))
    const arcA = Math.abs(p.arc)
    for (const e of [eL, eR]) {
      e.o.setAttribute('ry', f2(6.8 * open)); e.o.setAttribute('opacity', f2(1 - arcA)); e.hi.setAttribute('opacity', f2((1 - arcA) * Math.min(1, open * 1.4)))
      e.up.setAttribute('opacity', f2(Math.max(0, p.arc))); e.dn.setAttribute('opacity', f2(Math.max(0, -p.arc)))
    }
    set(J.mouthG, `translate(${f2(7 * (1 - fr) + p.lookX * 1.5)} 12)`)
    const sm = Math.max(0, Math.min(1.1, p.smile))
    J.mouthP.setAttribute('d', `M-6 0 Q0 ${f2(2 + 9 * sm)} 6 0`)
    J.mouthP.setAttribute('opacity', f2(1 - Math.min(1, p.mouth * 1.6)))
    J.mouthO.setAttribute('ry', f2(p.mouth * 6.5)); J.mouthO.setAttribute('cy', f2(2 + p.mouth * 3))
    J.cheekL.setAttribute('opacity', f2(0.25 + 0.5 * p.blush)); J.cheekR.setAttribute('opacity', f2(0.25 + 0.5 * p.blush))
  }
}
