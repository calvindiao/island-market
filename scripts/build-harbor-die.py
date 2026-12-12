"""Rebuild the unit-size Harbor die with Blender in background mode.

blender -b -t 4 -P scripts/build-harbor-die.py
"""

from math import atan2, cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
RADIUS = 0.14
FLAT = 0.5 - RADIUS
SPACING = 2 * FLAT / 3
QUADRANT = 8
SEGMENTS = 4 * QUADRANT
PORCELAIN, ENAMEL, BRASS = range(3)


def finish(name, color, roughness, metal=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    material.diffuse_color = (*color, 1)
    return material


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
materials = [
    finish("porcelain", (0.94, 0.822, 0.607), 0.255),
    finish("enamel", (0.005, 0.023, 0.048), 0.215),
    finish("brass", (0.94, 0.495, 0.141), 0.26, 0.76),
]
vertices, normals, polygons, indices = [], [], [], []
shared = {}


def vertex(position, normal):
    key = tuple(round(t, 6) for t in position)
    if key not in shared:
        shared[key] = len(vertices)
        vertices.append(tuple(position))
        normals.append(tuple(normal.normalized()))
    return shared[key]


def surface(ids, material=PORCELAIN):
    polygons.append(ids)
    indices.append(material)


def bridge(inner, outer, material):
    for i in range(len(inner)):
        surface((inner[i - 1], outer[i - 1], outer[i], inner[i]), material)


def cell_border():
    # Subdivide the square so the rounded shoulder can share every perimeter vertex.
    for corner in range(4):
        for i in range(QUADRANT):
            t = 2 * i / QUADRANT - 1
            yield ((1, t), (-t, 1), (-1, -t), (t, -1))[corner]


def recess(origin, u, v, n, border, size):
    # Cross-section from the enamel bowl through a rolled brass lip to the glaze.
    # The slope is the change in depth per radius unit, for continuous reflections.
    profile = [
        (0.040, -0.0255, 0.34, ENAMEL),
        (0.061, -0.016, 0.65, ENAMEL),
        (0.071, -0.007, 1.13, ENAMEL),
        (0.074, -0.003, 1.30, BRASS),
        (0.077, -0.0006, 0.25, BRASS),
        (0.080, -0.0009, -0.44, BRASS),
        (0.082, -0.0014, 0.20, PORCELAIN),
        (0.087, 0, 0, PORCELAIN),
    ]
    hub = vertex(origin - n * 0.032 * size, n)
    inner = [hub] * SEGMENTS
    for radius, height, slope, material in profile:
        outer = []
        for i in range(SEGMENTS):
            angle = 2 * pi * i / SEGMENTS - pi / 4
            radial = u * cos(angle) + v * sin(angle)
            outer.append(vertex(origin + (radial * radius + n * height) * size, n - radial * slope))
        if inner[0] == hub:
            for i in range(SEGMENTS):
                surface((hub, outer[i - 1], outer[i]), material)
        else:
            bridge(inner, outer, material)
        inner = outer
    bridge(inner, border, PORCELAIN)


def compass(origin, u, v, n):
    # Split-facet laid brass, just proud of the flat glaze, surrounding the ace.
    def point(angle, radius, offset):
        radial = u * cos(angle) + v * sin(angle)
        return vertex(origin + radial * radius + n * offset, n)

    for i in range(8):
        angle = i * pi / 4
        length = 0.285 if i % 2 == 0 else 0.196
        left = point(angle - 0.255, 0.125, 0.00025)
        right = point(angle + 0.255, 0.125, 0.00025)
        tip = point(angle, length, 0.00025)
        base = point(angle, 0.111, 0.00025)
        ridge = point(angle, 0.145, 0.003)
        for a, b in ((left, tip), (tip, right), (right, base), (base, left)):
            surface((a, b, ridge), BRASS)
    for i in range(32):
        if i % 4 == 0:
            continue
        angle = i * pi / 16
        start = 0.217 if i % 2 else 0.207
        surface((point(angle - 0.012, start, 0.0003), point(angle - 0.012, 0.228, 0.0003),
                 point(angle + 0.012, 0.228, 0.0003), point(angle + 0.012, start, 0.0003)), BRASS)


def face(u, v, pips):
    n = u.cross(v)
    center = n * 0.5
    for x in (-1, 0, 1):
        for y in (-1, 0, 1):
            origin = center + (u * x + v * y) * SPACING
            border = [vertex(origin + (u * a + v * b) * (SPACING / 2), n) for a, b in cell_border()]
            if (x, y) in pips:
                recess(origin, u, v, n, border, 1.19 if len(pips) == 1 else 1)
            else:
                surface(border)
    if len(pips) == 1:
        compass(center, u, v, n)

    # Project a narrow grid around the perimeter onto a rounded box. Neighboring
    # faces meet on the 45-degree line, including the spherical corner patches.
    edge = [FLAT + RADIUS * i / 5 for i in range(1, 6)]
    middle = [FLAT * (2 * i / (3 * QUADRANT) - 1) for i in range(3 * QUADRANT + 1)]
    steps = [-x for x in reversed(edge)] + middle + edge

    def shell(x, y):
        p = center + u * x + v * y
        core = Vector(max(-FLAT, min(t, FLAT)) for t in p)
        normal = (p - core).normalized()
        return vertex(core + normal * RADIUS, normal)

    for x0, x1 in zip(steps, steps[1:]):
        for y0, y1 in zip(steps, steps[1:]):
            if max(abs(x0), abs(x1), abs(y0), abs(y1)) <= FLAT:
                continue
            surface((shell(x0, y0), shell(x1, y0), shell(x1, y1), shell(x0, y1)))


# Blender (x, y, z) becomes (x, z, -y) in glTF.
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
diagonal = [(-1, -1), (1, 1)]
corners = diagonal + [(-1, 1), (1, -1)]
face(X, Y, [(0, 0)])
face(Y, Z, diagonal)
face(X, Z, diagonal + [(0, 0)])
face(-X, Z, corners)
face(-Y, Z, corners + [(0, 0)])
face(X, -Y, corners + [(-1, 0), (1, 0)])

mesh = bpy.data.meshes.new("Rounded porcelain with recessed enamel")
mesh.from_pydata(vertices, [], polygons)
for material in materials:
    mesh.materials.append(material)
for polygon, index in zip(mesh.polygons, indices):
    polygon.material_index = index
    polygon.use_smooth = True
mesh.normals_split_custom_set_from_vertices(normals)
mesh.update()
die = bpy.data.objects.new("Harbor die", mesh)
bpy.context.collection.objects.link(die)
bpy.context.view_layer.objects.active = die
die.select_set(True)

bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/harbor_die.blend"), compress=True)
bpy.ops.export_scene.gltf(
    filepath=str(ROOT / "public/assets/island/glb/harbor_die.glb"),
    export_format="GLB", export_yup=True, export_animations=False, export_texcoords=False,
)
