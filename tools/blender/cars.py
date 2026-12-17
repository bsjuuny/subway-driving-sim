# LEGACY procedural generator. Current textured traffic is rebuilt with tools/import-traffic.py and tools/optimise-traffic.mjs.
# Detailed road vehicles for instanced traffic: carved wheel arches, tyres, rims and body seams. Game frame: x left, y up, z forward.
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
    body=mat('carbody', (1, 1, 1), 0.55, 0.24),
    plate=mat('carplate', (0.88, 0.9, 0.86), 0.1, 0.5),
    white=mat('carwhite', (0.81, 0.84, 0.82), 0.1, 0.55),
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

def loft(name, prof, width, material, belt=None, crown=0.05, pinch=0.1, tumble=0.1, slices=7, bevel=0.0):
    """Like side_extrude, but lofted through several slices across the width so the body can be
    rounded: narrower towards the nose and tail (pinch), leaning in above the belt line (tumble),
    and crowned so the roof and bonnet curve down to the sides (crown)."""
    zs = [z for z, y in prof]; zmin, zmax = min(zs), max(zs); zc = (zmin + zmax) / 2; zh = (zmax - zmin) / 2
    ys = [y for z, y in prof]; ymax = max(ys)
    bm = bmesh.new(); rows = []
    for k in range(slices):
        t = -1 + 2 * k / (slices - 1)
        row = []
        for z, y in prof:
            e = abs((z - zc) / zh) if zh else 0
            wf = 1 - pinch * e ** 4
            if belt is not None and y > belt: wf *= 1 - tumble * min(1, (y - belt) / max(0.01, ymax - belt))
            yy = y
            if belt is not None and y > belt - 0.02: yy -= crown * t * t
            row.append(bm.verts.new(g2b(t * width / 2 * wf, yy, z)))
        rows.append(row)
    n = len(prof)
    for k in range(slices - 1):
        a, b = rows[k], rows[k + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_from_bm(name, bm, material)
    if bevel:
        m = ob.modifiers.new('bev', 'BEVEL'); m.width = bevel; m.segments = 2; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(40)
    return ob

def rod(name, a, b, radius, material):
    A, B = g2b(*a), g2b(*b)
    ob = cyl(name, (0,0,0), radius, (B-A).length, 'y', material, 8)
    ob.location = (A+B)/2
    ob.rotation_euler = (B-A).to_track_quat('Z','Y').to_euler()
    return ob

def wheels(z_axles, track, r, w=0.22):
    out=[]
    for z in z_axles:
        for s in (-1,1):
            x=s*track/2
            bpy.ops.mesh.primitive_torus_add(major_segments=24,minor_segments=10,major_radius=r*.79,minor_radius=r*.21,location=g2b(x,r,z))
            tyre=bpy.context.object;tyre.name='rounded_tyre';tyre.rotation_euler[1]=math.pi/2;tyre.data.materials.append(M['tyre']);out.append(tyre)
            out.append(cyl('wheel_barrel',(x,r,z),r*.64,w*.8,'x',M['trim'],24))
            xf=s*(track/2+r*.17)
            out.append(cyl('brake_disc',(xf,r,z),r*.56,.014,'x',M['hub'],24))
            for j in range(5):
                a=j*math.pi*2/5
                out.append(rod('alloy_spoke',(xf+s*.014,r+math.cos(a)*r*.17,z+math.sin(a)*r*.17),(xf+s*.022,r+math.cos(a+.12)*r*.62,z+math.sin(a+.12)*r*.62),r*.065,M['hub']))
                out.append(cyl('lug',(xf+s*.04,r+math.cos(a)*r*.17,z+math.sin(a)*r*.17),r*.036,.015,'x',M['trim'],8))
            out.append(cyl('hubcap',(xf+s*.026,r,z),r*.18,.025,'x',M['hub'],16))
    return out

def plate(z,y,width=.52):
    p=[box('number_plate',(0,y,z),(width,.115,.012),M['plate'],bevel=.006)]
    # Deliberately generic digits, not an identified person's registration.
    for j in range(7):
        x=(j-3)*width/9
        p.append(box('plate_glyph',(x,y,z+.009 if z>0 else z-.009),(.012,.067,.006),M['trim']))
    return p

def lamps(front_z, rear_z, y, half, w=0.32, h=0.12):
    head = [box('hl', (s * half, y, front_z), (w, h * 0.75, 0.05), M['head'], bevel=0.015) for s in (-1, 1)]
    tail = [box('tl', (s * half, y + 0.05, rear_z), (w * 1.1, h, 0.05), M['tail'], bevel=0.015) for s in (-1, 1)]
    return head + tail

def car(name, L, W, H, belt, hood, trunk, roof_front, roof_rear, ground=0.18, r=0.33, wheelbase=None, clad=False):
    z0, z1 = -L / 2, L / 2
    wb = wheelbase or L * 0.6
    # side profile of the lower body: rounded nose, sloping bonnet, short rounded tail
    prof = [(z0 + 0.12, ground + 0.08), (z1 - 0.18, ground + 0.08), (z1 - 0.02, ground + 0.22), (z1, ground + 0.4), (z1 - 0.03, belt - 0.14),
            (z1 - 0.12, belt - 0.05), (z1 - hood * 0.45, belt + 0.01), (z1 - hood, belt + 0.03),
            (z0 + trunk, belt + 0.03), (z0 + trunk * 0.35, belt + 0.02), (z0 + 0.04, belt - 0.06), (z0, belt - 0.2), (z0 + 0.02, ground + 0.3)]
    body = loft(name + '_lower', prof, W, M['body'], belt=belt - 0.3, crown=0.035, pinch=0.14, tumble=0.04)
    for axle in [-wb/2,wb/2]:
        boolean(body,cyl('wheel_cut',(0,r,axle),r*1.07,W+1,'x',None,32))
    # greenhouse: raked windscreen, curved roof line, rear window
    zf, zr = z1 - hood, z0 + trunk
    cab = [(zf, belt + 0.02), (zf - roof_front * 0.55, belt + (H - belt) * 0.7), (zf - roof_front, H - 0.05), (zr + roof_rear, H - 0.05),
           (zr + roof_rear * 0.4, belt + (H - belt) * 0.65), (zr, belt + 0.02)]
    glass = loft(name + '_glass', cab, W - 0.1, M['glass'], belt=belt, crown=0.03, pinch=0.05, tumble=0.16)
    roof = loft(name + '_roof', [(zf - roof_front + 0.02, H - 0.07), (zf - roof_front - 0.06, H), (zr + roof_rear + 0.08, H), (zr + roof_rear - 0.01, H - 0.07)],
                (W - 0.1) * (1 - 0.16) + 0.02, M['body'], belt=H - 0.2, crown=0.03, pinch=0.0, tumble=0.0)
    det = [glass]
    det += plate(z1+.018,ground+.31)+plate(z0-.018,ground+.32)
    # pillars and window frames so the glass reads as separate windows
    mid = (zf - roof_front + zr + roof_rear) / 2
    for s in (-1, 1):
        xw = s * ((W - 0.1) / 2 * (1 - 0.16 * 0.55) + 0.006)
        for zc in [mid-.28,zr+.25]:
            det.append(box('door_seam',(s*(W/2-.012),belt*.68,zc),(.012,belt*.53,.009),M['trim']))
            det.append(box('door_handle',(s*(W/2+.006),belt-.075,zc+.16),(.025,.035,.145),M['hub'],bevel=.01))
        det.append(rod('A_pillar',(s*(W-.14)/2,belt+.04,zf),(s*(W-.14)*.42,H-.055,zf-roof_front),.026,M['body']))
        det.append(rod('C_pillar',(s*(W-.14)/2,belt+.035,zr),(s*(W-.14)*.42,H-.055,zr+roof_rear),.035,M['body']))
        det.append(box('bp', (xw, (belt + H) / 2, mid + 0.1), (0.02, H - belt - 0.05, 0.1), M['trim']))
        det.append(box('mir', (s * (W / 2 + 0.03), belt + 0.1, zf - 0.1), (0.1, 0.09, 0.05), M['trim'], bevel=0.015))
        det.append(box('sill', (s * (W / 2 - 0.01), ground + 0.12, 0), (0.03, 0.1, L * 0.62), M['trim']))
        if clad: det.append(box('clad', (s * (W / 2 - 0.005), ground + 0.25, 0), (0.035, 0.3, L * 0.95), M['trim']))
    det.append(box('gr', (0, ground + 0.42, z1 + 0.004), (W * 0.46, 0.16, 0.03), M['trim'], bevel=0.02))
    det += [box('bf', (0, ground + 0.16, z1 - 0.06), (W * 0.92, 0.12, 0.1), M['trim'], bevel=0.03), box('br', (0, ground + 0.2, z0 + 0.05), (W * 0.92, 0.12, 0.1), M['trim'], bevel=0.03)]
    det += wheels([wb / 2, -wb / 2], W - 0.24, r)
    for k in range(5):det.append(box('grille_slat',(0,ground+.35+k*.028,z1+.021),(W*.44,.009,.009),M['hub']))
    for x in [-.34,.34]:det.append(rod('wiper',(x-.15,belt+.06,zf+.01),(x+.18,belt+.08,zf-.08),.007,M['trim']))
    lp = lamps(z1 - 0.025, z0 + 0.025, belt - 0.12, W / 2 - 0.27)
    return [body, roof], det, lp

def bus(name, L=11.0, W=2.5, H=3.2):
    z0, z1 = -L / 2, L / 2
    prof = [(z0 + 0.1, 0.3), (z1 - 0.1, 0.3), (z1, 0.5), (z1 + 0.02, H - 0.35), (z1 - 0.12, H - 0.02), (z0 + 0.15, H), (z0, H - 0.2), (z0, 0.45)]
    body = loft(name + '_lower', prof, W, M['body'], belt=H - 0.5, crown=0.06, pinch=0.04, tumble=0.0, slices=7)
    det = []
    # side window band with black pillars, doors, front and rear glass
    for s in (-1, 1):
        x = s * (W / 2 + 0.006)
        det.append(box('win', (x, 2.2, -0.35), (0.012, 1.1, L - 2.4), M['glass']))
        for k in range(8): det.append(box('pil', (s * (W / 2 + 0.012), 2.2, z0 + 1.4 + k * (L - 2.6) / 7), (0.012, 1.12, 0.1), M['trim']))
        det.append(box('skirt', (s * (W / 2 + 0.004), 0.55, 0), (0.012, 0.3, L - 0.4), M['trim']))
    det.append(box('ws', (0, 1.85, z1 + 0.025), (W - 0.18, 1.75, 0.012), M['glass']))
    det.append(box('rw', (0, 2.35, z0 - 0.005), (W - 0.5, 0.8, 0.012), M['glass']))
    for zd in (z1 - 1.25, -0.4): det.append(box('door', (W / 2 + 0.014, 1.5, zd), (0.012, 2.4, 1.15), M['glass']))
    for axle in [L/2-2.3,-L/2+2.9]: boolean(body,cyl('bus_arch',(0,.5,axle),.54,W+1,'x',None,32))
    det += plate(z1+.045,.56,.58)+plate(z0-.02,.65,.58)
    for s in [-1,1]:
        det.append(box('bus_lower_livery',(s*(W/2+.009),.95,0),(.014,.34,L-.45),M['white']))
        for k in range(6):det.append(box('engine_louvre',(s*(W/2+.017),1.42+k*.075,z0+1),(.02,.025,1.1),M['trim']))
    for zd in (z1-1.25,-.4):
        for dz in [-.54,0,.54]:det.append(box('door_frame',(W/2+.027,1.5,zd+dz),(.025,2.4,.038),M['hub']))
        for y in [.36,1.1,2.68]:det.append(box('door_bar',(W/2+.027,y,zd),(.025,.035,1.10),M['hub']))
    det.append(box('dest', (0, H - 0.3, z1 + 0.03), (1.7, 0.24, 0.012), M['sign']))
    det.append(box('roofac', (0, H + 0.12, -1.0), (1.6, 0.24, 2.4), M['hub'], bevel=0.04))
    det += [box('bmp', (0, 0.42, z1 + 0.03), (W, 0.24, 0.06), M['trim']), box('bmp2', (0, 0.42, z0 - 0.02), (W, 0.24, 0.06), M['trim'])]
    for s in (-1, 1): det.append(box('mir', (s * (W / 2 + 0.25), 2.3, z1 + 0.1), (0.08, 0.35, 0.08), M['trim']))
    det += wheels([L / 2 - 2.3, -L / 2 + 2.9], W - 0.3, 0.5, 0.3)
    lp = lamps(z1 + 0.035, z0 - 0.01, 0.75, W / 2 - 0.3, 0.35, 0.16)
    return [body], det, lp

def truck(name, L=7.0, W=2.3):
    cabin = loft(name + '_cab', [(1.6, 0.45), (3.45, 0.45), (3.52, 1.2), (3.5, 2.3), (3.25, 2.72), (1.6, 2.72)], W, M['body'], belt=1.4, crown=0.05, pinch=0.04, tumble=0.04, slices=7)
    boxb = box('cargo', (0, 1.85, -1.2), (W + 0.05, 2.6, 4.6), M['hub'], bevel=0.03)
    det = [box('ws', (0, 2.2, 3.47), (W - 0.24, 0.75, 0.02), M['glass'])]
    for s in (-1, 1):
        det.append(box('sw', (s * (W / 2 + 0.005), 2.15, 2.6), (0.01, 0.65, 1.0), M['glass']))
        det.append(box('mir', (s * (W / 2 + 0.2), 2.2, 3.3), (0.06, 0.32, 0.06), M['trim']))
    det.append(box('chassis', (0, 0.55, -0.2), (W - 0.4, 0.3, 6.8), M['trim']))
    det += wheels([2.6, -1.0, -2.3], W - 0.25, 0.48, 0.3)
    for k in range(15):
        for s in [-1,1]:det.append(box('cargo_corrugation',(s*(W/2+.043),1.85,-3.35+k*.29),(.045,2.48,.065),M['hub']))
    det.append(box('rear_door',(0,1.85,-3.512),(W-.12,2.48,.035),M['white']))
    for x in [-.55,.55]:det.append(rod('locking_bar',(x,.64,-3.54),(x,3.03,-3.54),.019,M['hub']))
    det += plate(3.54,.65,.55)+plate(-3.56,.67,.55)
    det.append(boxb)
    lp = lamps(3.53, -3.52, 0.8, W / 2 - 0.25)
    return [cabin], det, lp

def taxi(name):
    body, det, lp = car(name, 4.85, 1.85, 1.46, 0.95, 1.05, 0.8, 0.85, 0.55)
    det.append(box('sign', (0, 1.56, 0.0), (0.45, 0.16, 0.22), M['sign'], bevel=0.03))
    return body, det, lp

TYPES = {
    'sedan': lambda n: car(n, 4.85, 1.85, 1.45, 0.95, 1.05, 0.8, 0.85, 0.55),
    'suv': lambda n: car(n, 4.7, 1.9, 1.72, 1.05, 0.95, 0.32, 0.7, 0.22, ground=0.24, r=0.37, clad=True),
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
