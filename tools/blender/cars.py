# Low-poly road vehicles for instanced traffic. Game frame: x left, y up, z forward.
# Each type exports three meshes: <type>_body (one recolourable material),
# <type>_detail (glass, tyres, trim) and <type>_lights (head and tail lamps).
import sys, math
import os as _os
HERE = _os.path.dirname(_os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector
from kit import *

OUT = _os.path.join(HERE, '..', '..', 'assets')
reset()
M = dict(
    body=mat('carbody', (1, 1, 1), 0.4, 0.35),
    glass=mat('carglass', (0.03, 0.04, 0.05), 0.2, 0.08),
    tyre=mat('cartyre', (0.03, 0.03, 0.03), 0.0, 0.85),
    hub=mat('carhub', (0.55, 0.56, 0.58), 0.8, 0.35),
    trim=mat('cartrim', (0.06, 0.06, 0.065), 0.2, 0.6),
    head=mat('carhead', (1, 1, 1), 0, 0.3, emit=(1, 0.97, 0.9), emit_strength=6),
    tail=mat('cartail', (0.6, 0.02, 0.02), 0, 0.4, emit=(1, 0.04, 0.02), emit_strength=4),
    sign=mat('carsign', (0.95, 0.9, 0.75), 0, 0.4, emit=(1, 0.85, 0.5), emit_strength=2),
)

def side_extrude(name, prof, width, material, bevel=0.05):
    """prof: list of (z, y) side-view points (counter-clockwise), extruded across x."""
    bm = bmesh.new()
    a = [bm.verts.new(g2b(-width / 2, y, z)) for z, y in prof]
    b = [bm.verts.new(g2b(width / 2, y, z)) for z, y in prof]
    n = len(prof)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(a))); bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_from_bm(name, bm, material)
    if bevel:
        m = ob.modifiers.new('bev', 'BEVEL'); m.width = bevel; m.segments = 2; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(30)
    return ob

def wheels(z_axles, track, r, w=0.22):
    out = []
    for z in z_axles:
        for s in (-1, 1):
            out.append(cyl('tyre', (s * track / 2, r, z), r, w, 'x', M['tyre'], 14))
            out.append(cyl('hub', (s * (track / 2 + w / 2 + 0.003), r, z), r * 0.55, 0.01, 'x', M['hub'], 10))
    return out

def lamps(front_z, rear_z, y, half, w=0.32, h=0.12):
    head = [box('hl', (s * half, y, front_z), (w, h, 0.04), M['head']) for s in (-1, 1)]
    tail = [box('tl', (s * half, y + 0.05, rear_z), (w, h, 0.04), M['tail']) for s in (-1, 1)]
    return head + tail

def car(name, L, W, H, belt, hood, trunk, roof_front, roof_rear, ground=0.18, r=0.33, wheelbase=None):
    z0, z1 = -L / 2, L / 2
    wb = wheelbase or L * 0.6
    prof = [(z0 + 0.05, ground + 0.12), (z1 - 0.05, ground + 0.12), (z1, ground + 0.35), (z1 - 0.02, belt - 0.08), (z1 - hood * 0.1, belt),
            (z0 + trunk * 0.1, belt), (z0, belt - 0.1), (z0, ground + 0.3)]
    body = side_extrude(name + '_lower', prof, W, M['body'], 0.06)
    # greenhouse (glass) with a body-coloured roof on top
    cab = [(z1 - hood, belt - 0.01), (z1 - hood - roof_front, H - 0.06), (z0 + trunk + roof_rear, H - 0.06), (z0 + trunk, belt - 0.01)]
    glass = side_extrude(name + '_glass', cab, W - 0.12, M['glass'], 0.04)
    roof = side_extrude(name + '_roof', [(z1 - hood - roof_front - 0.03, H - 0.08), (z1 - hood - roof_front - 0.05, H), (z0 + trunk + roof_rear + 0.05, H), (z0 + trunk + roof_rear + 0.03, H - 0.08)], W - 0.1, M['body'], 0.03)
    # B pillar and sills
    pill = [box('bp', (s * (W / 2 - 0.07), (belt + H) / 2, (z1 - hood - roof_front + z0 + trunk + roof_rear) / 2 + 0.1), (0.06, H - belt, 0.12), M['trim']) for s in (-1, 1)]
    grille = box('gr', (0, ground + 0.42, z1 + 0.005), (W * 0.5, 0.18, 0.02), M['trim'])
    bumpers = [box('bf', (0, ground + 0.2, z1 - 0.02), (W * 0.96, 0.16, 0.08), M['trim'], bevel=0.02), box('br', (0, ground + 0.22, z0 + 0.02), (W * 0.96, 0.16, 0.08), M['trim'], bevel=0.02)]
    wl = wheels([wb / 2, -wb / 2], W - 0.22, r)
    lp = lamps(z1 - 0.01, z0 + 0.01, belt - 0.16, W / 2 - 0.25)
    return [body, roof], [glass, grille] + pill + bumpers + wl, lp

def bus(name, L=11.0, W=2.5, H=3.2):
    z0, z1 = -L / 2, L / 2
    prof = [(z0, 0.35), (z1, 0.35), (z1, H - 0.15), (z1 - 0.15, H), (z0 + 0.1, H), (z0, H - 0.1)]
    body = side_extrude(name + '_lower', prof, W, M['body'], 0.08)
    det = []
    for s in (-1, 1):
        det.append(box('win', (s * (W / 2 + 0.005), 2.15, -0.2), (0.01, 1.05, L - 2.2), M['glass']))
    det.append(box('ws', (0, 1.9, z1 + 0.005), (W - 0.2, 1.7, 0.01), M['glass']))
    det.append(box('rw', (0, 2.35, z0 - 0.005), (W - 0.4, 0.8, 0.01), M['glass']))
    det.append(box('door', (W / 2 + 0.006, 1.55, z1 - 1.3), (0.01, 2.3, 1.1), M['glass']))
    det.append(box('door2', (W / 2 + 0.006, 1.55, -0.6), (0.01, 2.3, 1.1), M['glass']))
    det.append(box('dest', (0, H - 0.35, z1 + 0.012), (1.6, 0.25, 0.01), M['sign']))
    det += [box('bmp', (0, 0.45, z1 + 0.02), (W, 0.25, 0.06), M['trim']), box('bmp2', (0, 0.45, z0 - 0.02), (W, 0.25, 0.06), M['trim'])]
    det += wheels([L / 2 - 2.3, -L / 2 + 2.9], W - 0.3, 0.5, 0.3)
    lp = lamps(z1 + 0.01, z0 - 0.01, 0.75, W / 2 - 0.3, 0.35, 0.18)
    return [body], det, lp

def truck(name, L=7.0, W=2.3):
    cabin = side_extrude(name + '_cab', [(1.6, 0.45), (3.5, 0.45), (3.5, 2.3), (3.25, 2.7), (1.6, 2.7)], W, M['body'], 0.06)
    boxb = box('cargo', (0, 1.85, -1.2), (W + 0.05, 2.6, 4.6), M['hub'], bevel=0.03)
    det = [box('ws', (0, 2.2, 3.43), (W - 0.2, 0.75, 0.02), M['glass'])]
    for s in (-1, 1): det.append(box('sw', (s * (W / 2 + 0.005), 2.15, 2.6), (0.01, 0.65, 1.0), M['glass']))
    det.append(box('chassis', (0, 0.55, -0.2), (W - 0.4, 0.3, 6.8), M['trim']))
    det += wheels([2.6, -1.0, -2.3], W - 0.25, 0.48, 0.3)
    det.append(boxb)
    lp = lamps(3.51, -3.52, 0.8, W / 2 - 0.25)
    return [cabin], det, lp

def taxi(name):
    body, det, lp = car(name, 4.85, 1.85, 1.46, 0.95, 1.05, 0.8, 0.85, 0.55)
    det.append(box('sign', (0, 1.58, 0.0), (0.45, 0.16, 0.22), M['sign'], bevel=0.03))
    return body, det, lp

TYPES = {
    'sedan': lambda n: car(n, 4.85, 1.85, 1.45, 0.95, 1.05, 0.8, 0.85, 0.55),
    'suv': lambda n: car(n, 4.7, 1.9, 1.72, 1.05, 0.95, 0.32, 0.7, 0.22, ground=0.24, r=0.37),
    'hatch': lambda n: car(n, 4.1, 1.78, 1.5, 0.95, 0.9, 0.22, 0.8, 0.28),
    'taxi': taxi,
    'bus': bus,
    'truck': truck,
}
objs = []
for t, fn in TYPES.items():
    body, det, lp = fn(t)
    objs.append(join(t + '_body', body))
    objs.append(join(t + '_detail', det))
    objs.append(join(t + '_lights', lp))
for o in objs:
    shade_smooth(o, 35)
print({o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs})
export(OUT + '/cars.glb', objs, colors=False)
import os
print('glb', os.path.getsize(OUT + '/cars.glb'))
if '--preview' in sys.argv:
    xs = 0
    for t in TYPES:
        for o in objs:
            if o.name.startswith(t + '_'): o.location = g2b(xs, 0, 0)
        xs += 3.2 if t not in ('bus', 'truck') else 4
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); link(sun); sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    for o in objs:
        if o.name.endswith('_body'):
            for m in o.data.materials: m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.55, 0.06, 0.05, 1)
    preview(HERE + '/prev_cars.png', (9, 4.5, 11), (9, 0.8, 0), lens=32)
