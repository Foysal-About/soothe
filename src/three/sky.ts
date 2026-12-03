import * as THREE from 'three'
import { fbm, rng } from './noise'

export const SUN_DIR = new THREE.Vector3(-0.55, 0.42, 0.62).normalize()
/** the yaw that faces the day sun; every sky keeps the sun/moon on this side so "watch the sunset" always faces the same way */
export const SUN_YAW = Math.atan2(SUN_DIR.x, SUN_DIR.z)
export const HORIZON = new THREE.Color('#e9f0e2')
export const ZENITH = new THREE.Color('#4d9be0')

export function buildSky() {
  const group = new THREE.Group()
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uSun: { value: SUN_DIR }, uZ: { value: ZENITH }, uH: { value: HORIZON }, uMid: { value: new THREE.Color('#9fd3f2') }, uGlow: { value: new THREE.Color('#ffcc80') }, uBand: { value: new THREE.Color('#000000') } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uSun, uZ, uH, uMid, uGlow, uBand; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD); float y = d.y;
          vec3 c = mix(uH, uMid, smoothstep(0.0, 0.22, y));
          c = mix(c, uZ, smoothstep(0.18, 0.85, y));
          float s = max(dot(d, normalize(uSun)), 0.0);
          c += uGlow * (pow(s, 6.0) * 0.28 + pow(s, 600.0) * 3.0);
          vec2 sd = normalize(uSun.xz); float az = pow(max(dot(normalize(d.xz + 1e-4), sd), 0.0), 2.0); // a glow along the horizon on the sun's side
          c += uBand * az * (1.0 - smoothstep(0.0, 0.4, y)) * smoothstep(-0.08, 0.03, y);
          c += uGlow * pow(s, 24.0) * 0.07;
          c = mix(c, uH, smoothstep(0.02, -0.08, y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  dome.renderOrder = -10; group.add(dome)

  // stars: fixed points on the upper sky, faded in at night by `stars.material.opacity`
  const sr = rng(77), sp: number[] = []
  for (let i = 0; i < 650; i++) { const a = sr() * 6.2832, e = Math.asin(0.04 + 0.96 * sr()), r = 860; sp.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r) }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3))
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#f4f6ff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false }))
  stars.renderOrder = -9; stars.frustumCulled = false; stars.visible = false; group.add(stars)
  // an occasional shooting star on a clear night
  const sGeo = new THREE.BufferGeometry(); sGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3))
  const streak = new THREE.Line(sGeo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, fog: false, depthTest: false, depthWrite: false }))
  streak.renderOrder = -8; streak.frustumCulled = false; streak.visible = false; group.add(streak)
  const sOrigin = new THREE.Vector3(), sDir = new THREE.Vector3(); let sAge = -1, sNext = 6, night = 0

  // layered mountain ranges far beyond the walkable land: lighter and bluer the further they are
  const ranges: THREE.Mesh[] = []
  const layers = [{ r: 340, h: 120, c: '#6f84a8', seed: 1 }, { r: 420, h: 150, c: '#92a6c6', seed: 2 }, { r: 500, h: 130, c: '#b6c6dc', seed: 3 }]
  for (const L of layers) {
    const n = 240, pos: number[] = [], colr: number[] = [], idx: number[] = []
    const base = new THREE.Color(L.c), snow = new THREE.Color('#eef2fa'), haze = new THREE.Color(HORIZON)
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, nx = Math.cos(a) * 2.2, nz = Math.sin(a) * 2.2
      const ridge = 1 - Math.abs(2 * fbm(nx + L.seed * 7, nz + L.seed * 3, 5) - 1)
      const h = L.h * (0.25 + 0.75 * Math.pow(ridge, 1.4))
      pos.push(Math.cos(a) * L.r, -30, Math.sin(a) * L.r, Math.cos(a) * L.r, h, Math.sin(a) * L.r)
      const bottom = base.clone().lerp(haze, 0.7), top = base.clone().lerp(snow, Math.max(0, (h / L.h - 0.72) * 3.2))
      colr.push(bottom.r, bottom.g, bottom.b, top.r, top.g, top.b)
      if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.setIndex(idx)
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true }))
    m.frustumCulled = false; ranges.push(m); group.add(m)
  }

  // soft sprite clouds drifting with the wind
  const c = document.createElement('canvas'); c.width = c.height = 128
  const x = c.getContext('2d')!, gr = x.createRadialGradient(64, 64, 4, 64, 64, 62)
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace
  const R = rng(5), clouds: { s: THREE.Sprite; v: number }[] = []
  for (let k = 0; k < 20; k++) {
    const cx = (R() - 0.5) * 1400, cz = (R() - 0.5) * 1400, cy = 110 + R() * 70, sz = 60 + R() * 80
    for (let j = 0; j < 6; j++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false, fog: false, color: j < 2 ? '#e8e6f0' : '#fffaf0' }))
      sp.position.set(cx + (R() - 0.5) * sz * 1.4, cy + (R() - 0.3) * 12 + (j < 2 ? -6 : 0), cz + (R() - 0.5) * sz * 0.5)
      sp.scale.set(sz * (0.7 + R() * 0.6), sz * 0.42, 1); sp.userData.base = sp.material.color.clone(); group.add(sp); clouds.push({ s: sp, v: 1.4 + (k % 4) * 0.35 })
    }
  }

  // distant birds
  const wingG = new THREE.BufferGeometry()
  wingG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1.1, 0.05, -0.2, 0.9, 0, 0.3], 3))
  const birdMat = new THREE.MeshBasicMaterial({ color: '#3d4a52', side: THREE.DoubleSide, fog: true })
  const birds = Array.from({ length: 7 }, (_, i) => {
    const b = new THREE.Group(), l = new THREE.Mesh(wingG, birdMat), r = new THREE.Mesh(wingG, birdMat)
    r.scale.x = -1; b.add(l, r); b.scale.setScalar(0.9 + (i % 3) * 0.3); group.add(b)
    return { b, l, r, a: R() * 6.28, rad: 50 + R() * 90, h: 22 + R() * 26, sp: 0.05 + R() * 0.05, cx: (R() - 0.5) * 120, cz: (R() - 0.5) * 120, ph: R() * 6 }
  })

  return {
    group,
    /** the dome's colours (the shared HORIZON/ZENITH are written in place by the atmosphere) */
    dome: dome.material as THREE.ShaderMaterial,
    /** night: stars on, birds away; tone multiplies the mountains and clouds */
    setLook(starsOpacity: number, tone: THREE.Color) {
      stars.visible = starsOpacity > 0.01; stars.material.opacity = starsOpacity; night = starsOpacity
      for (const b of birds) b.b.visible = starsOpacity < 0.3
      for (const m of ranges) (m.material as THREE.MeshBasicMaterial).color.copy(tone)
      for (const c of clouds) (c.s.material as THREE.SpriteMaterial).color.copy(c.s.userData.base).multiply(tone)
    },
    update(t: number, dt: number, cam: THREE.Vector3, wind: number) {
      dome.position.copy(cam); stars.position.copy(cam); streak.position.copy(cam)
      if (night > 0.6) {
        sNext -= dt
        if (sAge < 0 && sNext <= 0) {
          const a = Math.random() * 6.283, e = 0.6 + Math.random() * 0.6
          sOrigin.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(850); sDir.set(-Math.sin(a), -0.35, Math.cos(a)).normalize()
          sAge = 0; sNext = 16 + Math.random() * 22
        }
      }
      if (sAge >= 0) {
        sAge += dt; const head = sOrigin.clone().addScaledVector(sDir, 700 * sAge), tail = head.clone().addScaledVector(sDir, -90 * Math.min(1, sAge * 5))
        ;(sGeo.attributes.position as THREE.BufferAttribute).set([tail.x, tail.y, tail.z, head.x, head.y, head.z]); sGeo.attributes.position.needsUpdate = true
        streak.visible = true; streak.material.opacity = Math.max(0, 1 - sAge / 0.8) * night
        if (sAge > 0.8) { sAge = -1; streak.visible = false }
      }
      for (const m of ranges) m.position.set(cam.x * 0.98, 0, cam.z * 0.98)
      for (const c of clouds) {
        c.s.position.x += c.v * dt * (0.6 + wind)
        if (c.s.position.x - cam.x > 800) c.s.position.x -= 1600
      }
      for (const b of birds) {
        const a = b.a + t * b.sp
        b.b.position.set(cam.x + b.cx + Math.cos(a) * b.rad, b.h + Math.sin(t * 0.3 + b.ph) * 3, cam.z + b.cz + Math.sin(a) * b.rad)
        b.b.rotation.y = -a + Math.PI
        const f = Math.sin(t * 7 + b.ph) * 0.7
        b.l.rotation.z = f; b.r.rotation.z = -f
      }
    },
  }
}
