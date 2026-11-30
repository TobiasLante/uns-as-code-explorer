// 0.2.22 K (owner's 8D list 20.11.2026: „Vergleiche innerhalb eines Datensatzes … immer rechnen“; own run eightd-1: a lane may run only the
// plugin's scripts): ONE fixed, read-only script both lanes may run, allowed by a prefix rule like the plugin's — no arbitrary code. Standard
// library only; it reads one CSV of the lane and prints JSON.
export const COMPARE_COLUMNS = 'compare_columns.py';
export const COMPARE_COLUMNS_PY = String.raw`"""compare_columns.py — one column against another in one CSV of this folder (the UNS-as-Code Explorer, read only).
  --file <csv> --by <column> --value <column> [--where <column>=<value> ...]
numeric by numeric: n, pearson, spearman, the mean of --value per quartile of --by
category by numeric: per category n, sum, mean, min, max, share_above_0
Prints JSON. Reads only the named file (inside this folder); writes nothing."""
import argparse, csv, json, math, os, sys

def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None

def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return r

def pearson(a, b):
    n = len(a)
    if n < 3:
        return None
    ma, mb = sum(a) / n, sum(b) / n
    sa = math.sqrt(sum((x - ma) ** 2 for x in a))
    sb = math.sqrt(sum((y - mb) ** 2 for y in b))
    if sa == 0 or sb == 0:
        return None
    return round(sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb), 4)

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--file', required=True)
    p.add_argument('--by', required=True)
    p.add_argument('--value', required=True)
    p.add_argument('--where', action='append', default=[])
    a = p.parse_args()
    here = os.path.realpath(os.getcwd())
    f = os.path.realpath(os.path.join(here, a.file))
    if not f.startswith(here + os.sep) or not f.endswith('.csv'):
        sys.exit('only a .csv file inside this folder')
    with open(f, newline='', encoding='utf-8') as h:
        rows = list(csv.DictReader(h))
    for w in a.where:
        k, _, v = w.partition('=')
        rows = [r for r in rows if r.get(k) == v]
    for c in (a.by, a.value):
        if rows and c not in rows[0]:
            sys.exit('no column %s in %s' % (c, a.file))
    pairs = [(r.get(a.by), num(r.get(a.value))) for r in rows]
    pairs = [(x, y) for x, y in pairs if y is not None and x not in (None, '')]
    out = {'file': a.file, 'by': a.by, 'value': a.value, 'where': a.where, 'rows': len(rows), 'n': len(pairs)}
    nx = [num(x) for x, _ in pairs]
    if pairs and all(v is not None for v in nx) and len(set(nx)) > 5:
        xs, ys = nx, [y for _, y in pairs]
        out['kind'] = 'numeric by numeric'
        out['pearson'] = pearson(xs, ys)
        out['spearman'] = pearson(ranks(xs), ranks(ys))
        srt = sorted(zip(xs, ys))
        q = []
        for i in range(4):
            part = srt[len(srt) * i // 4: len(srt) * (i + 1) // 4]
            if part:
                q.append({'quartile': i + 1, 'by_from': part[0][0], 'by_to': part[-1][0], 'n': len(part), 'mean': round(sum(y for _, y in part) / len(part), 4)})
        out['quartiles'] = q
    else:
        out['kind'] = 'category by numeric'
        g = {}
        for x, y in pairs:
            g.setdefault(x, []).append(y)
        out['groups'] = sorted(({'key': k, 'n': len(v), 'sum': round(sum(v), 4), 'mean': round(sum(v) / len(v), 4), 'min': min(v), 'max': max(v), 'share_above_0': round(sum(1 for y in v if y > 0) / len(v), 4)} for k, v in g.items()), key=lambda d: -d['n'])
    print(json.dumps(out, ensure_ascii=False))

main()
`;
