#!/usr/bin/env node
// Re-encode the textures inside .glb / .gltf files as WebP (EXT_texture_webp, which three's GLTFLoader reads natively),
// optionally shrinking them. Rerun it after rebuilding a model (for example gf.glb / bf.glb in the character sandbox).
// Needs `cwebp` on the PATH (macOS: brew install webp). Idempotent: textures that are already WebP are skipped.
//
//   node scripts/webp-textures.mjs --max 1024 public/models/gf.glb public/models/bf.glb
//   node scripts/webp-textures.mjs public/models/nature/*.gltf      (keeps size; writes .webp next to the .gltf)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const maxAt = args.indexOf('--max'), MAX = maxAt >= 0 ? Number(args.splice(maxAt, 2)[1]) : 0
const QUALITY = 90
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webp-'))

/** PNG/JPEG bytes in, WebP bytes out (no larger than MAX on the long side, if set) */
function toWebp(bytes, name) {
  const i = path.join(tmp, `${name}.img`), o = path.join(tmp, `${name}.webp`)
  fs.writeFileSync(i, bytes)
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20), png = bytes.readUInt32BE(0) === 0x89504e47
  const resize = MAX && png && Math.max(w, h) > MAX ? (w >= h ? ['-resize', String(MAX), '0'] : ['-resize', '0', String(MAX)]) : []
  execFileSync('cwebp', ['-quiet', '-q', String(QUALITY), '-m', '6', ...resize, i, '-o', o])
  return fs.readFileSync(o)
}

/** point every texture at its image through EXT_texture_webp and declare the extension */
function declareWebp(j) {
  for (const t of j.textures ?? []) if (t.source !== undefined) { t.extensions = { ...t.extensions, EXT_texture_webp: { source: t.source } }; delete t.source }
  for (const k of ['extensionsUsed', 'extensionsRequired']) j[k] = [...new Set([...(j[k] ?? []), 'EXT_texture_webp'])]
}

const pad4 = (n) => (n + 3) & ~3
function glb(file) {
  const b = fs.readFileSync(file)
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`)
  const jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString()), bin = b.subarray(28 + jl)
  const views = j.bufferViews.map((v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength))
  let n = 0
  for (const [k, im] of (j.images ?? []).entries()) {
    if (im.mimeType === 'image/webp' || im.bufferView === undefined) continue
    views[im.bufferView] = toWebp(Buffer.from(views[im.bufferView]), `${k}`); im.mimeType = 'image/webp'; n++
  }
  if (!n) return console.log(`${file}: already WebP`)
  declareWebp(j)
  // repack the binary chunk view by view (accessors address views, so they stay valid)
  const parts = []; let off = 0
  j.bufferViews.forEach((v, i) => { v.byteOffset = off; v.byteLength = views[i].length; parts.push(views[i], Buffer.alloc(pad4(off + views[i].length) - off - views[i].length)); off = pad4(off + views[i].length) })
  j.buffers[0].byteLength = off
  const json = Buffer.from(JSON.stringify(j)), jsonPad = Buffer.concat([json, Buffer.alloc(pad4(json.length) - json.length, 0x20)])
  const out = Buffer.concat([Buffer.alloc(12), Buffer.alloc(8), jsonPad, Buffer.alloc(8), ...parts])
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(jsonPad.length, 12); out.writeUInt32LE(0x4e4f534a, 16)
  out.writeUInt32LE(off, 20 + jsonPad.length); out.writeUInt32LE(0x004e4942, 24 + jsonPad.length)
  const before = b.length
  fs.writeFileSync(file, out)
  console.log(`${file}: ${n} textures, ${(before / 1e6).toFixed(1)} MB -> ${(out.length / 1e6).toFixed(1)} MB`)
}

const converted = new Map() // png path -> webp path, shared by several .gltf files
function gltf(file) {
  const dir = path.dirname(file), j = JSON.parse(fs.readFileSync(file, 'utf8'))
  let n = 0
  for (const im of j.images ?? []) {
    if (!im.uri || /\.webp$/i.test(im.uri) || im.uri.startsWith('data:')) continue
    const src = path.join(dir, decodeURIComponent(im.uri)), dst = src.replace(/\.(png|jpe?g)$/i, '.webp')
    if (!converted.has(src)) { fs.writeFileSync(dst, toWebp(fs.readFileSync(src), path.basename(src))); converted.set(src, dst) }
    im.uri = encodeURI(path.basename(dst)); im.mimeType = 'image/webp'; n++
  }
  if (!n) return console.log(`${file}: already WebP`)
  declareWebp(j)
  fs.writeFileSync(file, JSON.stringify(j))
  console.log(`${file}: ${n} textures`)
}

for (const f of args) (f.endsWith('.glb') ? glb : gltf)(f)
// the source images of converted .gltf files are no longer referenced
for (const src of converted.keys()) fs.rmSync(src)
fs.rmSync(tmp, { recursive: true, force: true })
