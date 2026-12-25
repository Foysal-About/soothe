import { readFileSync } from 'node:fs'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** load a .glb from public/ in node (tests): textures are dropped first, since node has no image decoder */
export function loadGlb(path: string): Promise<GLTF> {
  const buf = readFileSync(path), dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const jsonLen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLen)))
  delete json.images; delete json.textures; delete json.samplers
  for (const m of json.materials ?? []) { delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; delete m.extensions; if (m.pbrMetallicRoughness) { delete m.pbrMetallicRoughness.baseColorTexture; delete m.pbrMetallicRoughness.metallicRoughnessTexture } }
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (json[k]) json[k] = json[k].filter((e: string) => !/texture/i.test(e))
  let js = new TextEncoder().encode(JSON.stringify(json)); const pad = (4 - (js.length % 4)) % 4
  if (pad) { const p = new Uint8Array(js.length + pad); p.set(js); p.fill(0x20, js.length); js = p }
  const bin = buf.subarray(20 + jsonLen), out = new Uint8Array(20 + js.length + bin.length), o = new DataView(out.buffer)
  out.set(buf.subarray(0, 12)); o.setUint32(8, out.length, true); o.setUint32(12, js.length, true); o.setUint32(16, 0x4e4f534a, true)
  out.set(js, 20); out.set(bin, 20 + js.length)
  return new Promise((res, rej) => new GLTFLoader().parse(out.buffer, '', res, rej))
}
