"""Looping painted water, wind and sunlight details for the garden shot."""

import math
import random

SHOT_FRAMES = 360
WATER_Y = 9.78
WATER_X = -4.70


def cycle_fraction(frame, phase, period):
    return ((frame - 1 + phase) % period) / period


def fall_sample(frame, phase, period, x, top, bottom):
    """Return the horizontal position, height and taper of a falling glint."""
    t = cycle_fraction(frame, phase, period)
    return x + 0.018 * math.sin(t * math.tau), top + (bottom - top) * t, math.sin(math.pi * t)


def wind_sample(frame, phase, origin):
    """A closed, gentle wind path over the shot's 360 frames."""
    t = math.tau * ((frame - 1) / SHOT_FRAMES + phase)
    x, y, z = origin
    return x + 0.24 * math.sin(t), y + 0.18 * math.sin(t * 2), z + 0.15 * math.cos(t)


def ripple_sample(frame, phase, period):
    """Return ripple radius and visibility over one expanding wave."""
    t = cycle_fraction(frame, phase, period)
    return 0.15 + 0.85 * t, math.sin(math.pi * t)


def flat_material(name, color, opacity):
    import bpy

    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    light = nodes.new("ShaderNodeEmission")
    light.inputs["Color"].default_value = (*color, 1)
    clear = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    mix.name = "Visibility"
    mix.inputs[0].default_value = opacity
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(light.outputs[0], mix.inputs[2])
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(mix.outputs[0], output.inputs["Surface"])
    return material


def mesh_object(collection, name, vertices, faces, materials):
    import bpy

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    for material in materials:
        mesh.materials.append(material)
    obj.visible_shadow = False
    obj.visible_diffuse = False
    obj.visible_glossy = False
    return obj


def linear_keys(owner):
    """Use the Blender 5 layered action API for predictable interpolation."""
    action = owner.animation_data.action
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for curve in bag.fcurves:
                    for key in curve.keyframe_points:
                        key.interpolation = "LINEAR"


def animation_frames(phase, period):
    """Include both sides of a cyclic reset so it is invisible between samples."""
    frames = set(range(1, SHOT_FRAMES + 2, 6)) | {1, SHOT_FRAMES + 1}
    for frame in range(1, SHOT_FRAMES + 2):
        if cycle_fraction(frame, phase, period) == 0:
            frames.add(frame)
            if frame > 1:
                frames.add(frame - 1)
    return sorted(frames)


def key_transform(obj, frame, position, scale, rotation=None):
    obj.location = position
    obj.scale = scale
    obj.keyframe_insert(data_path="location", frame=frame)
    obj.keyframe_insert(data_path="scale", frame=frame)
    if rotation is not None:
        obj.rotation_euler = rotation
        obj.keyframe_insert(data_path="rotation_euler", frame=frame)


def build_falls(collection, rng, water, glint):
    shape = [(-0.012, 0, 0), (-0.027, 0, 0.13), (0, 0, 0.29),
             (0.022, 0, 0.13), (0.008, 0, -0.20)]
    # Two short cascades follow the painted sluice and its lower spillway.
    for tier, (top, bottom) in enumerate(((3.11, 1.84), (1.64, 0.62))):
        for index in range(7 if tier == 0 else 5):
            x = WATER_X + rng.uniform(-0.47, 0.47)
            phase = rng.randrange(60)
            period = 60 if tier == 0 else 45
            obj = mesh_object(collection, f"Water glint {tier + 1}.{index + 1}", shape,
                              [(0, 1, 2, 3, 4)], [water if index % 3 else glint])
            size = rng.uniform(0.65, 1.1)
            for frame in animation_frames(phase, period):
                sx, z, taper = fall_sample(frame, phase, period, x, top, bottom)
                s = max(0.001, taper * size)
                key_transform(obj, frame, (sx, WATER_Y - index * 0.002, z), (s, s, s))
            linear_keys(obj)


def ring_geometry():
    vertices, faces = [], []
    for i in range(48):
        angle = math.tau * i / 48
        for radius in (0.95, 1):
            vertices.append((0.84 * radius * math.cos(angle), 0.37 * radius * math.sin(angle), 0))
    for i in range(48):
        a, b = i * 2, ((i + 1) % 48) * 2
        faces.append((a, a + 1, b + 1, b))
    return vertices, faces


def build_ripples(collection, material):
    vertices, faces = ring_geometry()
    for index, phase in enumerate((0, 30, 60)):
        obj = mesh_object(collection, f"Pool ripple {index + 1}", vertices, faces, [material])
        # Independent material visibility allows each wave to fade as it expands.
        mat = material.copy()
        obj.data.materials[0] = mat
        visibility = mat.node_tree.nodes["Visibility"].inputs[0]
        for frame in animation_frames(phase, 90):
            radius, opacity = ripple_sample(frame, phase, 90)
            key_transform(obj, frame, (WATER_X, 9.55, 0.43 + index * 0.002), (radius, radius, 1))
            visibility.default_value = opacity * 0.5
            visibility.keyframe_insert(data_path="default_value", frame=frame)
        linear_keys(obj)
        linear_keys(mat.node_tree)


def build_splashes(collection, rng, material):
    vertices = [(0, 0, 0.035), (0.018, 0, 0), (0, 0.018, 0),
                (-0.018, 0, 0), (0, -0.018, 0), (0, 0, -0.035)]
    faces = [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1),
             (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4)]
    for index in range(9):
        obj = mesh_object(collection, f"Spray bead {index + 1}", vertices, faces, [material])
        x = WATER_X + rng.uniform(-0.38, 0.38)
        dx = rng.uniform(-0.32, 0.32)
        height = rng.uniform(0.12, 0.35)
        phase, period = rng.randrange(45), 45
        base = 1.84 if index % 2 else 0.62
        for frame in animation_frames(phase, period):
            t = cycle_fraction(frame, phase, period)
            s = max(0.001, math.sin(math.pi * t))
            key_transform(obj, frame, (x + dx * t, 9.68, base + 4 * height * t * (1 - t)),
                          (s, s, s))
        linear_keys(obj)


def build_wind(collection, rng, leaf, leaf_light, pollen):
    vertices = [(-0.15, 0, 0), (-0.03, -0.022, 0.068), (0.16, 0, 0),
                (0.01, -0.022, -0.056), (0, -0.035, 0)]
    faces = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]
    # Near leaves stay at the outside edges of the composition.
    positions = [(-7.3, -5, 3.0), (-7.0, -4.5, 5.0), (6.9, -5, 3.4),
                 (7.2, -4, 5.3), (-8.7, 14, 5.8), (-1.4, 15, 6.1)]
    for index, origin in enumerate(positions):
        obj = mesh_object(collection, f"Wind leaf {index + 1}", vertices, faces, [leaf, leaf_light])
        for poly in obj.data.polygons:
            poly.material_index = poly.index % 2
        phase = rng.random()
        for frame in range(1, SHOT_FRAMES + 2, 12):
            t = math.tau * ((frame - 1) / SHOT_FRAMES + phase)
            key_transform(obj, frame, wind_sample(frame, phase, origin), (1, 1, 1),
                          (0.15 * math.sin(t), 0.7 * math.sin(t), 0.2 * math.cos(t)))
        linear_keys(obj)
    dot_vertices = [(0.025, 0, 0), (0, 0, 0.035), (-0.025, 0, 0), (0, 0, -0.035)]
    for index in range(16):
        obj = mesh_object(collection, f"Sunlit pollen {index + 1}", dot_vertices, [(0, 1, 2, 3)], [pollen])
        origin = (rng.uniform(-11, 1), rng.uniform(12, 22), rng.uniform(2, 8))
        phase = rng.random()
        for frame in range(1, SHOT_FRAMES + 2, 12):
            t = math.tau * ((frame - 1) / SHOT_FRAMES + phase)
            s = 0.65 + 0.25 * math.sin(t * 2)
            key_transform(obj, frame, wind_sample(frame, phase, origin), (s, s, s))
        linear_keys(obj)


def build_sun_glints(collection, material):
    # Narrow, low-opacity slivers sit behind the landmark, away from the fight.
    for index, x in enumerate((-13.0, -11.8, -10.9)):
        vertices = [(x, 18, 9), (x + 0.12, 18, 9),
                    (x + 1.8, 18, 3.3), (x + 1.65, 18, 3.5)]
        mesh_object(collection, f"Warm slant {index + 1}", vertices, [(0, 1, 2, 3)], [material])


def build_effects(scene, root):
    """Build self-contained keyed effects. No frame handlers or external files."""
    import bpy

    collection = bpy.data.collections.new("Garden atmosphere")
    scene.collection.children.link(collection)
    rng = random.Random(1047)
    water = flat_material("Water silk", (0.26, 0.73, 0.69), 0.58)
    glint = flat_material("Water glints", (0.73, 0.95, 0.83), 0.53)
    ripple = flat_material("Pool silver", (0.47, 0.87, 0.78), 0.5)
    leaf = flat_material("Wind leaf shade", (0.20, 0.35, 0.075), 1)
    leaf_light = flat_material("Wind leaf sun", (0.53, 0.53, 0.13), 1)
    pollen = flat_material("Golden pollen", (0.95, 0.64, 0.23), 0.58)
    slant = flat_material("Warm air light", (1.0, 0.67, 0.31), 0.035)
    build_falls(collection, rng, water, glint)
    build_ripples(collection, ripple)
    build_splashes(collection, rng, glint)
    build_wind(collection, rng, leaf, leaf_light, pollen)
    build_sun_glints(collection, slant)
