# Shared Blender helpers. Game frame: x = left, y = up, z = forward (metres).
# Blender frame: X = left, Y = -forward, Z = up. glTF export maps it to the game frame.
import bpy, bmesh, math
from mathutils import Vector, Matrix

def g2b(x, y, z):
    return Vector((x, -z, y))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)

MATS = {}
def mat(name, color=(0.8, 0.8, 0.8), metal=0.0, rough=0.5, emit=None, emit_strength=0.0, alpha=1.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit is not None:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = emit_strength
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else None
    MATS[name] = m
    return m

def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj

def mesh_from_bm(name, bm, material=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    link(ob)
    if material:
        ob.data.materials.append(material)
    return ob

def box(name, c, s, material, bevel=0.0, segs=2, rot=None):
    """c, s in game frame: centre and size (x left, y up, z fwd)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0], v.co.y * s[2], v.co.z * s[1]))
    ob = mesh_from_bm(name, bm, material)
    ob.location = g2b(*c)
    if rot:
        ob.rotation_euler = rot
    if bevel > 0:
        m = ob.modifiers.new('bev', 'BEVEL'); m.width = bevel; m.segments = segs; m.limit_method = 'ANGLE'
    return ob

def cyl(name, c, r, length, axis, material, verts=16, r2=None):
    """axis in game frame: 'x', 'y' or 'z'."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=length)
    ob = mesh_from_bm(name, bm, material)
    ob.location = g2b(*c)
    if axis == 'x':
        ob.rotation_euler = (0, math.pi / 2, 0)
    elif axis == 'z':
        ob.rotation_euler = (math.pi / 2, 0, 0)
    return ob

def profile_extrude(name, pts, z0, z1, material, closed=True):
    """Extrude a 2D profile (x left, y up) from z0 to z1 (forward)."""
    bm = bmesh.new()
    a = [bm.verts.new(g2b(x, y, z0)) for x, y in pts]
    b = [bm.verts.new(g2b(x, y, z1)) for x, y in pts]
    n = len(pts)
    rng = range(n) if closed else range(n - 1)
    for i in rng:
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    if closed:
        bm.faces.new(list(reversed(a)))
        bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_from_bm(name, bm, material)

def rounded_rect(w, h, r, n=5, y0=0.0):
    """Profile points for a rounded rectangle centred on x=0, from y0 to y0+h."""
    pts = []
    corners = [(w / 2 - r, y0 + r, -90, 0), (w / 2 - r, y0 + h - r, 0, 90), (-w / 2 + r, y0 + h - r, 90, 180), (-w / 2 + r, y0 + r, 180, 270)]
    for cx, cy, a0, a1 in corners:
        for i in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

def boolean(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new('bool', 'BOOLEAN'); m.operation = op; m.object = cutter; m.solver = 'EXACT'
    apply_all(target)
    bpy.data.objects.remove(cutter, do_unlink=True)

def apply_all(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    for m in list(ob.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e:
            print('modifier fail', ob.name, m.name, e)

def apply_transform(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def join(name, objs):
    objs = [o for o in objs if o is not None]
    for o in objs:
        apply_all(o)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    apply_transform(ob)
    return ob

def shade_smooth(ob, angle=35):
    for p in ob.data.polygons:
        p.use_smooth = True
    try:
        ob.data.set_sharp_from_angle(angle=math.radians(angle))
    except Exception:
        pass

def bake_ao_vertex(objs, samples=64, distance=1.0):
    """Bake ambient occlusion into a COLOR_0 vertex attribute."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.device = 'CPU'
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.light_settings.distance = distance
    for ob in objs:
        if not ob.data.color_attributes.get('ao'):
            ob.data.color_attributes.new('ao', 'BYTE_COLOR', 'POINT')
        ob.data.color_attributes.active_color = ob.data.color_attributes['ao']
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    sc.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')

def export(path, objs=None, colors=True):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        if o:
            o.select_set(False)
    if objs:
        for o in objs:
            o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=bool(objs), export_apply=True,
              export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT')
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE' if colors else 'NONE', export_all_vertex_colors=False)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)

def preview(path, cam_pos, look_at, lens=28, samples=24, res=(800, 450), world=(0.6, 0.62, 0.66), strength=1.0):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = res
    w = sc.world or bpy.data.worlds.new('w'); sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background'); bg.inputs[0].default_value = (*world, 1); bg.inputs[1].default_value = strength
    cam = bpy.data.objects.get('PreviewCam')
    if not cam:
        cam = bpy.data.objects.new('PreviewCam', bpy.data.cameras.new('PreviewCam')); link(cam)
    cam.data.lens = lens
    cam.location = g2b(*cam_pos)
    d = g2b(*look_at) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
