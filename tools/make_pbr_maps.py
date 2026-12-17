"""Headless Blender generator for tiling asphalt / concrete normal + roughness maps.
Run: blender --background --python tools/make_pbr_maps.py

A seamless periodic procedural height field is built per material, then tangent-space
normal and subtle roughness-variation maps are encoded as PNGs through Blender's image API.
(Cycles NORMAL/ROUGHNESS baking of a Bump shader returned flat maps in Blender 4.0.2
headless, so this uses the equivalent height-field normal calculation fallback.)
"""
import bpy, math, os

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets'))
SIZE = 256
os.makedirs(OUT, exist_ok=True)

def _hash(ix, iy, seed):
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffffffff) / 4294967295.0

def _smooth(t):
    return t * t * (3.0 - 2.0 * t)

def _value(u, v, period, seed):
    x = u * period; y = v * period
    x0 = math.floor(x); y0 = math.floor(y)
    tx = _smooth(x - x0); ty = _smooth(y - y0)
    x0i = int(x0) % period; y0i = int(y0) % period
    x1i = (x0i + 1) % period; y1i = (y0i + 1) % period
    a = _hash(x0i, y0i, seed); b = _hash(x1i, y0i, seed)
    c = _hash(x0i, y1i, seed); d = _hash(x1i, y1i, seed)
    ab = a + (b - a) * tx; cd = c + (d - c) * tx
    return ab + (cd - ab) * ty

def height_field(seed, octaves, contrast=1.0):
    data = [0.0] * (SIZE * SIZE)
    total = sum(w for _, w in octaves)
    for y in range(SIZE):
        v = (y + 0.5) / SIZE
        for x in range(SIZE):
            u = (x + 0.5) / SIZE
            h = 0.0
            for p, w in octaves:
                h += _value(u, v, p, seed + p) * w
            data[y * SIZE + x] = min(1.0, max(0.0, (h / total - 0.5) * contrast + 0.5))
    return data

def save_image(name, size, rgb):
    img = bpy.data.images.new(name, width=size, height=size, alpha=False, is_data=True)
    try: img.colorspace_settings.name = 'Non-Color'
    except Exception: pass
    px = [0.0] * (size * size * 4)
    for i in range(size * size):
        r, g, b = rgb(i)
        o = i * 4
        px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 1.0
    img.pixels.foreach_set(px)
    img.update()
    img.filepath_raw = os.path.join(OUT, name + '.png')
    img.file_format = 'PNG'
    img.save()
    print('wrote', name + '.png')

def make_maps(name, seed, octaves, strength, rough_lo, rough_hi):
    h = height_field(seed, octaves, contrast=1.15)
    def at(x, y): return h[(y % SIZE) * SIZE + (x % SIZE)]
    def nrm(i):
        x = i % SIZE; y = i // SIZE
        dx = (at(x + 1, y) - at(x - 1, y)) * strength
        dy = (at(x, y + 1) - at(x, y - 1)) * strength
        nx, ny, nz = -dx, dy, 1.0
        inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
        nx *= inv; ny *= inv; nz *= inv
        return (nx * .5 + .5, ny * .5 + .5, nz * .5 + .5)
    def rough(i):
        v = rough_lo + (rough_hi - rough_lo) * h[i]
        return (v, v, v)
    save_image(name + '_normal', SIZE, nrm)
    save_image(name + '_rough', SIZE, rough)

# Asphalt: fine aggregate grain + tiny pitting, very subtle normal relief.
make_maps('asphalt', 101,
          [(8, .34), (16, .24), (32, .18), (64, .14), (128, .10)],
          strength=2.2, rough_lo=.78, rough_hi=1.0)
# Concrete: broader mottled patches with fine pores, medium subtle relief.
make_maps('concrete', 707,
          [(4, .32), (8, .26), (16, .20), (32, .14), (64, .08)],
          strength=1.9, rough_lo=.82, rough_hi=1.0)
