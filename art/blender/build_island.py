"""Generate the playable island miniatures and their editable Blender sources.

From the repository root run blender -b --factory-startup -P art/blender/build_island.py.
Append -- terrain_forest terrain_pasture terrain_wheat to rebuild just those tiles.
Each terrain uses one vertex-painted material. Buildings and roads add a second
material for the player's color. The Blender ground plane is XY, north is +Y.
"""
import json
import math
import random
import sys
from contextlib import contextmanager
from pathlib import Path

import bpy
from mathutils import Vector

SOURCE = Path(__file__).resolve().parent
ASSETS = SOURCE.parents[1] / "public/assets/island"
ANCHORS = json.loads((ASSETS / "anchors.json").read_text())["terrains"]
TAU = math.tau
COS = math.cos
SIN = math.sin
TINT = "player_tint"
rng = random.Random()
faces = []
parts = {}
selected = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()


def linear(hex_color):
    return tuple(((int(hex_color[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4))


def face(coords, color):
    faces.append((coords, color))


@contextmanager
def moving_part(name, pivot):
    # Keep vertices in tile space so static renderers still display the whole
    # miniature. Repeated runs with the same pivot form one moving mesh.
    first = len(faces)
    yield
    if name:
        parts.setdefault((name, pivot), []).extend(faces[first:])
        del faces[first:]


def loft(rings, paints, cap=None):
    n = len(rings[0])
    face(rings[0][::-1], paints[0])
    for lower, upper, paint in zip(rings, rings[1:], paints):
        for i in range(n):
            j = (i + 1) % n
            face([lower[i], lower[j], upper[j], upper[i]], paint)
    face(rings[-1], cap or paints[-1])


def ellipse(x, y, z, rx, ry, count=10, angle=0):
    return [(x + rx * COS(angle + TAU * i / count), y + ry * SIN(angle + TAU * i / count), z)
            for i in range(count)]


def round_piece(x, y, z, r, height, paint, upper=None, count=10, cap=None):
    end = upper if upper is not None else r
    loft([ellipse(x, y, z, r, r, count), ellipse(x, y, z + height, end, end, count)], [paint], cap)


def square(x, y, z, width, depth, angle=0):
    return [(x + dx * width * COS(angle) - dy * depth * SIN(angle),
             y + dx * width * SIN(angle) + dy * depth * COS(angle), z)
            for dx, dy in [(-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)]]


def box(x, y, z, width, depth, height, paint, angle=0, bevel=0):
    base = square(x, y, z, width, depth, angle)
    end = square(x, y, z + height, width - 2 * bevel, depth - 2 * bevel, angle)
    if bevel:
        loft([base, square(x, y, z + height - bevel, width, depth, angle), end], [paint, paint])
    else:
        loft([base, end], [paint])


def beam(start, end, radius, paint, sides=6):
    axis = Vector(end) - Vector(start)
    right = axis.orthogonal().normalized() * radius
    up = axis.normalized().cross(right)
    ring = [right * COS(i * TAU / sides) + up * SIN(i * TAU / sides) for i in range(sides)]
    loft([[tuple(Vector(p) + offset) for offset in ring] for p in (start, end)], [paint])


def mound(x, y, z, rx, ry, height, paint, top=None, count=8):
    angle = rng.random()
    rings = [ellipse(x, y, z + height * dz, rx * w, ry * w, count, angle)
             for dz, w in [(0, .78), (.46, 1), (.86, .72), (1, .34)]]
    loft(rings, [paint, paint, top or paint])


def patch(x, y, rx, ry, paint, z=.0165):
    face(ellipse(x, y, z, rx, ry, 10, rng.random()), paint)


def ground(palette):
    # Low chamfered land disk with an inset highlight and a broad road margin.
    rings = [ellipse(0, 0, z, r, r, 6, math.pi / 6)
             for z, r in [(0, .989), (.011, .989), (.016, .963), (.016, .939)]]
    loft(rings, palette[:3], palette[-1])


def tree(x, y, size, autumn=False, name=None):
    patch(x, y, .14 * size, .10 * size, "347349" if not autumn else "91ae44")
    with moving_part(name, (x, y, .016)):
        round_piece(x, y, .016, .027 * size, .22 * size, "774427", count=6)
        colors = rng.choice([("0b5344", "167658", "48a059"), ("115244", "277950", "76ad4b"),
                             ("0f5d50", "228569", "4fba77")]) if not autumn else ("937421", "bc9024", "fcba37")
        orientation = rng.random()
        for i, paint in enumerate(colors):
            lower = .10 + .105 * i
            r = (.156 - .026 * i) * size
            loft([ellipse(x, y, .016 + lower * size, r * .84, r * .84, 8, orientation),
                  ellipse(x, y, .016 + (lower + .025) * size, r, r, 8, orientation),
                  ellipse(x, y, .016 + (lower + .205) * size, .009, .009, 8, orientation)],
                 [colors[0], paint])


def rocks(x, y, r):
    for dx, dy, scale in [(0, 0, 1), (.92, -.61, .55), (-.81, -.52, .46)]:
        mound(x + r * dx, y + r * dy, .016, r * scale, .74 * r * scale, r * scale, "657873", "acb9a2", 6)


def fence(x, y, angle, length, count):
    def pos(index, h):
        t = index * length / (count - 1)
        return (x + t * COS(angle), y + t * SIN(angle), h)
    for i in range(count):
        box(*pos(i, .015), .028, .028, .125, "90512d", angle, .005)
    for z in [.061, .109]:
        beam(pos(0, z), pos(count - 1, z), .012, "edba72", 4)


def forest():
    ground(["155d48", "32945a", "98c867", "57a958"])
    patch(-.20, .47, .37, .22, "428d4a")
    patch(.43, -.19, .21, .27, "379352")
    trees = [(-.53, .31, .84), (-.31, .49, 1.05), (-.09, .62, .75),
             (-.14, .31, .82), (.16, .53, .94), (.42, .37, .70),
             (.56, .14, 1.05), (.42, -.11, .88), (.57, -.29, .67),
             (.26, -.43, .75), (-.19, -.52, .63)]
    for i, (x, y, size) in enumerate(trees):
        tree(x, y, size, name=f"pine_{i}")
    tree(-.55, -.30, .66, True, name="pine_11")
    for x, y in [(-.45, -.46), (-.36, -.49), (-.405, -.475)]:
        z = .128 if x == -.405 else .057
        beam((x - .065, y + .09, z), (x + .065, y - .09, z), .043, "784125", 8)
        beam((x + .065, y - .09, z), (x + .07, y - .097, z), .035, "efc082", 8)
    rocks(.065, -.68, .054)
    rocks(.28, .22, .036)


def sheep(index, x, y, size, facing):
    def point(dx, dy, z):
        return (x + dx * size * facing, y + dy * size, .016 + z * size)
    with moving_part(f"sheep_{index}", point(0, 0, 0)):
        for dx in [-.07, .077]:
            for dy in [-.047, .047]:
                round_piece(*point(dx, dy, 0), size * .015, .084 * size, "473427", count=5)
        mound(*point(0, 0, .044), .125 * size, .087 * size, .152 * size, "f7e9cc", "fff8e9")
        for dx in [-.06, .026]:
            mound(*point(dx, -.01, .139), .068 * size, .069 * size, .07 * size, "fff8e8", count=6)
    with moving_part(f"head_{index}", point(.074, -.015, .137)):
        mound(*point(.119, -.015, .082), .057 * size, .05 * size, .093 * size, "382e32", "695145", 7)
        for dy in [-.067, .037]:
            mound(*point(.116, dy, .13), .016 * size, .03 * size, .025 * size, "473427", count=5)


def pasture():
    ground(["628638", "9fbd47", "daea80", "a5cc55"])
    patch(-.32, .42, .29, .17, "8cbb45")
    patch(.30, .38, .27, .19, "badb62")
    fence(-.57, .32, .51, .52, 4)
    fence(.04, .62, -.52, .56, 5)
    flock = [(-.22, .35, 1.10, 1), (.31, .31, .86, -1), (-.35, -.37, 1.03, 1)]
    for i, (x, y, size, facing) in enumerate(flock):
        patch(x, y, .19 * size, .093 * size, "7ea939", .0175)
        sheep(i, x, y, size, facing)
    for x, y, s in [(-.61, .12, .95), (-.57, -.14, .82), (.53, .26, .67), (.21, -.57, .68)]:
        round_piece(x, y, .016, .026 * s, .19 * s, "784832", count=5)
        mound(x, y, .14 * s, .131 * s, .118 * s, .195 * s, "3a8344", "7fb747")
        mound(x - .073 * s, y - .047 * s, .12 * s, .085 * s, .076 * s, .12 * s, "64ab45", count=6)
    for x, y in [(-.45, .11), (.10, -.40), (.42, -.33), (.18, .48), (-.07, -.64)]:
        for i in range(4):
            dx, dy = rng.uniform(-.055, .055), rng.uniform(-.05, .05)
            round_piece(x + dx, y + dy, .016, .012, .046, "548237", .008, 5)
            round_piece(x + dx, y + dy, .059, .019, .012, rng.choice(["ffcb35", "fff8da", "f07635"]), count=5)


def wheat():
    ground(["b67120", "d98d22", "ffe690", "edac34"])
    # Golden furrows follow two orientations to read at phone scale.
    fields = [(-.435, -.193, 6, .33, -.52), (.44, .26, 5, .37, .51), (-.09, -.56, 5, .24, -.52)]
    for index, (x, y, n, length, angle) in enumerate(fields):
        for i in range(n):
            dx = (i - (n-1)/2) * .066
            cx, cy = x + dx * COS(angle), y + dx * SIN(angle)
            box(cx, cy, .015, .061, length, .031, "c77b1e", angle, .009)
            with moving_part(f"crop_{index}", (x, y, .04)):
                box(cx, cy, .04, .052, length - .018, .046, "ffda56" if i % 2 else "ffec82", angle, .016)
    x, y = -.237, .455
    round_piece(x, y, .016, .133, .32, "f7edd1", .089, 9)
    round_piece(x, y, .27, .112, .033, "83432a", count=9)
    round_piece(x, y, .301, .126, .157, "b54123", .014, 9)
    box(x, y - .123, .018, .067, .019, .115, "77412a")
    with moving_part("rotor", (x, y - .148, .3)):
        for i in range(4):
            angle = math.pi * .20 + i * math.pi / 2
            def blade(distance, offset):
                return (x + distance * COS(angle) - offset * SIN(angle), y - .148,
                        .3 + distance * SIN(angle) + offset * COS(angle))
            beam(blade(0, 0), blade(.224, 0), .012, "67442b")
            face([blade(.062, -.003), blade(.216, -.003), blade(.216, .056), blade(.062, .027)], "fff4cd")
    beam((x, y - .135, .3), (x, y - .177, .3), .028, "7f3f26", 8)
    for x, y in [(.147, .585), (.205, .482), (-.576, .189)]:
        beam((x - .078, y, .087), (x + .078, y, .087), .082, "ffda64", 10)
        for dx in [-.045, .045]:
            beam((x + dx, y, .087), (x + dx + .009, y, .087), .084, "ac5d27", 10)
    fence(-.61, -.33, -.53, .47, 4)
    tree(.60, -.072, .55, True)


def mountain(x, y, radius, height, snow):
    count = 9
    theta = rng.random()
    start = [(rng.uniform(.78, 1.1), theta + TAU * i / count) for i in range(count)]
    def ring(progress, width, variation):
        return [(x + radius * (width * r * COS(a) - .14 * progress),
                 y + radius * (width * r * SIN(a) + .13 * progress),
                 .016 + height * (progress + rng.uniform(-variation, variation))) for r, a in start]
    foot, middle, high = ring(0, 1, 0), ring(.36, .76, .07), ring(.68, .45, .11)
    peak = (x - .14 * radius, y + .13 * radius, .016 + height)
    for i in range(count):
        j = (i + 1) % count
        for lower, upper, paint in [(foot, middle, "435779"), (middle, high, "7e96b1")]:
            face([lower[i], lower[j], upper[j]], paint)
            face([lower[i], upper[j], upper[i]], paint)
        face([high[i], high[j], peak], "f5fbff" if snow else "adbfc7")


def ore():
    ground(["465471", "627791", "b1bfd0", "8295ae"])
    for x, y, size, height in [(-.43, .37, .24, .37), (-.17, .49, .297, .71),
                                 (.21, .441, .263, .49), (.489, .24, .215, .32),
                                 (.46, -.20, .21, .316), (-.38, -.414, .17, .19)]:
        mountain(x, y, size, height, height > .34)
    for x, y in [(-.59, -.229), (.231, -.448), (.042, -.606), (-.11, -.51)]:
        rocks(x, y, .072)
    for x, y in [(-.61, .19), (.591, -.032), (.35, -.401)]:
        tree(x, y, .42)
    for i in range(3):
        x, y, h = [(-.20, -.37, .106), (-.148, -.34, .132), (-.11, -.39, .07)][i]
        round_piece(x, y, .016, .033, h, "42a9cf", count=5)
        round_piece(x, y, .016 + h, .033, .036, "abfadd", .002, 5)


def clay():
    ground(["a94528", "d26a38", "ffc182", "df7142"])
    for x, y, rx, ry, h in [(-.36, .411, .25, .16, .21), (-.125, .511, .196, .176, .32),
                              (.188, .479, .185, .162, .216), (.468, .322, .155, .14, .323)]:
        levels = [(0, 1), (.33, .89), (.4, .82), (.69, .82), (.75, .77), (1, .66)]
        loft([ellipse(x, y, .016 + h * p, rx * s, ry * s, 8, .23) for p, s in levels],
             ["8e342b", "ef915a", "bd4225", "fff0ae", "b45234"], "f39658")
    for x, y in [(.29, -.34), (-.196, -.54)]:
        for i in range(3):
            for j in range(3 - i):
                box(x + (j - 1 + i / 2) * .112, y, .017 + i * .06, .109, .151, .059,
                    ["aa3824", "f2a074", "da4726"][(i+j)%3], bevel=.007)
    for x, y, size in [(.58, -.095, .5), (-.583, .126, .41), (.041, .695, .32)]:
        tree(x, y, size, True)
    for x, y in [(-.535, -.04), (.131, -.594), (.555, -.303)]:
        mound(x, y, .016, .073, .048, .056, "a94326", "f59b53", 6)


def desert():
    ground(["bb8548", "e6b35c", "ffe7ab", "f4ce81"])
    for x, y, w, d in [(-.28, .466, .31, .13), (.05, .667, .188, .107),
                        (-.344, -.44, .26, .112), (-.10, -.601, .201, .092)]:
        loft([ellipse(x, y, .016, w, d, 9), ellipse(x + .031, y + .029, .144, w * .45, .014, 9)], ["e5ac51"], "ffdc81")
    patch(.399, .223, .248, .151, "ffebb0")
    patch(.399, .223, .215, .12, "29958f", .0173)
    patch(.405, .221, .179, .09, "42c8b8", .0178)
    for x, y, h in [(.28, .392, .436), (.536, .325, .325), (-.52, -.16, .237)]:
        beam((x, y, .016), (x - .052, y, h), .026, "a36636", 7)
        for i in range(7):
            angle = i * TAU / 7
            def leaf(distance, side, z):
                return (x - .052 + distance * COS(angle) - side * SIN(angle),
                        y + distance * SIN(angle) + side * COS(angle), h + z)
            a, b, c, d = leaf(0, 0, 0), leaf(.079, -.043, .04), leaf(.178, 0, -.022), leaf(.079, .043, .04)
            face([a, b, d], "609a42")
            face([b, c, d], "28885a")
    for x, y in [(.028, -.39), (-.619, .14), (.536, -.056)]:
        rocks(x, y, .049)


def house(x, y, base, width, depth, height):
    z = base + height
    box(x, y, base, width, depth, height, "fff0c5", bevel=.006)
    box(x, y, z - .012, width + .026, depth + .026, .02, "67362b")
    loft([square(x, y, z, width + .032, depth + .032),
          square(x, y, z + width * .337, width * .71, .018)], [TINT])
    box(x, y, z + width * .33, width * .84, .024, .014, TINT, bevel=.004)
    for dx in [-.395, .395]:
        box(x + width * dx, y - depth * .51, base, .012, .014, height, "764327")
        box(x + width * dx * .59, y - depth * .52, base + height * .41, width * .126, .013, height * .32, "254458")
    box(x, y - depth * .52, base, width * .172, .016, height * .619, "70381f")
    box(x - width * .29, y + depth * .12, z + .009, .032, .034, width * .41, "b25e3b")
    box(x - width * .29, y + depth * .12, z + width * .42, .042, .044, .011, "794536")


def village():
    round_piece(0, 0, 0, .179, .031, TINT, .171, 10)
    house(.005, .019, .03, .235, .166, .128)
    for x in [-.118, -.089]:
        mound(x, -.081, .026, .034, .032, .069, "397739", "76ab3d", 6)
    for i in range(3):
        box(.088 + .024 * i, -.088, .027, .018, .02, .061, "cd9a58", bevel=.004)


def city():
    round_piece(0, 0, 0, .222, .029, TINT, .219, 12)
    house(-.037, .051, .028, .193, .145, .16)
    box(.098, .063, .025, .107, .103, .212, "fff1be", bevel=.012)
    loft([square(.098, .063, .232, .141, .133), square(.098, .063, .335, .012, .012)], [TINT])
    box(.098, .008, .15, .027, .016, .048, "2b3a4c")
    # Crenellated limestone curtain walls with a recessed front gate.
    for x in [-.073, .073]:
        box(x, -.111, .029, .087, .042, .089, "e0c49a", bevel=.006)
        for dx in [-.031, .003, .036]:
            box(x + dx, -.111, .118, .018, .037, .023, "fff0c5")
    box(0, -.105, .027, .07, .021, .071, "633d31")
    box(0, -.11, .097, .079, .044, .025, "e2c488")
    for x in [-.133, .133]:
        box(x, -.026, .025, .031, .149, .081, "ddbd93")
        round_piece(x, -.097, .022, .049, .124, "ffe5b3", count=8)
        round_piece(x, -.097, .14, .059, .078, TINT, .004, 8)
        box(x, -.145, .084, .014, .012, .032, "5b3d30")


def road():
    box(0, 0, .004, .831, .128, .043, "6d4430", bevel=.009)
    for y in [-.055, .055]:
        box(0, y, .038, .834, .038, .049, TINT, bevel=.009)
    for i in range(11):
        x = (i - 5) * .074
        box(x, 0, .039, .071, .087, .037, "f3bc78" if i % 3 == 0 else "e4ab6c", bevel=.006)
    for x in [-.374, .374]:
        box(x, 0, .035, .073, .146, .07, TINT, bevel=.011)
        round_piece(x, 0, .105, .015, .005, "f6d181", count=6)


def shore_edge():
    # The renderer joins the beach around the map. This relief sits above the sand.
    for x, y, width, height in [(.935, .247, .063, .087), (.972, .17, .041, .063),
                                 (.925, .124, .026, .052), (1.011, -.306, .038, .06)]:
        mound(x, y, .014, width, width * .83, height, "8a6e58", "e8c382", 6)


def painted_mesh(name, surfaces):
    vertices, polygons = [], []
    for coords, _ in surfaces:
        first = len(vertices)
        vertices.extend(coords)
        polygons.append(tuple(range(first, len(vertices))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], polygons)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    paint = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="CORNER")
    for label in ["island_paint", TINT]:
        if label == TINT and not any(ink == TINT for _, ink in surfaces):
            continue
        if label in bpy.data.materials:
            mesh.materials.append(bpy.data.materials[label])
            continue
        material = bpy.data.materials.new(label)
        material.use_nodes = True
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Roughness"].default_value = .76 if label != TINT else .42
        if label != TINT:
            node = material.node_tree.nodes.new("ShaderNodeVertexColor")
            node.layer_name = "Pigment"
            material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
        else:
            shader.inputs["Base Color"].default_value = (*linear("c63421"), 1)
        mesh.materials.append(material)
    for poly, (_, ink) in zip(mesh.polygons, surfaces):
        poly.material_index = int(ink == TINT)
        value = (1, 1, 1, 1) if ink == TINT else (*linear(ink), 1)
        for index in poly.loop_indices:
            paint.data[index].color = value
    obj.select_set(True)
    return obj


def export(name, anchors):
    obj = painted_mesh(name, faces)
    for (label, (x, y, z)), surfaces in parts.items():
        # glTF transforms geometry to Y-up, but leaves extras untouched.
        painted_mesh(label, surfaces)["pivot"] = [x, z, -y]
    for label, (x, y, z) in anchors.items():
        empty = bpy.data.objects.new(label, None)
        bpy.context.collection.objects.link(empty)
        empty.location = (x, -z, y)
        empty.empty_display_size = .05
    bpy.context.view_layer.objects.active = obj
    # Weld vertices while retaining per-face painted colors and hard normals.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=.00001)
    bpy.ops.object.mode_set(mode="OBJECT")
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_distance = 3.2 if name.startswith("terrain") else 1.3
            area.spaces.active.shading.color_type = "VERTEX"
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / (name + ".blend")), compress=True)
    bpy.ops.export_scene.gltf(filepath=str(ASSETS / "glb" / (name + ".glb")),
                              export_format="GLB", export_animations=False, export_vertex_color="ACTIVE",
                              export_all_vertex_colors=False, export_yup=True, export_extras=True)


def build(name, make, anchors):
    if selected and name not in selected:
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    faces.clear()
    parts.clear()
    rng.seed(name)
    make()
    export(name, anchors)


for resource, make in [("wood", forest), ("grain", wheat), ("wool", pasture),
                       ("brick", clay), ("ore", ore), ("desert", desert)]:
    build("terrain_" + make.__name__, make, ANCHORS[resource])
build("city", city, {"seat_badge": (.112, .322, -.069)})
build("village", village, {"seat_badge": (0, .261, -.02)})
build("road", road, {})
build("shore_edge", shore_edge, {
    "sea_forward": (1.1660254, 0, 0), "shore_edge_a": (.8660254, 0, .5), "shore_edge_b": (.8660254, 0, -.5),
})
