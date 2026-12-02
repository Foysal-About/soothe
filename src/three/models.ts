import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

// Rigged characters and animation clips (Quaternius Universal Base Characters + Universal Animation Library, CC0).
// Everything shares one 65-bone UE-style skeleton, so one set of clips drives both bodies and every hairstyle.
export const MODEL_DIR = `${import.meta.env.BASE_URL}models/`
export const HAIR_FILES = ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'] as const

export interface Assets { male: GLTF; female: GLTF; hair: Record<string, GLTF>; brows: { m: GLTF; f: GLTF }; gf?: GLTF; bf?: GLTF; clips: Record<string, THREE.AnimationClip> }

let cache: Promise<Assets> | null = null
export let assets: Assets | null = null

export function loadAssets(): Promise<Assets> {
  cache ??= (async () => {
    const l = new GLTFLoader().setPath(MODEL_DIR)
    const get = (f: string) => l.loadAsync(f)
    const gfP = get('gf.glb').catch(() => undefined)   // custom styled girl (dress, hair and skirt bones); falls back to the base female if missing
    const bfP = get('bf.glb').catch(() => undefined)   // custom styled boyfriend (same idea as gf.glb)
    const [male, female, anims, bm, bf, ...hairs] = await Promise.all([
      get('Superhero_Male_FullBody.gltf'), get('Superhero_Female_FullBody.gltf'), get('anims.glb'), get('Eyebrows_Regular.gltf'), get('Eyebrows_Female.gltf'),
      ...HAIR_FILES.map((h) => get(`${h}.gltf`)),
    ])
    const clips: Record<string, THREE.AnimationClip> = {}
    for (const c of anims.animations) clips[c.name] = c
    const hair: Record<string, GLTF> = {}
    HAIR_FILES.forEach((h, i) => { hair[h] = hairs[i] })
    return (assets = { male, female, hair, brows: { m: bm, f: bf }, gf: await gfP, bf: await bfP, clips })
  })()
  return cache
}
