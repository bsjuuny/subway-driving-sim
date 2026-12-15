"""Turn the Overpass export into game data: route centreline, terrain, ground
texture, buildings, roads, bridges, water and trees. Coordinates: metres,
x = east, z = south (north = -z), origin near the middle of Dongjak Bridge."""
import os
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon, MultiPolygon, box, Point
from shapely.ops import linemerge, polygonize, unary_union

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets')
d = json.load(open(SRC))
E = d['elements']
LAT0, LON0 = 37.5100, 126.9818
R = 6371008.8
KX = R * math.cos(math.radians(LAT0)) * math.pi / 180
KZ = R * math.pi / 180
def xz(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)
BB = (37.488, 126.952, 37.537, 127.010)
X0, Z1 = xz(BB[0], BB[1])   # south-west: x min, z max
X1, Z0 = xz(BB[2], BB[3])   # north-east: x max, z min
print('bbox m', round(X0), round(X1), round(Z0), round(Z1))

ways = {e['id']: e for e in E if e['type'] == 'way'}
def geom(e):
    return [xz(p['lat'], p['lon']) for p in e['geometry']]

# ------------------------------------------------------------------ route
A_IDS = [640794436, 1014279317, 1014279319, 640794437, 1014279315, 640794370]
B_IDS = [178441449, 1014279318, 1014279320, 65370644, 1014279316, 640794365]   # S->N ways listed N->S
def chain(ids, reverse_each):
    pts = []
    for i in ids:
        g = geom(ways[i])
        if reverse_each:
            g = g[::-1]
        if pts and math.dist(pts[-1], g[0]) < 0.5:
            g = g[1:]
        pts += g
    return pts
A = chain(A_IDS, False)
B = chain(B_IDS, True)
def resample(pts, step=1.0):
    ls = LineString(pts)
    n = int(ls.length // step)
    return np.array([ls.interpolate(i * step).coords[0] for i in range(n + 1)]), ls.length
Ar, la = resample(A); Br, lb = resample(B)
tree = cKDTree(Br)
_, idx = tree.query(Ar)
C = (Ar + Br[idx]) / 2
# smooth the centreline
k = 25
Cs = np.copy(C)
for j in range(2):
    Cs[:, j] = ndimage.uniform_filter1d(C[:, j], size=k, mode='nearest')
Cr, lc = resample(Cs.tolist())
print('centreline length', round(lc), 'track sep median', round(float(np.median(np.linalg.norm(Ar - Br[idx], axis=1))), 2))
cl = LineString(Cr.tolist())
def u_of(lat, lon):
    return cl.project(Point(xz(lat, lon)))
def u_of_way_start(i, end=False):
    g = ways[i]['geometry'][-1 if end else 0]
    return u_of(g['lat'], g['lon'])

st = {}
for e in E:
    t = e.get('tags', {})
    if e['type'] == 'node' and t.get('railway') == 'station' and t.get('operator') == '서울교통공사':
        st[t.get('name')] = (e['lat'], e['lon'])
u_ic = u_of(*st['이촌']); u_dj = u_of(*st['동작'])
u_portal = u_of_way_start(640794436, end=True)
u_b0 = u_of_way_start(1014279319)
u_b1 = u_of_way_start(640794437, end=True)
u_hill = u_of_way_start(640794370)
print('raw keys ichon', round(u_ic), 'portal', round(u_portal), 'bridge', round(u_b0), round(u_b1), 'dongjak', round(u_dj), 'hill', round(u_hill))
# crop: start 260 m before Ichon centre, end 170 m inside the hill tunnel
u_start = max(0.0, u_ic - 270)
u_end = min(lc, u_hill + 170)
def rel(u):
    return u - u_start
keys = dict(
    ichon=[rel(u_ic) - 105, rel(u_ic) + 105], ichonStop=rel(u_ic) + 101,
    portal=rel(u_portal), bridge0=rel(u_b0), bridge1=rel(u_b1),
    dongjak=[rel(u_dj) - 105, rel(u_dj) + 105], dongjakStop=rel(u_dj) + 101,
    hillPortal=rel(u_hill), end=rel(u_end), tunnel0=rel(u_ic) - 105 - 60,
)
# elevation of the rail top (m above normal river level)
def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
def rail_y(u):
    k = keys
    if u <= k['ichon'][1] + 15: return -8.0
    if u <= k['portal']: return -8.0 + 13.5 * smooth(k['ichon'][1] + 15, k['portal'] + 40, u)
    if u <= k['bridge0']:
        y_portal = -8.0 + 13.5 * smooth(k['ichon'][1] + 15, k['portal'] + 40, k['portal'])
        return y_portal + (12.0 - y_portal) * smooth(k['portal'], k['bridge0'], u)
    if u <= k['bridge1']:
        t = (u - k['bridge0']) / (k['bridge1'] - k['bridge0'])
        return 12.0 + 1.2 * math.sin(math.pi * t)
    return 12.0
path = []
us = np.arange(u_start, u_end, 2.0)
for u in us:
    x, z = cl.interpolate(u).coords[0]
    path.append([round(x, 2), round(rail_y(rel(u)), 3), round(z, 2)])
# cut end: rails reach ~1 m below land level
keys['cutEnd'] = next(rel(u) for u in us if rel(u) > keys['portal'] and rail_y(rel(u)) > 9.0)
print('keys', {k: (round(v) if not isinstance(v, list) else [round(x) for x in v]) for k, v in keys.items()})
print('portal->bridge', round(keys['bridge0'] - keys['portal']), 'ichon->portal', round(keys['portal'] - keys['ichon'][1]))

# ------------------------------------------------------------------ water
han = [e for e in E if e['type'] == 'relation' and e.get('tags', {}).get('name') == '한강']
lines = []
for r in han:
    for m in r['members']:
        if m.get('geometry') and m.get('role') in ('outer', ''):
            lines.append(LineString([xz(p['lat'], p['lon']) for p in m['geometry']]))
water_polys = list(polygonize(unary_union(lines)))
# keep only the river faces (contain a known water point: middle of the bridge)
mid = Point(cl.interpolate((u_b0 + u_b1) / 2).coords[0])
inner = []
for r in han:
    for m in r['members']:
        if m.get('geometry') and m.get('role') == 'inner':
            g = [xz(p['lat'], p['lon']) for p in m['geometry']]
            if len(g) > 3: inner.append(Polygon(g).buffer(0))
river = None
for p in water_polys:
    if p.buffer(0).contains(mid):
        river = p.buffer(0)
if river is None:
    river = unary_union(water_polys).buffer(0)
for ip in inner:
    river = river.difference(ip)
others = []
for e in E:
    t = e.get('tags', {})
    if e['type'] == 'way' and (t.get('natural') == 'water' or t.get('waterway') == 'riverbank'):
        g = geom(e)
        if len(g) > 3 and math.dist(g[0], g[-1]) < 1:
            others.append(Polygon(g).buffer(0))
for e in E:
    if e['type'] == 'relation' and e.get('tags', {}).get('natural') == 'water' and e['tags'].get('name') != '한강':
        for m in e['members']:
            if m.get('geometry') and m.get('role') == 'outer':
                g = [xz(p['lat'], p['lon']) for p in m['geometry']]
                if len(g) > 3 and math.dist(g[0], g[-1]) < 1: others.append(Polygon(g).buffer(0))
water = unary_union([river] + others)
clipbox = box(X0, Z0, X1, Z1)
water = water.intersection(clipbox)
print('river area km2', round(river.area / 1e6, 3), 'water area km2', round(water.area / 1e6, 3))

# ------------------------------------------------------------------ raster masks
CELL = 4.0
NX = int((X1 - X0) / CELL) + 1; NZ = int((Z1 - Z0) / CELL) + 1
def to_px(x, z):
    return ((x - X0) / CELL, (z - Z0) / CELL)
def raster(polys):
    im = Image.new('L', (NX, NZ), 0); dr = ImageDraw.Draw(im)
    for p in polys:
        geoms = p.geoms if hasattr(p, 'geoms') else [p]
        for g in geoms:
            if g.is_empty or g.geom_type != 'Polygon': continue
            dr.polygon([to_px(x, z) for x, z in g.exterior.coords], fill=255)
            for h in g.interiors:
                dr.polygon([to_px(x, z) for x, z in h.coords], fill=0)
    return np.array(im) > 127
def polys_of(pred):
    out = []
    for e in E:
        if e['type'] != 'way': continue
        t = e.get('tags', {})
        if pred(t):
            g = geom(e)
            if len(g) > 3 and math.dist(g[0], g[-1]) < 1:
                out.append(Polygon(g).buffer(0))
    return out
wood = polys_of(lambda t: t.get('natural') == 'wood' or t.get('landuse') in ('forest', 'cemetery'))
park = polys_of(lambda t: t.get('leisure') == 'park')
grass = polys_of(lambda t: t.get('landuse') == 'grass')
Mw = raster([water]); Mwood = raster(wood); Mpark = raster(park); Mgrass = raster(grass)

# ------------------------------------------------------------------ heights
dist_w = ndimage.distance_transform_edt(~Mw) * CELL          # distance to water outside
H = np.full((NZ, NX), 10.0, dtype=np.float32)
park_w = 60.0
H = np.where(dist_w < park_w, 3.0, H)
ramp = np.clip((dist_w - park_w) / 45.0, 0, 1)
ramp = ramp * ramp * (3 - 2 * ramp)
H = np.where((dist_w >= park_w), 3.0 + (10.0 - 3.0) * ramp, H)
H = np.where(Mw, -3.0, H)
# hills inside woods / cemetery
din = ndimage.distance_transform_edt(Mwood) * CELL
hill = np.minimum(75.0, din * 0.32)
hill = ndimage.gaussian_filter(hill, 6)
H = H + hill * (~Mw)
H = ndimage.gaussian_filter(H, 1.2)
H = np.where(Mw, -3.0, H)
# rail corridor: earth above tunnels, clearance under viaducts and the bridge
zz, xx = np.mgrid[0:NZ, 0:NX]
wx = X0 + xx * CELL; wz = Z0 + zz * CELL
P = np.array([[p[0], p[2]] for p in path]); Y = np.array([p[1] for p in path]); U = us - u_start
tr = cKDTree(P)
dd, ii = tr.query(np.stack([wx.ravel(), wz.ravel()], 1))
dd = dd.reshape(NZ, NX); ii = ii.reshape(NZ, NX)
ry = Y[ii]; ru = U[ii]
under_tunnel = ((ru < keys['portal']) | (ru > keys['hillPortal'])) & (dd < 18)
w_t = np.clip(1 - (dd - 8) / 10, 0, 1)
H = np.where(under_tunnel, np.maximum(H, (ry + 7.0) * w_t + H * (1 - w_t)), H)
elevated = (ru > keys['cutEnd'] - 5) & (ru < keys['hillPortal']) & (dd < 26)
H = np.where(elevated & ~Mw, np.minimum(H, ry - 4.5), H)
H = ndimage.gaussian_filter(H, 0.8)
H = np.where(Mw, -3.0, H)
print('height range', float(H.min()), float(H.max()))
enc = np.clip((H + 20.0) * 100.0, 0, 65535).astype(np.uint16)
rgb = np.zeros((NZ, NX, 3), dtype=np.uint8)
rgb[:, :, 0] = enc >> 8; rgb[:, :, 1] = enc & 255
Image.fromarray(rgb).save(f'{OUT}/terrain.png')

# ------------------------------------------------------------------ ground colour texture
TS = 2048
sx = TS / (X1 - X0); sz = TS / (Z1 - Z0)
def tp(x, z): return ((x - X0) * sx, (z - Z0) * sz)
rng = np.random.default_rng(3)
base = np.zeros((TS, TS, 3), dtype=np.float32) + np.array([118, 114, 106])
img = Image.fromarray(base.astype(np.uint8)); dr = ImageDraw.Draw(img)
def fillp(polys, col):
    for p in polys:
        for g in (p.geoms if hasattr(p, 'geoms') else [p]):
            if g.is_empty or g.geom_type != 'Polygon': continue
            dr.polygon([tp(x, z) for x, z in g.exterior.coords], fill=col)
# riverside parks: green band near the water
band = Image.fromarray(((dist_w < park_w + 15) & ~Mw).astype(np.uint8) * 255).resize((TS, TS))
img.paste((88, 108, 62), mask=band)
fillp(grass, (92, 114, 64)); fillp(park, (84, 104, 60)); fillp(wood, (46, 66, 38))
fillp([water], (34, 44, 46))
road_w = {'motorway': 22, 'trunk': 20, 'trunk_link': 8, 'motorway_link': 8, 'primary': 15, 'secondary': 10}
roads_out = []
for e in E:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('highway') in road_w:
        g = geom(e)
        w = road_w[t['highway']]
        if t.get('lanes'):
            try: w = max(w * 0.6, float(t['lanes'].split(';')[0]) * 3.3)
            except ValueError: pass
        if not t.get('bridge'):
            dr.line([tp(x, z) for x, z in g], fill=(58, 58, 60), width=max(2, int(w * sx)))
        roads_out.append(dict(t=t['highway'], n=t.get('name', ''), w=round(w, 1), b=1 if t.get('bridge') else 0, l=int(t.get('layer', '0') or 0) if (t.get('layer', '0') or '0').lstrip('-').isdigit() else 0,
                              p=[round(v, 1) for xy in g for v in xy]))
for e in E:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('railway') == 'rail' and not t.get('tunnel'):
        dr.line([tp(x, z) for x, z in geom(e)], fill=(92, 84, 74), width=max(2, int(9 * sx)))
arr = np.array(img).astype(np.float32)
noise = rng.normal(0, 7, (TS, TS, 1)).astype(np.float32)
noise = ndimage.gaussian_filter(noise, (1.2, 1.2, 0))
arr = np.clip(arr + noise * 1.6, 0, 255).astype(np.uint8)
Image.fromarray(arr).save(f'{OUT}/ground.jpg', quality=88)

# ------------------------------------------------------------------ buildings
def hgt(t):
    for k in ('height', 'building:height'):
        if k in t:
            try: return float(t[k].replace('m', '').split(';')[0])
            except ValueError: pass
    if 'building:levels' in t:
        try: return float(t['building:levels'].split(';')[0]) * 3.0 + 1.5
        except ValueError: pass
    b = t.get('building')
    r = rng.random()
    if b == 'apartments': return 38 + r * 30
    if b in ('house', 'detached', 'residential'): return 6 + r * 6
    if b in ('commercial', 'office', 'retail'): return 14 + r * 30
    if b in ('school', 'university', 'public', 'hospital'): return 12 + r * 12
    if b in ('roof', 'garage', 'shed', 'hut', 'kiosk'): return 3.5
    return 8 + r * 12
corridor = LineString([(p[0], p[2]) for p, u in zip(path, U) if keys['cutEnd'] - 30 < u < keys['hillPortal'] + 20]).buffer(30)
buildings = []
skipped = 0
for e in E:
    t = e.get('tags', {})
    if e['type'] != 'way' or 'building' not in t: continue
    g = geom(e)
    if len(g) < 4 or math.dist(g[0], g[-1]) > 1: continue
    poly = Polygon(g)
    if not poly.is_valid or poly.area < 12: continue
    if poly.intersects(corridor) or poly.intersects(water.buffer(-5)):
        skipped += 1; continue
    ring = list(poly.exterior.coords)[:-1]
    if poly.exterior.is_ccw: ring = ring[::-1]
    # base: lowest terrain under the footprint
    hs = []
    for x, z in ring:
        i = int(round((z - Z0) / CELL)); j = int(round((x - X0) / CELL))
        if 0 <= i < NZ and 0 <= j < NX: hs.append(float(H[i, j]))
    if not hs: continue
    h = hgt(t)
    buildings.append([round(h, 1), round(min(hs), 1)] + [round(v, 1) for xy in ring for v in xy])
print('buildings', len(buildings), 'skipped near line/water', skipped)

# ------------------------------------------------------------------ trees
trees = []
for mask, density, cap in ((Mwood, 1 / 55.0, 9000), (Mpark | Mgrass, 1 / 160.0, 3000)):
    ys, xs = np.nonzero(mask)
    area = len(ys) * CELL * CELL
    n = min(cap, int(area * density))
    if n == 0: continue
    pick = rng.choice(len(ys), n, replace=False)
    for k in pick:
        i, j = ys[k], xs[k]
        x = X0 + (j + rng.random()) * CELL; z = Z0 + (i + rng.random()) * CELL
        if Point(x, z).distance(corridor) < 1 or dd[i, j] < 12: continue
        trees.append([round(x, 1), round(float(H[i, j]), 1), round(z, 1), round(5 + rng.random() * 9, 1)])
rng.shuffle(trees)
print('trees', len(trees))

# ------------------------------------------------------------------ export
def ring_list(p):
    out = []
    for g in (p.geoms if hasattr(p, 'geoms') else [p]):
        if g.is_empty or g.geom_type != 'Polygon': continue
        s = g.simplify(1.5)
        out.append([[round(v, 1) for xy in s.exterior.coords[:-1] for v in xy]] + [[round(v, 1) for xy in h.coords[:-1] for v in xy] for h in s.interiors])
    return out
# where the river leaves the box on the east and west edges (for extending it)
def edge_span(x):
    col = Mw[:, min(NX - 1, max(0, int(round((x - X0) / CELL))))]
    zsel = np.nonzero(col)[0]
    return [round(float(Z0 + zsel.min() * CELL)), round(float(Z0 + zsel.max() * CELL))] if len(zsel) else None
data = dict(
    origin=[LAT0, LON0], bbox=[round(X0, 1), round(Z0, 1), round(X1, 1), round(Z1, 1)], cell=CELL, grid=[NX, NZ],
    path=path, keys={k: (round(v, 1) if not isinstance(v, list) else [round(x, 1) for x in v]) for k, v in keys.items()},
    water=ring_list(water), riverWest=edge_span(X0), riverEast=edge_span(X1 - 1),
    buildings=buildings, roads=roads_out, trees=trees,
    stations={k: [round(v, 1) for v in xz(*st[k])] for k in st},
)
json.dump(data, open(f'{OUT}/city.json', 'w'), separators=(',', ':'), ensure_ascii=False)
import os
print('city.json', os.path.getsize(f'{OUT}/city.json') // 1024, 'KB', 'terrain', NX, NZ, 'river edges', data['riverWest'], data['riverEast'])
