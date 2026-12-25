import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

// Rigged characters and animation clips (Quaternius Universal Base Characters + Universal Animation Library, CC0).
// Everything shares one 65-bone UE-style skeleton, so one set of clips drives both bodies and every hairstyle.
// gf.glb / bf.glb are the finished characters. The base bodies and hair files are only a fallback for a role whose
// finished file is missing, so they are downloaded only then. Textures are WebP (scripts/webp-textures.mjs).
export const MODEL_DIR = `${import.meta.env.BASE_URL}models/`
export const HAIR_FILES = ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'] as const

export interface Assets { male?: GLTF; female?: GLTF; hair: Record<string, GLTF>; gf?: GLTF; bf?: GLTF; clips: Record<string, THREE.AnimationClip> }

let cache: Promise<Assets> | null = null
export let assets: Assets | null = null

/** download progress of the models for the loading bar: 0..1, or null when nothing is loading */
let prog: number | null = null
const subs = new Set<() => void>()
export const modelProgress = () => prog
export function onModelProgress(f: () => void) { subs.add(f); return () => { subs.delete(f) } }
function setProg(p: number | null) {
  if (p !== null && prog !== null && Math.round(p * 100) === Math.round(prog * 100)) return // one update per percent, not per network chunk
  prog = p; subs.forEach((f) => f())
}

export function loadAssets(): Promise<Assets> {
  cache ??= (async () => {
    const l = new GLTFLoader().setPath(MODEL_DIR)
    // each file counts equally (they are about the same size); a file sits at 95 % until parsed, and a missing one drops out
    const files = new Map<string, number>()
    const report = () => { let s = 0; files.forEach((v) => { s += v }); setProg(files.size ? s / files.size : 0) }
    const get = (f: string) => new Promise<GLTF>((ok, fail) => {
      files.set(f, 0); report()
      l.load(f, (g) => { files.set(f, 1); report(); ok(g) }, (e) => { if (e.total) { files.set(f, Math.min(0.95, e.loaded / e.total)); report() } }, (err) => { files.delete(f); report(); fail(err) })
    })
    const [anims, gf, bf] = await Promise.all([get('anims.glb'), get('gf.glb').catch(() => undefined), get('bf.glb').catch(() => undefined)])
    const [male, female, ...hairs] = await Promise.all([
      bf ? undefined : get('Superhero_Male_FullBody.gltf'), gf ? undefined : get('Superhero_Female_FullBody.gltf'),
      ...(gf && bf ? [] : HAIR_FILES.map((h) => get(`${h}.gltf`))),
    ])
    const clips: Record<string, THREE.AnimationClip> = {}
    for (const c of anims.animations) clips[c.name] = c
    const hair: Record<string, GLTF> = {}
    hairs.forEach((g, i) => { if (g) hair[HAIR_FILES[i]] = g })
    return (assets = { male, female, hair, gf, bf, clips })
  })().finally(() => setProg(null))
  return cache
}
