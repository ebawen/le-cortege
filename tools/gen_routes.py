#!/usr/bin/env python3
"""Pré-calcule les 5 itinéraires de cortège sur le réseau de rues réel de Besançon (nav.bin)."""
import json, struct, heapq

ROOT = '/home/mohaz/projects/le-cortege'
d = json.load(open(ROOT + '/public/data/game_data.json'))
g = d['grid']
cols, rows, cell, x0, z0 = g['cols'], g['rows'], g['cell'], g['x0'], g['z0']
N = cols * rows
buf = open(ROOT + '/public/data/nav.bin', 'rb').read()
WALK = buf[4 + 2 * N: 4 + 3 * N]

def to_rc(x, z):
    return (min(rows - 2, max(1, round((z - z0) / cell))), min(cols - 2, max(1, round((x - x0) / cell))))

def walk(r, c):
    return 1 <= r < rows - 1 and 1 <= c < cols - 1 and bool(WALK[r * cols + c]) and -885 <= x0 + c * cell <= 885 and -1190 <= z0 + r * cell <= 1190

def findwalk(x, z, R=70):
    r0, c0 = to_rc(x, z)
    best = None; bd = 1e9
    for rad in range(R + 1):
        for dr in range(-rad, rad + 1):
            for dc in range(-rad, rad + 1):
                if rad > 0 and abs(dr) != rad and abs(dc) != rad: continue
                r, c = r0 + dr, c0 + dc
                if walk(r, c):
                    dist = math_hypot(r - r0, c - c0)
                    if dist < bd: bd = dist; best = (r, c)
        if best and rad >= bd + 2: return best
    return best

def math_hypot(a, b): return (a * a + b * b) ** 0.5

def astar(a, b):
    start, goal = findwalk(*a), findwalk(*b)
    openq = [(0, 0, start)]
    best = {start: 0}; prev = {}
    cnt = 0
    while openq:
        _, gcur, cur = heapq.heappop(openq)
        if cur == goal: break
        if gcur > best.get(cur, 1e18) + 0.01: continue
        r, c = cur
        for dr, dc, cost in ((1,0,1),(-1,0,1),(0,1,1),(0,-1,1),(1,1,1.414),(-1,1,1.414),(1,-1,1.414),(-1,-1,1.414)):
            nr, nc = r + dr, c + dc
            if walk(nr, nc) and (dr == 0 or dc == 0 or (walk(r, nc) and walk(nr, c))):
                ng = gcur + cost
                if ng < best.get((nr, nc), 1e18) - 1e-4:
                    best[(nr, nc)] = ng
                    prev[(nr, nc)] = cur
                    cnt += 1
                    heapq.heappush(openq, (ng + math_hypot(goal[0]-nr, goal[1]-nc) * 1.05, ng, (nr, nc)))
    if goal not in best: raise RuntimeError(f'No path {a} -> {b}')
    out = []; cur = goal
    while cur in prev: out.append(cur); cur = prev[cur]
    out.append(start); out.reverse()
    return [(round(x0 + c * cell, 1), round(z0 + r * cell, 1)) for (r, c) in out]

def point_at_fraction(pts, frac):
    lens = [0]
    for i in range(1, len(pts)):
        lens.append(lens[-1] + math_hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]))
    total = lens[-1]
    target = total * frac
    for i in range(1, len(lens)):
        if lens[i] >= target:
            t = (target - lens[i-1]) / max(1e-6, lens[i] - lens[i-1])
            return [round(pts[i-1][0] + (pts[i][0] - pts[i-1][0]) * t, 1), round(pts[i-1][1] + (pts[i][1] - pts[i-1][1]) * t, 1)]
    return list(pts[-1])

def make_route(start, end, via=None):
    waypoints = [start] + (via or []) + [end]
    full = [list(waypoints[0])]
    for i in range(len(waypoints) - 1):
        seg = astar(waypoints[i], waypoints[i + 1])
        full.extend(seg[1:])
    phases = [point_at_fraction(full, (k + 1) / 5.0) for k in range(5)]
    return {
        'start': full[0],
        'phases': phases,
        'path': [list(p) for p in full[::6]],
        'end': full[-1],
        'length': round(sum(math_hypot(full[i][0]-full[i-1][0], full[i][1]-full[i-1][1]) for i in range(1, len(full))), 1),
    }

routes = [
    make_route((142.5, -202.5), (-295.0, -520.0), via=[(-45.0, -355.0)]),  # Rue des Granges -> Place de la Révolution
    make_route((-38.0, -168.0), (-262.0, -378.0), via=[(-57.5, -187.5), (-160.0, -285.0)]), # Grande Rue
    make_route((-435.0, -492.0), (-455.0, -330.0), via=[(-435.0, -442.5)]), # Pont Battant -> La Boucle
    make_route((-268.0, -495.0), (-295.0, -520.0), via=[(-300.0, -512.0)]), # Place de la Révolution (tenue sur place : petit périmètre)
    make_route((-407.5, 158.0), (-407.5, 244.0), via=[(-407.5, 210.0)]),   # Préfecture -> grille (-407.5, 258)
]

# Pour N4 (tenir la place), 5 positions d'appui autour de la place
n4pts = [[-275.0, -505.0], [-312.0, -500.0], [-310.0, -540.0], [-276.0, -538.0], [-295.0, -520.0]]
for i, p in enumerate(n4pts):
    w = findwalk(*p)
    routes[3]['phases'][i] = [round(x0 + w[1]*cell, 1), round(z0 + w[0]*cell, 1)]
routes[3]['start'] = routes[3]['phases'][0]

for r in routes:
    # Valide chaque point de phase sur la grille
    for p in r['phases']:
        ok = walk(*to_rc(p[0], p[1]))
        assert ok, f"Phase non marchable {p}"

json.dump(routes, open(ROOT + '/public/data/routes.json', 'w'), ensure_ascii=False, indent=1)
for i, r in enumerate(routes, 1):
    print(f"N{i} start={r['start']} phases={r['phases']} len={r['length']}m_u")
