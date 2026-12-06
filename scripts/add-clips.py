#!/usr/bin/env python3
"""Copy named animation clips from one GLB into another (same skeleton, matched by node name).

usage: python3 scripts/add-clips.py <from.glb> <into.glb> <out.glb> Clip_A Clip_B ...
The full 43-clip library lives in git: git show 5e1e534:public/models/anims.glb > /tmp/full.glb
"""
import json, struct, sys


def read(p):
    b = open(p, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    return j, bytearray(b[o + 8:o + 8 + bl])


def write(p, j, binc):
    while len(binc) % 4: binc.append(0)
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    j['buffers'][0]['byteLength'] = len(binc)
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    total = 12 + 8 + len(js) + 8 + len(binc)
    with open(p, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(binc), 0x004E4942)); f.write(binc)


src, sbin = read(sys.argv[1])
dst, dbin = read(sys.argv[2])
names = sys.argv[4:]
node_by_name = {n.get('name'): i for i, n in enumerate(dst['nodes'])}
have = {a['name'] for a in dst.get('animations', [])}
for anim in src['animations']:
    if anim['name'] not in names or anim['name'] in have: continue
    acc_map = {}

    def copy_acc(i):
        if i in acc_map: return acc_map[i]
        a = dict(src['accessors'][i]); bv = src['bufferViews'][a['bufferView']]
        data = sbin[bv.get('byteOffset', 0) + a.get('byteOffset', 0):][:bv['byteLength'] - a.get('byteOffset', 0)]
        while len(dbin) % 4: dbin.append(0)
        nbv = {'buffer': 0, 'byteOffset': len(dbin), 'byteLength': len(data)}
        dbin.extend(data); dst['bufferViews'].append(nbv)
        a['bufferView'] = len(dst['bufferViews']) - 1; a.pop('byteOffset', None)
        dst['accessors'].append(a); acc_map[i] = len(dst['accessors']) - 1
        return acc_map[i]

    samplers = [{**s, 'input': copy_acc(s['input']), 'output': copy_acc(s['output'])} for s in anim['samplers']]
    channels = []
    for c in anim['channels']:
        nm = src['nodes'][c['target']['node']].get('name')
        if nm not in node_by_name: continue
        channels.append({'sampler': c['sampler'], 'target': {**c['target'], 'node': node_by_name[nm]}})
    dst.setdefault('animations', []).append({'name': anim['name'], 'samplers': samplers, 'channels': channels})
    print('added', anim['name'], len(channels), 'channels')
write(sys.argv[3], dst, dbin)
