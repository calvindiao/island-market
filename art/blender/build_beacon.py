"""Render four transparent lighthouse miniatures with Blender 5.3.

From the repo root: blender -b --factory-startup -P art/blender/build_beacon.py
Append -- 3 to rebuild only the lit tower. All stages use the same camera and
the same coastline, so construction can be animated by switching sprites.
"""
from functools import lru_cache
from math import cos, pi, radians, sin, tau
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector

DEST = Path(__file__).resolve().parents[2] / "public/assets/island/beacon"
CREAM, RED, NAVY, GOLD = "FFF1CE", "DF3629", "13334A", "FFB63E"
STONE, SAND, WOOD = "69787B", "DDA061", "8B4224"
TILT = radians(21)
RIGHT = Vector((1, 0, 0))
UP = Vector((0, sin(TILT), cos(TILT)))
EYE = Vector((0, -cos(TILT), sin(TILT)))


def linear(hex_color):
    return tuple(((int(hex_color[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4))


@lru_cache(None)
def paint(color, glow=0, alpha=1):
    mat = bpy.data.materials.new(color)
    if mat.node_tree is None:
        mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    rgba = (*linear(color), 1)
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Roughness"].default_value = .64
    shader.inputs["Emission Color"].default_value = rgba
    shader.inputs["Emission Strength"].default_value = glow
    shader.inputs["Alpha"].default_value = alpha
    return mat


def finish(obj, color, bevel=0):
    obj.data.materials.append(paint(color) if isinstance(color, str) else color)
    if bevel:
        mod = obj.modifiers.new("Sunlit edges", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.harden_normals = True
    return obj


def drum(x, y, z, r, h, color, end=None, n=16, bevel=.012):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if end is None else end,
                                    depth=h, location=(x, y, z + h / 2), rotation=(0, 0, pi/n))
    return finish(bpy.context.object, color, bevel)


def box(x, y, z, w, d, h, color, a=0, bevel=.012):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=(0, 0, a))
    obj = bpy.context.object
    for vert in obj.data.vertices:
        vert.co.x *= w
        vert.co.y *= d
        vert.co.z *= h
    return finish(obj, color, bevel)


def pebble(x, y, z, r, color, stretch=1):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, y, z))
    obj = finish(bpy.context.object, color)
    obj.scale.z = stretch
    obj.rotation_euler.z = x * 6


def beam(start, end, r, color):
    span = Vector(end) - Vector(start)
    center = (Vector(start) + Vector(end)) * .5
    rod = drum(0, 0, 0, r, span.length, color, n=8, bevel=0)
    rod.rotation_euler = span.to_track_quat("Z", "Y").to_euler()
    rod.location = center


def face(points, material):
    mesh = bpy.data.meshes.new("Silhouette")
    mesh.from_pydata(points, [], [list(range(len(points)))])
    obj = bpy.data.objects.new("Silhouette", mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj, material)
    obj.visible_shadow = False


def island():
    rng = random.Random(32)
    # Three shallow tidal shelves break the profile into blue, ochre and grass.
    drum(0, 0, -.05, 1.86, .13, paint("2BC8C0", .32), 1.94)
    drum(0, 0, .07, 1.96, .08, paint("CCFBEA", .23), 1.91)
    drum(0, 0, .14, 1.82, .20, SAND, 1.7)
    drum(0, 0, .33, 1.68, .26, STONE, 1.52)
    for i in range(20):
        a = i * tau / 20
        if abs(a - 1.5*pi) < .41:
            continue
        r = rng.uniform(.27, .44)
        x, y = 1.52*cos(a), 1.52*sin(a)
        pebble(x, y, .33, r, rng.choice(["587380", "70878B", "819198", "9CA591"]), .94)
        pebble(x*1.21, y*1.21, .15, r*.41, rng.choice([SAND, STONE, "ECE7BE"]))
    drum(0, 0, .53, 1.65, .10, "689845", 1.61)
    drum(0, 0, .63, 1.61, .08, "A9D353", 1.54)
    for x, y, h in [(-1.25, .32, 1.21), (-1.41, -.39, .76), (.97, .63, 1.45), (1.34, .08, .95)]:
        drum(x, y, .65, h*.063, .34*h, WOOD, n=7)
        for layer, color in enumerate(["07604F", "128561", "57BB58"]):
            drum(x, y, .69 + (.17 + layer*.184)*h, (.295 - layer*.043)*h,
                 .458*h, color, .009, 7)
    for i in range(26):
        a = rng.uniform(-3.1, -.29)
        x, y = 1.28*cos(a), 1.28*sin(a)
        if abs(x) > .63:
            r = rng.uniform(.10, .24)
            pebble(x, y, .72, r, rng.choice(["40883B", "6EB044", "277D4A"]))
            if i % 2:
                pebble(x, y-.055, .72+r, .056, rng.choice([GOLD, CREAM, "FF8157"]))
    # Stairs descend from the door to the two bollards at the water line.
    for i in range(8):
        box(0, -.85-i*.155, .77-i*.077, .72, .173, .096,
            "FBE1AB" if i < 5 else SAND)
    for side in (-1, 1):
        for i in range(2):
            y = -1.53 - .37*i
            drum(side*.397, y, .115, .076, .56-.19*i, WOOD, n=8)
            drum(side*.397, y, .571-.19*i, .08, .061, CREAM, n=8)
    drum(0, 0, .71, .92, .13, "9B7461")
    drum(0, 0, .84, .93, .09, CREAM)


def construction(z, r):
    for i in range(5):
        x = (i-2)*r*.35
        box(x, 0, z, .31*r, 2*((.91*r)**2-x*x)**.5, .068, SAND)
    drum(-.14, .08, z, .035, 1.02, WOOD)
    pebble(-.14, .08, z+1.04, .075, GOLD)
    # A swallowtail pennant marks the worksite before the lantern is installed.
    face([(-.14, .08, z+.95), (.65, .13, z+.90), (.43, .05, z+.67),
          (.63, .13, z+.48), (-.14, .08, z+.52)], paint(RED, .35))
    for i in range(3):
        box(-.34, -.14, z+.07+.085*i, .19, .55, .086, WOOD, .03*i)


def tower():
    drum(0, 0, .91, .76, .61, CREAM, .674)
    drum(0, 0, .925, .79, .105, RED, .777)
    drum(0, 0, 1.52, .674, .40, RED, .615)
    box(0, -.714, .93, .38, .11, .47, NAVY, bevel=.029)
    box(0, -.777, .935, .285, .038, .40, "AC572B")
    box(0, -.741, 1.375, .48, .21, .073, RED)
    pebble(.085, -.8, 1.10, .039, GOLD)
    for a in (-1.02, 1.02):
        x, y = sin(a), -cos(a)
        box(.701*x, .701*y, 1.124, .17, .064, .266, NAVY, a)
        box(.739*x, .739*y, 1.169, .107, .027, .169, GOLD, a)


def lantern(lit):
    drum(0, 0, 1.92, .615, .435, CREAM, .55)
    drum(0, 0, 2.355, .55, .40, RED, .496)
    box(0, -.561, 2.0, .19, .07, .282, NAVY)
    box(0, -.603, 2.045, .112, .027, .19, GOLD)
    drum(0, 0, 2.742, .52, .125, NAVY, .735)
    drum(0, 0, 2.855, .744, .102, GOLD)
    drum(0, 0, 2.942, .72, .065, NAVY)
    drum(0, 0, 3, .48, .117, CREAM, n=10)
    glass = paint("FFB52D", 2.2) if lit else paint("18536B")
    drum(0, 0, 3.107, .46, .53, glass, n=10)
    for i in range(10):
        a = tau*(i+.5)/10
        x, y = sin(a), -cos(a)
        drum(.466*x, .466*y, 3.10, .031, .56, "8D541F" if lit else NAVY, n=6)
        drum(.682*x, .682*y, 2.997, .021, .237, NAVY, n=6)
        b = a + tau/10
        beam((.682*x, .682*y, 3.23), (.682*sin(b), -.682*cos(b), 3.23), .022, NAVY)
    drum(0, 0, 3.623, .617, .084, NAVY)
    drum(0, 0, 3.685, .639, .296, RED, .095, 12)
    drum(0, 0, 3.957, .082, .133, GOLD)
    pebble(0, 0, 4.096, .088, GOLD)
    if lit:
        shine()


def shine():
    origin = Vector((0, 0, 3.364)) + EYE*.04
    for side in [-1, 1]:
        for width, opacity in [(.45, .31), (.287, .53), (.092, .94)]:
            face([origin + side*x*RIGHT + z*width*UP for x, z in
                  [(.4, -.23), (1.84, -1), (1.76, .01), (1.84, 1), (.4, .23)]],
                 paint("FFAD20", 1.16, opacity))
        for x, z, r in [(1.30, .53, .144), (1.03, -.418, .112), (1.858, -.528, .066)]:
            center = origin + side*x*RIGHT + z*UP
            face([center + r*(.29 if j % 2 else 1)*(RIGHT*cos(j*pi/4)+1.35*UP*sin(j*pi/4))
                  for j in range(8)], paint("FFD966", 1.07))
    # A camera-facing halo carries the glow in the alpha channel as well,
    # preserving the light on a navy table and on a light results banner.
    halo = paint("FFAA32", 1.2)
    tree = halo.node_tree
    pos = tree.nodes.new("ShaderNodeNewGeometry")
    distance = tree.nodes.new("ShaderNodeVectorMath")
    center = origin + EYE*.72
    distance.operation = "DISTANCE"
    distance.inputs[1].default_value = center
    tree.links.new(pos.outputs["Position"], distance.inputs[0])
    falloff = tree.nodes.new("ShaderNodeMapRange")
    falloff.interpolation_type = "SMOOTHSTEP"
    for name, value in [("From Min", .18), ("From Max", .92), ("To Min", .43), ("To Max", 0)]:
        falloff.inputs[name].default_value = value
    tree.links.new(distance.outputs["Value"], falloff.inputs[0])
    tree.links.new(falloff.outputs[0], tree.nodes["Principled BSDF"].inputs["Alpha"])
    face([center + x*RIGHT + y*UP for x, y in [(-1, -1), (1, -1), (1, 1), (-1, 1)]], halo)
    bpy.ops.object.light_add(type="POINT", location=(0, -.65, 3.27))
    light = bpy.context.object.data
    light.energy = 16
    light.color = (1, .52, .052)
    light.shadow_soft_size = .38


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 56
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 94
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Sea spray")
    scene.world.color = (.57, .66, .77)
    target = Vector((0, 0, 1.706))
    bpy.ops.object.camera_add(location=target + EYE*10)
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 4.85
    scene.camera.rotation_euler = (-EYE).to_track_quat("-Z", "Y").to_euler()
    for location, energy, color in [((-4, -5, 8), 790, (1, .86, .68)), ((3, 2, 6), 510, (1, .95, .8))]:
        bpy.ops.object.light_add(type="AREA", location=location)
        obj = bpy.context.object
        obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()
        obj.data.energy = energy
        obj.data.color = color
        obj.data.size = 4
    return scene


def render(stage):
    scene = setup()
    paint.cache_clear()
    island()
    if stage >= 1:
        tower()
    if stage < 2:
        construction(1.92 if stage else .93, .615 if stage else .86)
    else:
        lantern(stage == 3)
    if stage == 3:
        scene.cycles.samples = 128
    scene.render.filepath = str(DEST / f"{stage}.webp")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    stages = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["0", "1", "2", "3"]
    if not stages or set(stages) - {"0", "1", "2", "3"}:
        raise ValueError("Specify one or more stages from 0 to 3.")
    DEST.mkdir(parents=True, exist_ok=True)
    for stage in stages:
        render(int(stage))
