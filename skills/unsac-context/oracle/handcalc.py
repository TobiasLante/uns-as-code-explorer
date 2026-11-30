#!/usr/bin/env python3
"""Hand calculation for the MCP oracles — independent of the Explorer code.
usage: handcalc.py <model-dir (osf-schemas checkout)> <recording.jsonl> <machine-id> [<machine-id> ...]
Joins BUSINESS records to a machine by the model's names (id, code, erpMachineRef, aliases), per source, last state per id."""
import json, sys, glob, base64, collections
model, rec, machines = sys.argv[1], sys.argv[2], sys.argv[3:]
site = f'{model}/sites/werk1'
insts = {}
for f in glob.glob(f'{site}/instances/*.json'):
    j = json.load(open(f)); arr = j.get('instances') if isinstance(j, dict) and 'instances' in j else (j if isinstance(j, list) else [j])
    for i in arr: insts[i['id']] = (i, f[len(model) + 1:])
def eid(x):
    p = []
    while x in insts: p.append(insts[x][0]['code']); x = insts[x][0].get('partOf')
    if x: p.append(x)
    return '.'.join(reversed(p))
ident = {m['busMachineId']: m for m in json.load(open(f'{site}/mappings/machine-identity.json'))['machines']}
sources = {}
for f in glob.glob(f'{site}/sources/rest/*.json'):
    s = json.load(open(f)); sources[s['sourceId']] = (s, f[len(model) + 1:])
def src_of(subject):
    toks = subject.split('.')
    for t in toks:
        if t in sources: return t
def data(m):
    d = m['data']
    if m.get('encoding') == 'base64': d = base64.b64decode(d).decode()
    d = json.loads(d) if isinstance(d, str) else d
    return d.get('data', d) if isinstance(d, dict) else {}
last = {}
for l in open(rec):
    m = json.loads(l)
    if m['stream'] != 'BUSINESS': continue
    sid = src_of(m['subject'])
    if not sid: continue
    d = data(m); key = d.get(next((c['smAttribute'] for c in sources[sid][0].get('columnMappings', []) if c.get('isId')), ''), None) or m['subject'].split('.')[-1].replace('%2E', '.')
    last[(sid, key)] = d
out = {}
for mid in machines:
    names = {mid: 'id', insts[mid][0]['code']: 'code'} if mid in insts else {}
    e = ident.get(mid)
    if e:
        names.setdefault(e['erpMachineRef'], 'erp')
        for a in e.get('erpMachineRefAliases') or []: names.setdefault(a, 'alias')
    groups = collections.defaultdict(list)
    for (sid, key), d in last.items():
        for f in ('equipment_ref', 'machine_ref'):
            if d.get(f) in names: groups[f'{sid}|{sources[sid][0]["profileRef"]}|{f}'].append(key); break
    out[mid] = {'element_id': eid(mid) if mid in insts else None, 'instanceFile': insts.get(mid, (None, None))[1], 'names': names,
                'groups': {g: {'count': len(v), 'ids': sorted(v)} for g, v in sorted(groups.items())}}
print(json.dumps(out, indent=1))
