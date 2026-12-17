import sys, math
import os as _os
HERE = _os.path.dirname(_os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy, bmesh
from mathutils import Vector
from kit import *

OUT = _os.path.join(HERE, '..', '..', 'assets')
import os; os.makedirs(OUT, exist_ok=True)
reset()

# --- materials (names are read by the game)
M = dict(
    body=mat('body', (0.68, 0.73, 0.73), 0.65, 0.4),
    stripe=mat('stripe', (0.025, 0.19, 0.30), 0.15, 0.48),
    door=mat('door', (0.59, 0.65, 0.66), 0.72, 0.38),
    glass=mat('glass', (0.05, 0.07, 0.08), 0.0, 0.05),
    interior=mat('interior', (0.76, 0.79, 0.75), 0.0, 0.68),
    seat=mat('seat', (0.07, 0.17, 0.23), 0.0, 0.86),
    floor=mat('floor', (0.35, 0.36, 0.38), 0.0, 0.8),
    pole=mat('pole', (0.8, 0.8, 0.8), 0.9, 0.25),
    lamp=mat('lamp', (1, 1, 1), 0, 0.5, emit=(1.0, 0.97, 0.9), emit_strength=6),
    dark=mat('dark', (0.06, 0.065, 0.07), 0.3, 0.6),
    under=mat('under', (0.13, 0.13, 0.14), 0.4, 0.7),
    steel=mat('steel', (0.35, 0.35, 0.36), 0.8, 0.45),
    rubber=mat('rubber', (0.03, 0.03, 0.03), 0.0, 0.9),
    head=mat('headlight', (1, 1, 1), 0, 0.2, emit=(1, 0.97, 0.88), emit_strength=20),
    tail=mat('taillight', (0.5, 0.02, 0.02), 0, 0.3),
    dest=mat('dest', (0.02, 0.02, 0.02), 0, 0.4),
    cab=mat('cab', (0.69, 0.68, 0.61), 0.02, 0.72),
    cabdesk=mat('cabdesk', (0.055, 0.068, 0.079), 0.12, 0.54),
    cabtrim=mat('cabtrim', (0.46, 0.52, 0.52), 0.52, 0.48),
    screen1=mat('screen_speed', (0.01, 0.01, 0.01), 0, 0.2),
    screen2=mat('screen_tcms', (0.01, 0.01, 0.01), 0, 0.2),
    btn_g=mat('btn_green', (0.1, 0.6, 0.2), 0, 0.3, emit=(0.2, 1, 0.35), emit_strength=3),
    btn_r=mat('btn_red', (0.6, 0.1, 0.08), 0, 0.3, emit=(1, 0.2, 0.1), emit_strength=2),
    btn_y=mat('btn_yellow', (0.7, 0.55, 0.1), 0, 0.3, emit=(1, 0.75, 0.2), emit_strength=2),
    btn_w=mat('btn_white', (0.75, 0.75, 0.72), 0, 0.4),
    btn_b=mat('btn_blue', (0.08, 0.32, 0.62), 0, 0.45),
    seatcab=mat('cabseat', (0.12, 0.13, 0.15), 0, 0.8),
    windscreen=mat('windscreen', (0.6, 0.65, 0.68), 0, 0.03),
)

W, BOT, TOP = 3.12, 1.0, 3.78
HALF = 9.75
DOORS = [-7.2, -2.4, 2.4, 7.2]
DOORS_LEAD = [-7.2, -2.4, 2.4, 6.1]

def body_profile():
    """Car body cross-section (x left, y up): straight sides, rounded roof shoulders."""
    pts = []
    r_b, r_t = 0.08, 0.5
    hw = W / 2
    pts += [(hw - r_b + r_b * math.cos(math.radians(a)), BOT + r_b + r_b * math.sin(math.radians(a))) for a in range(-90, 1, 30)]
    pts += [(hw, 2.2), (hw, 3.0)]
    pts += [(hw - r_t + r_t * math.cos(math.radians(a)), TOP - 0.12 - r_t + r_t * math.sin(math.radians(a))) for a in range(0, 91, 10)]
    pts += [(0.0, TOP)]
    mirrored = [(-x, y) for x, y in reversed(pts)]
    allp = pts + mirrored[1:]
    # remove duplicates
    out = []
    for p in allp:
        if not out or (abs(out[-1][0] - p[0]) > 1e-4 or abs(out[-1][1] - p[1]) > 1e-4):
            out.append(p)
    if abs(out[0][0] - out[-1][0]) < 1e-4 and abs(out[0][1] - out[-1][1]) < 1e-4:
        out.pop()
    return out

PROF = body_profile()

def profile_at_scale(sx, sy_top):
    return [(x * sx, BOT + (y - BOT) * sy_top) for x, y in PROF]

def nose_front_z(x, y, zf):
    """Front surface: slanted above the windscreen sill, rounded in plan at the corners."""
    hw = W / 2
    plan = 0.0
    rc = 0.42
    ax = abs(x)
    if ax > hw - rc:
        t = min(1.0, (ax - (hw - rc)) / rc)
        plan = rc * (1 - math.sqrt(max(0.0, 1 - t * t)))
    slant = 0.0
    if y > 1.9:
        slant = (y - 1.9) / (TOP - 1.9)
        slant = 0.62 * slant ** 1.2
    skirt = 0.0
    if y < 1.25:
        skirt = (1.25 - y) * 0.25
    return zf - plan - slant - skirt

def make_shell(name, lead):
    """Car shell: extruded profile, optional cab nose, solidified to show an interior."""
    z0 = -HALF
    z1 = HALF - (1.9 if lead else 0.0)
    bm = bmesh.new()
    rings = []
    zs = [z0, z1]
    if lead:
        zs = [z0, z1] + [z1 + (HALF - z1) * (k / 8.0) for k in range(1, 9)]
    for zi, z in enumerate(zs):
        ring = []
        for x, y in PROF:
            zz = z
            if lead and zi >= 2:
                f = (zi - 1) / 8.0
                zfront = nose_front_z(x, y, HALF)
                zz = z1 + (zfront - z1) * (1 - (1 - f) ** 2)
                # shrink slightly toward the nose
                sx = 1 - 0.02 * f
                ring.append(bm.verts.new(g2b(x * sx, y, zz)))
            else:
                ring.append(bm.verts.new(g2b(x, y, zz)))
        rings.append(ring)
    n = len(PROF)
    for r in range(len(rings) - 1):
        a, b = rings[r], rings[r + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(rings[0])))
    if lead:
        from mathutils.geometry import delaunay_2d_cdt
        from mathutils import Vector as V2
        sx = 0.98
        bnd = [(x * sx, y) for x, y in PROF]
        pts = [V2(p) for p in bnd]
        nb = len(pts)
        def inside(px, py):
            c = False
            for i in range(nb):
                x1, y1 = bnd[i]; x2, y2 = bnd[(i + 1) % nb]
                if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1 + 1e-12) + x1:
                    c = not c
            return c
        gy = BOT + 0.08
        while gy < TOP - 0.05:
            gx = -W / 2 + 0.08
            while gx < W / 2 - 0.05:
                if inside(gx, gy):
                    pts.append(V2((gx, gy)))
                gx += 0.14
            gy += 0.14
        edges = [(i, (i + 1) % nb) for i in range(nb)]
        res = delaunay_2d_cdt(pts, edges, [list(range(nb))], 1, 1e-6)
        vco, _, faces = res[0], res[1], res[2]
        cap = []
        for co in vco:
            cap.append(bm.verts.new(g2b(co[0], co[1], nose_front_z(co[0] / sx, co[1], HALF))))
        for f in faces:
            try:
                bm.faces.new([cap[i] for i in f])
            except ValueError:
                pass
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.002)
    else:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_from_bm(name, bm, M['body'])
    ob.data.materials.append(M['interior'])
    return ob

def cutters(lead):
    objs = []
    doors = DOORS_LEAD if lead else DOORS
    # windows between doors (both sides)
    spans = []
    edges = [-HALF + 0.5] + sum([[d - 0.65, d + 0.65] for d in doors], []) + [(HALF - 0.5) if not lead else 7.0]
    for i in range(0, len(edges), 2):
        a, b = edges[i], edges[i + 1]
        if b - a > 1.2:
            spans.append((a + 0.35, b - 0.35))
    for a, b in spans:
        objs.append(box('cw', (0, 2.45, (a + b) / 2), (W + 0.6, 0.95, b - a), None, bevel=0.06))
    for d in doors:
        objs.append(box('cd', (0, 2.05, d), (W + 0.6, 1.9, 1.3), None))
    if lead:
        objs.append(box('ccd', (0, 2.35, 7.95), (W + 0.6, 1.0, 0.55), None, bevel=0.05))   # crew door window
        # windscreen
        objs.append(box('cws', (0, 2.63, 9.55), (2.55, 1.36, 1.2), None, bevel=0.12))
        for s in (-1, 1):
            objs.append(box('chl', (s * 1.08, 1.42, 9.8), (0.56, 0.2, 0.4), None, bevel=0.04))
        objs.append(box('cdest', (0, 3.5, 9.2), (1.3, 0.2, 1.2), None))
    c = join('cutter', objs)
    return c

def door_leaves(name, lead):
    parts = []
    for d in (DOORS_LEAD if lead else DOORS):
        for s in (-1, 1):
            x = s * (W / 2 - 0.035)
            for k in (-1, 1):
                leaf = box('leaf', (x, 2.05, d + k * 0.325), (0.04, 1.86, 0.63), M['door'])
                win = box('lw', (x, 2.5, d + k * 0.31), (0.2, 0.85, 0.38), None, bevel=0.04)
                boolean(leaf, win)
                parts.append(leaf)
                parts.append(box('lg', (x - s * 0.01, 2.5, d + k * 0.31), (0.01, 0.86, 0.4), M['glass']))
            parts.append(box('dseam', (x + s * 0.02, 2.05, d), (0.01, 1.86, 0.02), M['rubber']))
    return parts

def glass_panes(lead):
    parts = []
    doors = DOORS_LEAD if lead else DOORS
    edges = [-HALF + 0.5] + sum([[d - 0.65, d + 0.65] for d in doors], []) + [(HALF - 0.5) if not lead else 7.0]
    for i in range(0, len(edges), 2):
        a, b = edges[i], edges[i + 1]
        if b - a > 1.2:
            for s in (-1, 1):
                parts.append(box('gp', (s * (W / 2 - 0.06), 2.45, (a + b) / 2), (0.01, 0.97, b - a - 0.68), M['glass']))
    if lead:
        for s in (-1, 1):
            parts.append(box('gcd', (s * (W / 2 - 0.05), 2.35, 7.95), (0.01, 1.0, 0.55), M['windscreen']))
    return parts

def stripes(lead):
    parts = []
    zz1 = HALF - (1.9 if lead else 0.02)
    for s in (-1, 1):
        parts.append(box('st', (s * (W / 2 + 0.004), 1.52, (-HALF + zz1) / 2), (0.01, 0.23, zz1 + HALF - 0.04), M['stripe']))
        parts.append(box('st2', (s * (W / 2 + 0.004), 3.05, (-HALF + zz1) / 2), (0.01, 0.035, zz1 + HALF - 0.04), M['stripe']))
        # Pressed stainless-steel ribs below the windows, cut at each doorway.
        doors = DOORS_LEAD if lead else DOORS
        edges = [-HALF + .2] + sum([[d - .72, d + .72] for d in doors], []) + [zz1 - .1]
        for i in range(0, len(edges), 2):
            a, b = edges[i:i+2]
            if b <= a: continue
            for y in (1.27, 1.32):
                parts.append(box('body_rib', (s*(W/2+.012), y, (a+b)/2), (.018,.012,b-a), M['door']))
    return parts

def interior(lead):
    parts = []
    zback = 7.3 if lead else HALF - 0.4
    parts.append(box('fl', (0, 1.16, (-HALF + zback) / 2), (W - 0.12, 0.02, zback + HALF - 0.3), M['floor']))
    doors = DOORS_LEAD if lead else DOORS
    edges = [-HALF + 0.4] + sum([[d - 0.7, d + 0.7] for d in doors], []) + [zback - 0.1]
    for i in range(0, len(edges), 2):
        a, b = edges[i], edges[i + 1]
        if b - a < 0.8:
            continue
        for s in (-1, 1):
            parts.append(box('seat', (s * 1.22, 1.58, (a + b) / 2), (0.5, 0.12, b - a - 0.1), M['seat'], bevel=0.04))
            parts.append(box('back', (s * 1.45, 1.9, (a + b) / 2), (0.08, 0.55, b - a - 0.1), M['seat'], bevel=0.03))
            parts.append(box('base', (s * 1.3, 1.36, (a + b) / 2), (0.3, 0.38, b - a - 0.3), M['interior']))
            parts.append(cyl('pole', (s * 0.95, 2.3, a), 0.02, 2.3, 'y', M['pole'], 8))
            parts.append(cyl('pole', (s * 0.95, 2.3, b), 0.02, 2.3, 'y', M['pole'], 8))
    for s in (-1, 1):
        parts.append(cyl('rail', (s * 0.55, 3.3, (-HALF + zback) / 2), 0.016, zback + HALF - 0.6, 'z', M['pole'], 8))
        parts.append(box('lamp', (s * 0.75, 3.52, (-HALF + zback) / 2), (0.16, 0.03, zback + HALF - 1.0), M['lamp']))
    parts.append(box('ceil', (0, 3.58, (-HALF + zback) / 2), (2.4, 0.03, zback + HALF - 0.4), M['interior']))
    if lead:
        parts.append(box('part', (0, 2.45, 7.3), (W - 0.1, 2.6, 0.06), M['cab']))
    else:
        for zz in (-HALF + 0.1, HALF - 0.1):
            gw = box('endw', (0, 2.45, zz), (W - 0.1, 2.6, 0.06), M['interior'])
            boolean(gw, box('gwc', (0, 2.15, zz), (1.0, 1.95, 0.4), None))
            parts.append(gw)
    return parts

def wheelset(z):
    p = []
    for s in (-1, 1):
        p.append(cyl('wh', (s * 0.72, 0.43, z), 0.43, 0.13, 'x', M['steel'], 20))
        p.append(cyl('hub', (s * 0.79, 0.43, z), 0.14, 0.06, 'x', M['dark'], 12))
        p.append(box('axb', (s * 1.0, 0.45, z), (0.2, 0.24, 0.32), M['under'], bevel=0.02))
    p.append(cyl('axle', (0, 0.43, z), 0.08, 1.9, 'x', M['dark'], 10))
    return p

def bogie(zc):
    p = []
    for dz in (-1.1, 1.1):
        p += wheelset(zc + dz)
    for s in (-1, 1):
        p.append(box('sf', (s * 1.0, 0.62, zc), (0.22, 0.28, 2.9), M['under'], bevel=0.03))
        p.append(cyl('spr', (s * 1.0, 0.82, zc - 1.1), 0.09, 0.2, 'y', M['dark'], 10))
        p.append(cyl('spr', (s * 1.0, 0.82, zc + 1.1), 0.09, 0.2, 'y', M['dark'], 10))
        p.append(cyl('air', (s * 0.95, 0.9, zc), 0.22, 0.16, 'y', M['rubber'], 16))
        p.append(box('brk', (s * 0.55, 0.5, zc - 0.62), (0.2, 0.26, 0.22), M['dark']))
        p.append(box('brk', (s * 0.55, 0.5, zc + 0.62), (0.2, 0.26, 0.22), M['dark']))
    p.append(box('trans', (0, 0.62, zc), (1.8, 0.22, 0.5), M['under'], bevel=0.02))
    return p

def underframe(lead, panto):
    p = []
    p += bogie(-7.0) + bogie(7.0)
    for z, l in [(-3.6, 3.4), (0.2, 2.4), (3.6, 2.6)]:
        p.append(box('eq', (0, 0.78, z), (2.5, 0.42, l), M['under'], bevel=0.03))
    p.append(box('skirt', (0, 0.98, 0), (2.9, 0.08, 19.2), M['under']))
    for z in (-4.5, 4.5):
        p.append(box('ac', (0, 3.88, z), (1.9, 0.26, 3.4), M['body'], bevel=0.08, segs=3))
        p.append(box('acg', (0, 4.015, z), (1.5, 0.01, 2.8), M['dark']))
    if panto:
        z = 0.6
        p.append(box('pbase', (0, 3.86, z), (1.4, 0.1, 1.2), M['under']))
        for s in (-1, 1):
            p.append(cyl('ins', (s * 0.5, 3.92, z), 0.05, 0.12, 'y', M['btn_w'], 8))
        a = box('parm1', (0, 4.25, z - 0.45), (0.06, 0.06, 1.3), M['steel']); a.rotation_euler = (math.radians(36), 0, 0)
        b = box('parm2', (0, 4.6, z + 0.05), (0.06, 0.06, 1.2), M['steel']); b.rotation_euler = (math.radians(-28), 0, 0)
        p += [a, b]
        p.append(box('phead', (0, 4.92, z + 0.4), (1.6, 0.05, 0.1), M['dark']))
    # gangway bellows
    if not lead:
        for zz in (-HALF - 0.12, HALF + 0.12):
            p.append(box('gw', (0, 2.3, zz), (1.3, 2.2, 0.24), M['rubber'], bevel=0.05))
    else:
        p.append(box('gw', (0, 2.3, -HALF - 0.12), (1.3, 2.2, 0.24), M['rubber'], bevel=0.05))
    return p

def front_details():
    p = []
    for s in (-1, 1):
        p.append(box('headlight_bezel', (s * 1.0, 1.42, 9.66), (0.3, 0.19, 0.045), M['dark'], bevel=0.035, segs=3))
        p.append(box('hl', (s * 1.0, 1.42, 9.695), (0.23, 0.08, 0.02), M['head'], bevel=0.018, segs=3))
        p.append(box('tl', (s * 1.24, 1.42, 9.62), (0.18, 0.13, 0.04), M['tail'], bevel=0.02))
    p.append(box('dest', (0, 3.5, 9.3), (1.28, 0.18, 0.02), M['dest']))
    p.append(box('fstripe', (0, 1.72, 9.76), (2.3, 0.17, 0.03), M['stripe'], bevel=0.025))
    for x in (-.68,-.51,-.34,.34,.51,.68):
        p.append(box('front_vent', (x, 1.16, 9.74), (.11,.025,.015), M['dark']))
    p.append(box('coupler', (0, 0.85, 9.95), (0.35, 0.3, 0.6), M['dark'], bevel=0.04))
    p.append(box('bumper', (0, 1.05, 9.55), (2.8, 0.16, 0.4), M['under'], bevel=0.04))
    # wiper on the outside of the windscreen
    return p

def windscreen_glass():
    # a slanted pane just inside the opening
    bm = bmesh.new()
    xs = [-1.24, 1.24]
    ys = [1.99, 3.27]
    vs = []
    for y in ys:
        for x in xs:
            z = nose_front_z(x * 0.98, y, HALF) - 0.07
            vs.append(bm.verts.new(g2b(x, y, z)))
    bm.faces.new((vs[0], vs[1], vs[3], vs[2]))
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=6, use_grid_fill=True)
    for v in bm.verts:
        gx, gy, gz = v.co.x, v.co.z, -v.co.y
        v.co = g2b(gx, gy, nose_front_z(gx, gy, HALF) - 0.07)
    return mesh_from_bm('windscreen', bm, M['windscreen'])

DESK = (math.radians(-8), 0, 0)
def desk_y(z):
    """Top surface height of the sloped desk at depth z."""
    return 1.865 + 0.1405 * (z - 8.95)

def part(name, parts, pivot, rot=None):
    """Join parts built around the origin and place the result at a pivot (game frame)."""
    ob = join(name, parts)
    ob.location = g2b(*pivot)
    if rot:
        ob.rotation_euler = rot
    return ob

def button(name, x, z, mat_, r=0.022, h=0.03, on_wall=None, y=None):
    """A push button whose local +y is its push axis."""
    b = cyl(name, (0, 0, 0), r, h, 'y', mat_, 14)
    rim = cyl(name + '_rim', (0, -0.012, 0), r + 0.008, 0.012, 'y', M['cabtrim'], 14)
    ob = part(name, [b, rim], (x, y if y is not None else desk_y(z) + 0.012, z))
    ob.rotation_euler = DESK if on_wall is None else (0, math.radians(90 if on_wall < 0 else -90), 0)
    return ob

def controls():
    c = []
    # one-handle master controller (left hand). Local +x rotation tips the grip forward = brake.
    shaft = cyl('mcs', (0, 0.11, 0), 0.016, 0.22, 'y', M['steel'], 10)
    grip = box('mcg', (0, 0.23, 0), (0.17, 0.045, 0.055), M['rubber'], bevel=0.018)
    knob = box('mcd', (0, 0.255, 0), (0.05, 0.01, 0.03), M['rubber'])
    # dead-man grip: a sprung sleeve under the handle the driver keeps squeezed
    dm = box('mcdm', (0, 0.198, 0.0), (0.13, 0.022, 0.07), M['rubber'], bevel=0.008)
    c.append(part('ctl_mc', [shaft, grip, knob, dm], (1.05, 1.965, 8.56)))
    # direction controller (reverser): small lever, forward = 전진
    rs = cyl('rvs', (0, 0.06, 0), 0.011, 0.12, 'y', M['steel'], 8)
    rh = box('rvh', (0, 0.125, 0), (0.035, 0.05, 0.032), M['rubber'], bevel=0.012)
    c.append(part('ctl_rev', [rs, rh], (-0.12, desk_y(8.66) + 0.02, 8.66), DESK))
    # cab key switch
    kb = cyl('kbody', (0, 0, 0), 0.022, 0.03, 'y', M['steel'], 12)
    kk = box('kbow', (0, 0.025, 0), (0.045, 0.018, 0.025), M['steel'], bevel=0.004)
    c.append(part('ctl_key', [kb, kk], (-0.46, desk_y(8.7) + 0.015, 8.7), DESK))
    # desk buttons: left wing, in front of the driver, right wing
    for name, x, z, m, r in [
        ('btn_horn', 1.32, 8.72, M['dark'], 0.03), ('btn_pbon', 0.92, 9.12, M['btn_y'], 0.02), ('btn_pboff', 1.06, 9.12, M['btn_w'], 0.02),
        ('btn_ato1', 0.74, 8.66, M['btn_g'], 0.022), ('btn_ato2', 0.6, 8.66, M['btn_g'], 0.022),
        ('btn_atcack', 0.42, 8.66, M['btn_w'], 0.02), ('btn_bcast', 0.28, 8.66, M['btn_w'], 0.02), ('btn_buzzer', 0.14, 8.66, M['btn_y'], 0.02),
        ('btn_baton', -0.74, 8.68, M['btn_g'], 0.02), ('btn_batoff', -0.86, 8.68, M['btn_r'], 0.02),
        ('btn_panup', -1.02, 8.68, M['btn_g'], 0.02), ('btn_pandn', -1.14, 8.68, M['btn_r'], 0.02),
        ('btn_hscbon', -0.74, 8.86, M['btn_g'], 0.02), ('btn_hscboff', -0.86, 8.86, M['btn_r'], 0.02),
        ('btn_head', -1.02, 8.86, M['btn_w'], 0.02), ('btn_wiper', -1.14, 8.86, M['btn_w'], 0.02),
        ('btn_brktest', -0.74, 9.04, M['btn_y'], 0.02), ('btn_light', -0.86, 9.04, M['btn_w'], 0.02),
    ]:
        if name in ('btn_baton','btn_batoff','btn_panup','btn_pandn','btn_hscbon','btn_hscboff','btn_head','btn_wiper','btn_brktest','btn_light','btn_pbon','btn_pboff'):
            rim=box('square_rim',(0,-.009,0),(.055,.018,.055),M['rubber'],bevel=.004)
            cap=box('square_cap',(0,.003,0),(.039,.012,.039),m,bevel=.003)
            c.append(part(name,[rim,cap],(x,desk_y(z)+.012,z),DESK))
        else:
            c.append(button(name, x, z, m, r))
    # emergency brake: red mushroom
    st = cyl('ebs', (0, 0, 0), 0.016, 0.04, 'y', M['steel'], 10)
    cap = cyl('ebc', (0, 0.03, 0), 0.042, 0.025, 'y', mat('cab_emergency',(.42,.035,.025),0,.38), 48, r2=0.036)
    eb = part('btn_eb', [st, cap], (1.3, desk_y(8.98) + 0.02, 8.98)); eb.rotation_euler = DESK; c.append(eb)
    # door control panels on both side walls (s = +1 left, -1 right)
    for s, side in ((1, 'L'), (-1, 'R')):
        for k, (nm, m) in enumerate((('dopen', M['btn_g']), ('dclose', M['btn_r']), ('reopen', M['btn_y']))):
            c.append(button(f'btn_{nm}{side}', s * 1.405, 8.55, m, 0.024, on_wall=s, y=1.95 - k * 0.085))
    # indicator lamps under the speed screen
    for i, nm in enumerate(('door', 'psd', 'atc', 'pb', 'panto', 'hscb', 'eb')):
        z = 8.8
        l = box('lamp_' + nm, (0, 0, 0), (0.05, 0.016, 0.028), M['dark'], bevel=0.004)
        l.location = g2b(0.8 - i * 0.085, desk_y(z) + 0.009, z); l.rotation_euler = DESK
        c.append(l)
    return c

def wiper_arm():
    zf = nose_front_z(0.9, 2.02, HALF) - 0.07 + 0.03
    zt = nose_front_z(0.9, 2.9, HALF) - 0.07 + 0.03
    slope = math.atan2(zf - zt, 0.88)
    arm = box('wa', (-0.42, 0, 0), (0.84, 0.014, 0.012), M['dark'])
    blade = box('wb', (-0.45, 0, 0.008), (0.8, 0.02, 0.01), M['rubber'])
    hub = cyl('wh', (0, 0, -0.01), 0.025, 0.03, 'z', M['dark'], 10)
    return part('wiper', [arm, blade, hub], (0.92, 2.02, zf), (-slope, 0, 0))

def door_leaf():
    leaf = box('leaf', (0, 0, 0), (0.04, 1.86, 0.63), M['door'])
    win = box('lw', (0, 0.45, 0), (0.2, 0.85, 0.38), None, bevel=0.04)
    boolean(leaf, win)
    g = box('lg', (0, 0.45, 0), (0.01, 0.86, 0.4), M['glass'])
    edge = box('le', (0, 0, 0.31), (0.05, 1.86, 0.018), M['rubber'])
    return join('door_leaf', [leaf, g, edge])

def cab_interior():
    p = []
    # console: base and sloped desk top
    p.append(box('cons', (0, 1.45, 9.1), (W - 0.2, 0.72, 0.75), M['cabdesk'], bevel=0.07, segs=4))
    top = box('desk', (0, 1.84, 8.95), (W - 0.2, 0.05, 0.95), M['cabdesk'], bevel=0.035, segs=3)
    top.rotation_euler = DESK
    p.append(top)
    # Separate service panels, inset screw heads and wrist rail. Controls stay at
    # their original pivots so picking, labels and lever animation remain valid.
    for cx, width in ((-.94,.56),(.46,.76)):
        for dx in (-width/2+.025, width/2-.025):
            for z in (8.64,9.08):
                fastener = cyl('desk_fastener', (cx+dx,desk_y(z)+.012,z), .008,.003,'y',M['steel'],12)
                fastener.rotation_euler = DESK; p.append(fastener)
    for x in (-.62,.88):
        seam=box('panel_joint',(x,desk_y(8.85)+.002,8.85),(.004,.004,.72),M['rubber'])
        seam.rotation_euler=DESK; p.append(seam)
    p.append(box('wrist_rail',(.25,1.81,8.49),(1.3,.038,.045),M['rubber'],bevel=.018,segs=3))
    for x in (-.9,.9):
        p.append(box('service_panel',(x,1.44,8.718),(.64,.44,.012),M['cab'],bevel=.015))
        for dx in (-.29,.29):
            for y in (1.25,1.63):
                p.append(cyl('service_screw',(x+dx,y,8.706),.008,.004,'z',M['steel'],12))
        for y in (1.36,1.39,1.42,1.45):
            p.append(box('vent_slit',(x,y,8.706),(.44,.009,.006),M['rubber']))
    # screens in bezels
    # one integrated display housing holding both LCDs (ATC on the left, TCMS touch screen on the right)
    hous = box('dhous', (0.15, 1.925, 9.03), (1.56, 0.36, 0.06), M['rubber'], bevel=0.015)
    hous.rotation_euler = (math.radians(66), 0, 0); p.append(hous)
    for x, nm, w in [(0.55, 'screen1', 0.55), (-0.22, 'screen2', 0.62)]:
        scr = box(nm, (x, 1.935, 9.0), (w, 0.29, 0.012), M[nm])
        scr.rotation_euler = (math.radians(66), 0, 0); p.append(scr)
    # platform CCTV monitor on an arm by the right pillar
    p.append(box('cctvarm', (-1.12, 2.3, 9.2), (0.04, 0.3, 0.04), M['cabtrim']))
    mon = box('cctv', (-1.05, 2.5, 9.14), (0.4, 0.26, 0.05), M['rubber'], bevel=0.012)
    mon.rotation_euler = (math.radians(-5), 0, math.radians(-51)); p.append(mon)
    # master controller housing on the left wing, with a slotted gate
    p.append(box('mcbase', (1.05, 1.9, 8.56), (0.3, 0.1, 0.56), M['cabtrim'], bevel=0.025))
    p.append(box('mcslot', (1.05, 1.952, 8.56), (0.04, 0.006, 0.46), M['rubber']))
    # reverser and key bases, switch panel plates
    rb = box('rvb', (-0.12, desk_y(8.66) + 0.006, 8.66), (0.09, 0.012, 0.16), M['cabtrim'], bevel=0.005); rb.rotation_euler = DESK; p.append(rb)
    sp = box('swp', (-0.94, desk_y(8.86) + 0.004, 8.86), (0.56, 0.008, 0.6), M['cabtrim'], bevel=0.006); sp.rotation_euler = DESK; p.append(sp)
    lp = box('lmp', (0.545, desk_y(8.8) + 0.003, 8.8), (0.66, 0.006, 0.06), M['rubber'], bevel=0.004); lp.rotation_euler = DESK; p.append(lp)
    # radio handset
    p.append(box('radio', (-0.45, desk_y(9.2) + 0.05, 9.25), (0.3, 0.1, 0.2), M['cabtrim'], bevel=0.02))
    # side wall linings and door control panels
    for s in (-1, 1):
        p.append(box('lin', (s * 1.47, 1.6, 8.3), (0.06, 0.9, 2.0), M['cab'], bevel=0.01))
        p.append(box('dpanel', (s * 1.425, 1.865, 8.55), (0.03, 0.3, 0.16), M['cabtrim'], bevel=0.008))
    # ceiling and sun visor
    p.append(box('cceil', (0, 3.62, 8.15), (W - 0.15, 0.05, 1.9), M['cab']))
    p.append(box('clamp', (0, 3.585, 8.1), (0.5, 0.02, 0.18), M['lamp']))
    vis = box('visor', (0.35, 3.25, 9.12), (0.9, 0.36, 0.01), M['dark'])
    vis.rotation_euler = (math.radians(-30), 0, 0); p.append(vis)
    # pillars and frame around the windscreen (inside)
    for s in (-1, 1):
        pl = box('pil', (s * 1.38, 2.75, 9.3), (0.14, 1.3, 0.12), M['cab'], bevel=0.02)
        pl.rotation_euler = (math.radians(-18), 0, 0); p.append(pl)
    p.append(box('hdr', (0, 3.43, 9.05), (W - 0.2, 0.16, 0.3), M['cab'], bevel=0.02))
    for s in (-1,1):
        seal=box('window_seal',(s*1.29,2.75,9.32),(.025,1.26,.025),M['rubber'],bevel=.009)
        seal.rotation_euler=(math.radians(-18),0,0);p.append(seal)
    # driver seat
    p.append(box('seatb', (0.35, 1.65, 7.95), (0.52, 0.12, 0.5), M['seatcab'], bevel=0.05))
    p.append(box('seatbk', (0.35, 2.05, 7.68), (0.5, 0.7, 0.1), M['seatcab'], bevel=0.05))
    p.append(cyl('seatp', (0.35, 1.37, 7.95), 0.05, 0.42, 'y', M['steel'], 10))
    # floor
    p.append(box('cfl', (0, 1.17, 8.4), (W - 0.15, 0.03, 2.3), M['rubber']))
    return p

def build_car(name, lead, panto):
    shell = make_shell(name + '_shell', lead)
    sol = shell.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.05; sol.offset = -1; sol.material_offset = 1; sol.use_even_offset = True
    apply_all(shell)
    boolean(shell, cutters(lead))
    if lead:
        shell.data.materials.append(M['cab'])
        ci = len(shell.data.materials) - 1
        ii = [i for i, m in enumerate(shell.data.materials) if m and m.name == 'interior']
        for poly in shell.data.polygons:
            if poly.material_index in ii and -poly.center.y > 7.25:
                poly.material_index = ci
    shade_smooth(shell, 30)
    parts = [shell] + glass_panes(lead) + stripes(lead) + interior(lead) + underframe(lead, panto)
    if lead:
        parts += front_details()
        parts.append(windscreen_glass())
    car = join(name, parts)
    shade_smooth(car, 30)
    return car

lead = build_car('car_lead', True, False)
mid = build_car('car_mid', False, True)
from cab341000 import interior as cab341_interior, relocate as cab341_relocate
cab = join('cab', cab341_interior(M))
shade_smooth(cab, 30)
ctl = cab341_relocate(controls(), M)
leaf = door_leaf()
wip = wiper_arm()
for o, x in ((mid, 6.0),):
    o.location.x += 0  # keep at origin

print('tris', {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (lead, mid, cab)})
export(OUT + '/train.glb', [lead, mid, cab, leaf, wip] + ctl, colors=False)
print('controls', [o.name for o in ctl])
import os; print('glb', os.path.getsize(OUT + '/train.glb'))

import sys as _s
if '--nopreview' in _s.argv: raise SystemExit(0)
# previews
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); link(sun)
sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-40))
mid.location = g2b(0, 0, -20.0)
preview(HERE + '/prev_ext.png', (6.5, 2.6, 15.5), (0, 2.0, 7.5), lens=30)
for nm in ('glass', 'windscreen'):
    b = M[nm].node_tree.nodes.get('Principled BSDF'); b.inputs['Transmission Weight'].default_value = 1.0; b.inputs['Base Color'].default_value = (1, 1, 1, 1)
preview(HERE + '/prev_ext2.png', (-5.0, 3.2, 14.0), (0, 2.3, 8.5), lens=35)
preview(HERE + '/prev_cab.png', (0.3, 2.38, 8.05), (0.3, 2.1, 14), lens=18, world=(0.7, 0.72, 0.8), strength=2.0, samples=48)
