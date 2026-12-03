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

export function loadAssets(): Promise<Assets> {
  cache ??= (async () => {
    const l = new GLTFLoader().setPath(MODEL_DIR)
    const get = (f: string) => l.loadAsync(f)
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
  })()
  return cache
}
