"""Headless Blender asset authoring script for the low-poly palm GLB.
Run: blender --background --python tools/make_palm.py
Produces assets/palm.glb (<3000 triangles, two standard materials, origin at trunk base).
"""
import bpy, math, os
from mathutils import Vector

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets', 'palm.glb'))
TAU = math.pi * 2

def srgb_hex(h):
    def conv(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv((h >> 16) & 255), conv((h >> 8) & 255), conv(h & 255), 1.0)

# clean scene
bpy.ops.wm.read_factory_settings(use_empty=True)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

# materials (simple Principled -> glTF pbrMetallicRoughness)
def make_mat(name, hexcol, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = srgb_hex(hexcol)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0.0
    m.diffuse_color = srgb_hex(hexcol)
    return m

mat_trunk = make_mat('PalmTrunk', 0x8a6a45, 0.9)
mat_frond = make_mat('PalmFrond', 0x2c9a4b, 0.82)

verts = []
faces = []
face_mats = []
smooth_flags = []

def add_face(indices, mat_idx, smooth=False):
    faces.append(tuple(indices))
    face_mats.append(mat_idx)
    smooth_flags.append(smooth)

# ---------- curved, tapered trunk ----------
TRUNK_SEGS = 8
SIDES = 6
rings = []
for i in range(TRUNK_SEGS + 1):
    t = i / TRUNK_SEGS
    # gentle S-curve, mimicking the code palm's lean but with a real bend
    cx = 0.95 * t * t + 0.18 * math.sin(t * math.pi * 1.15)
    cy = 0.16 * math.sin(t * math.pi)
    cz = 9.15 * t
    r = 0.50 * (1 - t) + 0.27 * t + 0.14 * math.exp(-t * 11)
    ring = []
    for s in range(SIDES):
        a = s / SIDES * TAU + 0.2
        # slight circumferential waviness for a non-mechanical trunk
        rr = r * (1 + 0.035 * math.sin(a * 3 + t * 4))
        ring.append(len(verts))
        verts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr, cz))
    rings.append(ring)
for i in range(TRUNK_SEGS):
    a, b = rings[i], rings[i + 1]
    for s in range(SIDES):
        s2 = (s + 1) % SIDES
        add_face([a[s], a[s2], b[s2], b[s]], 0, True)
# bottom cap
add_face(list(reversed(rings[0])), 0, False)
# top cap (hidden under the crown)
add_face(rings[-1], 0, False)

crown = Vector((0.95 + 0.18 * math.sin(math.pi * 1.15), 0.0, 9.15))

# ---------- frond crown ----------
FROND_COUNT = 10
FROND_SEGS = 7
for fi in range(FROND_COUNT):
    ang = fi / FROND_COUNT * TAU + 0.18
    # deterministic variation so the crown is not perfectly symmetric
    jitter = math.sin(fi * 2.37) * 0.12
    a = ang + jitter
    length = 4.15 + 0.55 * (0.5 + 0.5 * math.sin(fi * 1.71 + 0.6))
    droop = 2.25 + 0.45 * (0.5 + 0.5 * math.cos(fi * 2.13))
    max_w = 0.62 + 0.10 * (0.5 + 0.5 * math.sin(fi * 1.27))
    dx, dy = math.cos(a), math.sin(a)
    sx, sy = -dy, dx
    top_rings, bot_rings = [], []
    for k in range(FROND_SEGS + 1):
        s = k / FROND_SEGS
        rr = 0.16 + length * s
        cz = crown.z + 0.38 * math.sin(s * math.pi * 0.55) + 0.18 * s - droop * s * s
        cx = crown.x + dx * rr
        cy = crown.y + dy * rr
        w = max_w * (math.sin(math.pi * s) ** 0.65) if 0 < s < 1 else 0.0
        edge_drop = w * 0.38
        # top: left, mid, right
        tr = []
        for side, dz in ((-1, -edge_drop), (0, 0.09), (1, -edge_drop)):
            tr.append(len(verts))
            verts.append((cx + sx * side * w, cy + sy * side * w, cz + dz))
        # bottom: slightly lower, reversed winding gives the underside real normals
        br = []
        for side, dz in ((-1, -edge_drop - 0.035), (0, 0.09 - 0.045), (1, -edge_drop - 0.035)):
            br.append(len(verts))
            verts.append((cx + sx * side * w, cy + sy * side * w, cz + dz))
        top_rings.append(tr)
        bot_rings.append(br)
    for k in range(FROND_SEGS):
        t0, t1 = top_rings[k], top_rings[k + 1]
        # top surface winding (counter-clockwise seen from above)
        add_face([t0[0], t0[1], t1[1]], 1, False)
        add_face([t0[0], t1[1], t1[0]], 1, False)
        add_face([t0[1], t0[2], t1[2]], 1, False)
        add_face([t0[1], t1[2], t1[1]], 1, False)
        b0, b1 = bot_rings[k], bot_rings[k + 1]
        # underside, reversed winding
        add_face([b0[1], b0[0], b1[1]], 1, False)
        add_face([b1[1], b0[0], b1[0]], 1, False)
        add_face([b0[2], b0[1], b1[2]], 1, False)
        add_face([b1[2], b0[1], b1[1]], 1, False)

# ---------- a few low-poly coconuts under the crown ----------
phi = (1 + 5 ** 0.5) / 2
ico_v = [(-1, phi, 0), (1, phi, 0), (-1, -phi, 0), (1, -phi, 0),
         (0, -1, phi), (0, 1, phi), (0, -1, -phi), (0, 1, -phi),
         (phi, 0, -1), (phi, 0, 1), (-phi, 0, -1), (-phi, 0, 1)]
ico_f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
         (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
         (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
         (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
for ci in range(4):
    ca = ci / 4 * TAU + 0.45
    cc = Vector((crown.x + math.cos(ca) * 0.42, crown.y + math.sin(ca) * 0.42, crown.z - 0.22 - 0.05 * ci))
    base = len(verts)
    for vx, vy, vz in ico_v:
        n = math.sqrt(vx * vx + vy * vy + vz * vz)
        verts.append((cc.x + vx / n * 0.24, cc.y + vy / n * 0.24, cc.z + vz / n * 0.27))
    for f in ico_f:
        add_face([base + f[0], base + f[1], base + f[2]], 0, False)

mesh = bpy.data.meshes.new('PalmTree')
mesh.from_pydata(verts, [], faces)
mesh.materials.append(mat_trunk)
mesh.materials.append(mat_frond)
for i, poly in enumerate(mesh.polygons):
    poly.material_index = face_mats[i]
    poly.use_smooth = smooth_flags[i]
mesh.validate()
mesh.update()

obj = bpy.data.objects.new('PalmTree', mesh)
bpy.context.collection.objects.link(obj)

# stats
tri_count = sum(len(p.vertices) - 2 for p in mesh.polygons)
print('PALM_STATS verts=%d faces=%d tris=%d' % (len(mesh.vertices), len(mesh.polygons), tri_count))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_normals=True,
                          export_materials='EXPORT')
print('PALM_EXPORTED', OUT, os.path.getsize(OUT), 'bytes')
