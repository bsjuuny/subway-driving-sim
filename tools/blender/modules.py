# Periodic tunnel / station modules with baked lighting (lightmaps).
# Module frame: x = lateral (left +), y = height above rail top, z = 0..L along the line.
# The game bends each module along the track, so neighbours line up seamlessly.
import sys, math, os
import os as _os
HERE = _os.path.dirname(_os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector
from kit import *

OUT = _os.path.join(HERE, '..', '..', 'assets')
os.makedirs(OUT, exist_ok=True)
WHICH = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'tunnel'
RES = int(sys.argv[sys.argv.index('--') + 2]) if '--' in sys.argv and len(sys.argv) > sys.argv.index('--') + 2 else 1024
SAMPLES = 160
reset()

def quad_grid(bm, p0, p1, p2, nu, nv):
    """Grid patch from corner p0 along p1-p0 (nu cells) and p2-p0 (nv cells)."""
    du, dv = (p1 - p0) / nu, (p2 - p0) / nv
    vs = [[bm.verts.new(p0 + du * i + dv * j) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))

def panel(name, a, b, L, material, seg_z=6, seg_ab=None, flip=False):
    """Surface swept along z from 2D point a to b (game x, y). Normal = left of a->b when flip=False."""
    bm = bmesh.new()
    A, B = Vector(a), Vector(b)
    n_ab = seg_ab or max(1, int((B - A).length / 1.0))
    p0 = g2b(A.x, A.y, 0); p1 = g2b(A.x, A.y, L); p2 = g2b(B.x, B.y, 0)
    if flip:
        quad_grid(bm, p0, p2, p1, n_ab, seg_z)
    else:
        quad_grid(bm, p0, p1, p2, seg_z, n_ab)
    return mesh_from_bm(name, bm, material)

def strip_box(name, x0, x1, y0, y1, z0, z1, material, bevel=0.0):
    return box(name, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), material, bevel=bevel)

def add_area(pos, size, normal_game, energy, color=(1, 0.95, 0.85)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'; l.size = size[0]; l.size_y = size[1]
    l.energy = energy; l.color = color
    ob = bpy.data.objects.new('a', l); link(ob)
    ob.location = g2b(*pos)
    n = g2b(*normal_game).normalized()
    ob.rotation_euler = n.to_track_quat('-Z', 'Y').to_euler()
    return ob

# ------------------------------------------------------------------ materials
Mt = dict(
    concrete=mat('t_concrete', (0.55, 0.54, 0.51), 0, 0.92),
    floor=mat('t_floor', (0.36, 0.35, 0.33), 0, 0.95),
    slab=mat('t_slab', (0.46, 0.45, 0.42), 0, 0.9),
    sleeper=mat('t_sleeper', (0.5, 0.49, 0.46), 0, 0.9),
    rail=mat('t_rail', (0.45, 0.43, 0.41), 0.9, 0.35),
    tray=mat('t_tray', (0.32, 0.33, 0.34), 0.6, 0.5),
    cable=mat('t_cable', (0.05, 0.05, 0.05), 0, 0.7),
    fixture=mat('t_fixture', (0.75, 0.75, 0.72), 0.2, 0.4),
    lamp=mat('t_lamp', (1, 1, 1), 0, 0.5, emit=(1.0, 0.92, 0.78), emit_strength=8),
    pipe=mat('t_pipe', (0.55, 0.12, 0.08), 0.3, 0.5),
    sign=mat('t_sign', (0.9, 0.9, 0.9), 0, 0.5),
)
Ms = dict(
    wall=mat('s_wall', (0.86, 0.85, 0.82), 0, 0.35),
    wallseam=mat('s_seam', (0.25, 0.25, 0.26), 0, 0.5),
    platform=mat('s_platform', (0.55, 0.55, 0.57), 0, 0.22),
    edge=mat('s_edge', (0.62, 0.6, 0.56), 0, 0.7),
    yellow=mat('s_yellow', (0.85, 0.62, 0.05), 0, 0.6),
    trackway=mat('s_trackway', (0.33, 0.32, 0.3), 0, 0.95),
    ceiling=mat('s_ceiling', (0.78, 0.79, 0.8), 0.2, 0.5),
    trough=mat('s_trough', (0.2, 0.21, 0.23), 0.4, 0.5),
    light=mat('s_light', (1, 1, 1), 0, 0.5, emit=(1.0, 0.98, 0.94), emit_strength=10),
    steel=mat('s_steel', (0.7, 0.71, 0.72), 0.85, 0.28),
    column=mat('s_column', (0.88, 0.86, 0.8), 0, 0.3),
    door=mat('s_doorframe', (0.62, 0.64, 0.66), 0.8, 0.3),
    header=mat('s_header', (0.12, 0.13, 0.15), 0.3, 0.4),
    line=mat('s_line4', (0.0, 0.42, 0.72), 0.1, 0.4),
    ad=mat('s_ad', (0.95, 0.95, 0.95), 0, 0.3, emit=(1, 0.97, 0.92), emit_strength=3),
    bench=mat('s_bench', (0.55, 0.38, 0.22), 0, 0.5),
    win=mat('s_window', (0.02, 0.03, 0.04), 0.0, 0.05),
    roof=mat('s_roof', (0.32, 0.33, 0.35), 0.5, 0.5),
)

TRACK = 2.1; GAUGE = 0.7175

def track_parts(L, mats, sleeper_dz=0.6):
    parts = []
    for c in (-TRACK, TRACK):
        parts.append(strip_box('bed', c - 1.45, c + 1.45, -0.46, -0.3, 0, L, mats['slab']))
        n = int(round(L / sleeper_dz))
        for i in range(n):
            z = (i + 0.5) * L / n
            parts.append(strip_box('slp', c - 1.25, c + 1.25, -0.3, -0.17, z - 0.12, z + 0.12, mats['sleeper']))
        for s in (-1, 1):
            x = c + s * GAUGE
            parts.append(strip_box('rh', x - 0.036, x + 0.036, -0.05, 0.0, 0, L, mats['rail']))
            parts.append(strip_box('rw', x - 0.009, x + 0.009, -0.15, -0.05, 0, L, mats['rail']))
            parts.append(strip_box('rf', x - 0.07, x + 0.07, -0.17, -0.15, 0, L, mats['rail']))
    return parts

# ------------------------------------------------------------------ tunnel
def tunnel(L=12.0):
    p = []
    W, H, F = 5.4, 5.6, -0.75
    ch = 0.5  # haunch
    prof = [(W, F), (W, H - ch), (W - ch, H), (-W + ch, H), (-W, H - ch), (-W, F)]
    # walls/ceiling facing inward: profile is walked so that inward is on the left
    for i in range(len(prof) - 1):
        a, b = prof[i], prof[i + 1]
        p.append(panel('tw', a, b, L, Mt['concrete'], seg_z=12, seg_ab=max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8))))
    p.append(panel('tf', (-W, F), (W, F), L, Mt['floor'], seg_z=12, seg_ab=12))
    # centre columns between the tracks
    for z in (2.0, 6.0, 10.0):
        p.append(strip_box('col', -0.2, 0.2, F, H, z - 0.35, z + 0.35, Mt['concrete'], bevel=0.03))
    # drainage and walkways
    for s in (-1, 1):
        p.append(strip_box('walk', s * 4.0 if s > 0 else -W, W if s > 0 else -4.0, F, -0.1, 0, L, Mt['slab']))
        x = s * (W - 0.12)
        p.append(strip_box('tray', min(x, x - s * 0.35), max(x, x - s * 0.35), 2.2, 2.26, 0, L, Mt['tray']))
        p.append(strip_box('tray2', min(x, x - s * 0.3), max(x, x - s * 0.3), 1.4, 1.45, 0, L, Mt['tray']))
        for k in range(4):
            yy = 2.3 + k * 0.05
            p.append(strip_box('cab', min(x, x - s * 0.06 * (k + 1)), max(x, x - s * 0.06 * (k + 1)) - 0.0, yy, yy + 0.035, 0, L, Mt['cable']))
        p.append(strip_box('pipe', min(x, x - s * 0.14), max(x, x - s * 0.14), 4.4, 4.54, 0, L, Mt['pipe']))
        # lamp fixtures, staggered left/right
        zl = 6.0 if s > 0 else 0.0
        for zz in ([zl] if zl > 0 else [0.0, L]):
            z0, z1 = max(0, zz - 0.65), min(L, zz + 0.65)
            p.append(strip_box('fix', min(x, x - s * 0.16), max(x, x - s * 0.16), 3.0, 3.2, z0, z1, Mt['fixture']))
            p.append(strip_box('lamp', min(x - s * 0.16, x - s * 0.17), max(x - s * 0.16, x - s * 0.17), 3.04, 3.16, z0 + 0.05, z1 - 0.05, Mt['lamp']))
    # distance marker sign every module
    p.append(strip_box('km', W - 0.03, W - 0.01, 1.7, 2.0, 3.0, 3.4, Mt['sign']))
    p += track_parts(L, Mt)
    # contact wire hangers
    for c in (-TRACK, TRACK):
        p.append(strip_box('cw', c - 0.008, c + 0.008, 5.1, 5.13, 0, L, Mt['cable']))
        p.append(strip_box('cwh', c - 0.03, c + 0.03, 5.13, H, 5.9, 6.1, Mt['tray']))
    return p

def tunnel_lights(L, dz):
    lights = []
    for s in (-1, 1):
        x = s * (W_T - 0.18)
        for zz in ([6.0] if s > 0 else [0.0, L]):
            lights.append(add_area((x, 3.1, zz + dz), (1.2, 0.1), (-s, -0.3, 0), 55))
    return lights
W_T = 5.4

# ------------------------------------------------------------------ underground station bay (Ichon)
PH, EDGE, WALL, CEIL = 1.12, 3.66, 10.3, 6.3

def station(L=6.5, elevated=False):
    p = []
    # trackway floor and platform slabs
    p.append(panel('tw', (-EDGE, -0.75), (EDGE, -0.75), L, Ms['trackway'], seg_z=6, seg_ab=8))
    for s in (-1, 1):
        a, b = (s * WALL, PH), (s * EDGE, PH)
        p.append(panel('pf', a, b, L, Ms['platform'], seg_z=6, seg_ab=8, flip=(s > 0)))
        p.append(panel('pe', (s * EDGE, PH), (s * EDGE, -0.75), L, Ms['edge'], seg_z=6, seg_ab=2, flip=(s > 0)))
        p.append(strip_box('yel', min(s * (EDGE + 0.32), s * (EDGE + 0.62)), max(s * (EDGE + 0.32), s * (EDGE + 0.62)), PH, PH + 0.006, 0, L, Ms['yellow']))
        # walls with enamel panels
        if elevated and s > 0:
            # river-side wall with a window band (the opening lets dusk light in)
            p.append(panel('wall', (s * WALL, 2.2), (s * WALL, PH), L, Ms['wall'], seg_z=6, seg_ab=2, flip=True))
            p.append(panel('wall', (s * WALL, CEIL), (s * WALL, 4.5), L, Ms['wall'], seg_z=6, seg_ab=2, flip=True))
            for zz in (0.0, L / 2, L):
                z0, z1 = max(0, zz - 0.08), min(L, zz + 0.08)
                p.append(strip_box('mull', WALL - 0.1, WALL + 0.05, 2.2, 4.5, z0, z1, Ms['steel']))
            p.append(strip_box('sillw', WALL - 0.25, WALL + 0.05, 2.15, 2.22, 0, L, Ms['steel']))
        else:
            p.append(panel('wall', (s * WALL, CEIL), (s * WALL, PH), L, Ms['wall'], seg_z=6, seg_ab=5, flip=(s > 0)))
        for zz in (0.0, L / 2):
            p.append(strip_box('seam', min(s * WALL, s * (WALL - 0.01)), max(s * WALL, s * (WALL - 0.01)), PH, CEIL, zz - 0.01, zz + 0.01, Ms['wallseam']))
        p.append(strip_box('band', min(s * WALL, s * (WALL - 0.012)), max(s * WALL, s * (WALL - 0.012)), 3.9, 4.05, 0, L, Ms['line']))
        # advert light box on the wall, one per bay
        if not (elevated and s > 0): p.append(strip_box('ad', min(s * (WALL - 0.08), s * (WALL - 0.02)), max(s * (WALL - 0.08), s * (WALL - 0.02)), 2.0, 3.4, 1.2, 3.6, Ms['ad']))
        # screen doors: posts, header with LED band
        for zz in (0.0, L / 3, 2 * L / 3):
            p.append(strip_box('post', min(s * (EDGE + 0.06), s * (EDGE + 0.18)), max(s * (EDGE + 0.06), s * (EDGE + 0.18)), PH, PH + 2.25, zz - 0.05, zz + 0.05, Ms['door']))
        p.append(strip_box('hdr', min(s * (EDGE + 0.04), s * (EDGE + 0.42)), max(s * (EDGE + 0.04), s * (EDGE + 0.42)), PH + 2.25, PH + 2.85, 0, L, Ms['header']))
        p.append(strip_box('hled', min(s * (EDGE + 0.03), s * (EDGE + 0.035)), max(s * (EDGE + 0.03), s * (EDGE + 0.035)), PH + 2.3, PH + 2.38, 0, L, Ms['line']))
        p.append(strip_box('sill', min(s * (EDGE + 0.04), s * (EDGE + 0.3)), max(s * (EDGE + 0.04), s * (EDGE + 0.3)), PH, PH + 0.06, 0, L, Ms['door']))
        # bench
        p.append(strip_box('bench', min(s * 8.6, s * 9.1), max(s * 8.6, s * 9.1), PH + 0.42, PH + 0.48, 4.2, 5.8, Ms['bench'], bevel=0.02))
        p.append(strip_box('bleg', min(s * 8.7, s * 9.0), max(s * 8.7, s * 9.0), PH, PH + 0.42, 4.4, 4.5, Ms['steel']))
        p.append(strip_box('bleg', min(s * 8.7, s * 9.0), max(s * 8.7, s * 9.0), PH, PH + 0.42, 5.5, 5.6, Ms['steel']))
        # ceiling light troughs
        for xc in (6.0, 8.6):
            x0, x1 = s * (xc - 0.3), s * (xc + 0.3)
            p.append(strip_box('trough', min(x0, x1), max(x0, x1), CEIL - 0.15, CEIL, 0, L, Ms['trough']))
            x0, x1 = s * (xc - 0.16), s * (xc + 0.16)
            p.append(strip_box('lt', min(x0, x1), max(x0, x1), CEIL - 0.16, CEIL - 0.15, 0.1, L - 0.1, Ms['light']))
    p.append(panel('ceil', (-WALL, CEIL), (WALL, CEIL), L, Ms['ceiling'], seg_z=6, seg_ab=16, flip=True))
    # over-track light line and centre columns
    p.append(strip_box('ctr', -0.25, 0.25, CEIL - 0.12, CEIL, 0, L, Ms['trough']))
    p.append(cyl('col', (0, (CEIL - 0.75) / 2, L / 2), 0.36, CEIL + 0.75, 'y', Ms['column'], 24))
    p += track_parts(L, dict(slab=Mt['slab'], sleeper=Mt['sleeper'], rail=Mt['rail']), sleeper_dz=0.65)
    for c in (-TRACK, TRACK):
        p.append(strip_box('cw', c - 0.008, c + 0.008, 5.1, 5.13, 0, L, Mt['cable']))
    return p

def station_lights(L, dz):
    out = []
    for s in (-1, 1):
        for xc in (6.0, 8.6):
            out.append(add_area((s * xc, CEIL - 0.17, L / 2 + dz), (0.3, L - 0.2), (0, -1, 0), 260, (1.0, 0.97, 0.92)))
    return out

# ------------------------------------------------------------------ build + bake
def build(kind):
    if kind == 'tunnel':
        L = 12.0
        parts = tunnel(L)
        lightfn = tunnel_lights
    else:
        L = 6.5
        parts = station(L, elevated=(kind == 'dongjak'))
        lightfn = station_lights
    ob = join(kind, parts)
    return ob, L, lightfn

ob, L, lightfn = build(WHICH)
# neighbours for light transport (copies at -2L..+2L), not baked
neigh = []
for k in (-2, -1, 1, 2):
    c = ob.copy(); c.data = ob.data; link(c); c.location = g2b(0, 0, k * L); neigh.append(c)
for k in (-2, -1, 0, 1, 2):
    lightfn(L, k * L)

# lightmap UVs
me = ob.data
lm = me.uv_layers.new(name='lm')
me.uv_layers.active = lm
bpy.context.view_layer.objects.active = ob
for o in bpy.context.view_layer.objects: o.select_set(False)
ob.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, area_weight=0.0, scale_to_bounds=True)
bpy.ops.object.mode_set(mode='OBJECT')
# texture UVs (planar, metres) as first map for detail textures
uv0 = me.uv_layers[0]
for poly in me.polygons:
    n = poly.normal
    for li in poly.loop_indices:
        co = me.vertices[me.loops[li].vertex_index].co   # blender coords: x, y=-z_game, z=y_game
        gx, gy, gz = co.x, co.z, -co.y
        if abs(n.z) > 0.7:      # horizontal surface
            uv0.data[li].uv = (gx / 2.0, gz / 2.0)
        elif abs(n.x) > 0.7:    # wall facing sideways
            uv0.data[li].uv = (gz / 2.0, gy / 2.0)
        else:
            uv0.data[li].uv = (gx / 2.0, gy / 2.0)

img = bpy.data.images.new('lm_' + WHICH, RES, RES, alpha=False, float_buffer=True)
for m in me.materials:
    nt = m.node_tree
    n = nt.nodes.new('ShaderNodeTexImage'); n.image = img
    uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'lm'
    nt.links.new(uvn.outputs[0], n.inputs[0])
    nt.nodes.active = n
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
bgn = sc.world.node_tree.nodes['Background']
if WHICH == 'dongjak':
    bgn.inputs[0].default_value = (0.62, 0.48, 0.45, 1); bgn.inputs[1].default_value = 1.6
    for o in bpy.data.objects:
        if o.type == 'LIGHT': o.data.energy *= 0.55
else:
    bgn.inputs[1].default_value = 0.0
sc.render.bake.margin = 6
sc.render.bake.use_selected_to_active = False
for o in bpy.context.view_layer.objects: o.select_set(False)
ob.select_set(True); bpy.context.view_layer.objects.active = ob
SKIP = os.path.exists(f'{OUT}/lm_{WHICH}.png') and '--rebake' not in sys.argv
import time; t = time.time()
if not SKIP: bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, uv_layer='lm')
print('baked in', round(time.time() - t, 1), 's')

# encode: gamma 2.2 of E / Emax into PNG, store Emax in the file name sidecar
import numpy as np
px = np.array(img.pixels[:], dtype=np.float32).reshape(RES, RES, 4)[:, :, :3]
emax = float(np.percentile(px, 99.7)) or 1.0
enc = np.clip(px / emax, 0, 1) ** (1 / 2.2)
out = np.ones((RES, RES, 4), dtype=np.float32); out[:, :, :3] = enc
png = bpy.data.images.new('lm_png', RES, RES, alpha=False)
png.pixels[:] = out.ravel()
png.filepath_raw = f'{OUT}/lm_{WHICH}.png'; png.file_format = 'PNG'
if not SKIP: png.save()
if not SKIP: open(f'{OUT}/lm_{WHICH}.json', 'w').write('{"emax": %f, "length": %f}' % (emax, L))
print('emax', emax)

# export module (without neighbours / lights); remove the image nodes so the glb stays small
for m in me.materials:
    for n in list(m.node_tree.nodes):
        if n.type in ('TEX_IMAGE', 'UVMAP'):
            m.node_tree.nodes.remove(n)
for c in neigh:
    bpy.data.objects.remove(c, do_unlink=True)
export(f'{OUT}/mod_{WHICH}.glb', [ob], colors=False)
print('tris', sum(len(p.vertices) - 2 for p in me.polygons), 'glb', os.path.getsize(f'{OUT}/mod_{WHICH}.glb'))
