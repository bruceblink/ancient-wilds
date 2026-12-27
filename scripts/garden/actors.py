"""Build the 12 second character shot from the approved motion frames."""

import json
import math
import random
from pathlib import Path

FPS = 30
FRAMES = 360
PIXELS_PER_UNIT = 100
CAMERA_DISTANCE = 24
CAMERA_HEIGHT = 4.25

# Start and end are zero based 30 fps shot frames. Clip time uses 60 Hz ticks.
HERO_BEATS = [
    (0, 45, "run", 265, 850),
    (45, 48, "idle", 850, 850),
    (48, 62, "dodge", 850, 875),
    (62, 76, "attack", 875, 888),
    (76, 92, "dodge", 888, 875),
    (92, 105, "idle", 875, 875),
    (105, 122, "run", 875, 955),
    (122, 136, "dodge", 955, 850),
    (136, 148, "run", 850, 945),
    (148, 162, "attack", 945, 958),
    (162, 210, "idle", 958, 958),
    (210, 224, "dodge", 958, 850),
    (224, 249, "run", 850, 945),
    (249, 263, "attack", 945, 958),
    (263, 282, "idle", 958, 958),
    (282, 296, "dodge", 958, 900),
    (296, 310, "dodge", 900, 850),
    (310, 360, "idle", 850, 850),
]
BOSS_BEATS = [
    (0, 32, "mingfan", "idle"),
    (32, 68, "mingfan", "sweep"),
    (68, 92, "mingfan-left-broken", "break"),
    (92, 100, "mingfan-left-broken", "idle"),
    (100, 152, "mingfan-left-broken", "slam"),
    (152, 176, "mingfan-left-broken", "struggle"),
    (176, 180, "mingfan-left-broken", "idle"),
    (180, 248, "mingfan-left-broken", "gust"),
    (248, 272, "mingfan-left-broken", "struggle"),
    (272, 360, "mingfan-left-broken", "idle"),
]


def screen_to_world(x, depth):
    """Project a horizontal screen coordinate onto the actor's depth plane."""
    return (x - 960) * (CAMERA_DISTANCE + depth) / 2400


def sample_pose(clip, tick):
    """Resolve a 60 Hz clip tick to its held key pose."""
    timeline = clip["timeline"]
    total = sum(duration for _, duration in timeline)
    tick = tick % total if clip["loop"] else min(max(0, tick), total - 1)
    for index, duration in timeline:
        if tick < duration:
            return index
        tick -= duration
    return timeline[-1][0]


def shot_state(frame):
    """Return the actor actions, clip times and screen positions for one shot frame."""
    frame = min(max(0, frame), FRAMES - 1)
    for start, end, action, x0, x1 in HERO_BEATS:
        if start <= frame < end:
            t = (frame - start) / (end - start)
            if action in ("dodge", "attack"):
                t = t * t * (3 - 2 * t)
            hero = {"actor": "cen", "action": action, "tick": (frame - start) * 2,
                    "x": x0 + (x1 - x0) * t, "depth": -0.08, "lift": 0}
            if start == 62:
                progress = (frame - start) / (end - start)
                hero["lift"] = 0.62 * 4 * progress * (1 - progress)
            break
    for start, end, actor, action in BOSS_BEATS:
        if start <= frame < end:
            boss = {"actor": actor, "action": action, "tick": (frame - start) * 2,
                    "x": 1370, "depth": 0.08, "lift": 0}
            if 64 <= frame < 72:
                boss.update(poseActor="mingfan", poseAction="sweep", poseTick=51)
            break
    return {"hero": hero, "boss": boss}


def pose_ref(actor):
    """Resolve an authored contact pose during the first cuff break."""
    return (actor.get("poseActor", actor["actor"]), actor.get("poseAction", actor["action"]),
            actor.get("poseTick", actor["tick"]))


def load_clips(root):
    """Read each clip referenced by the shot once."""
    clips = {}
    for frame in range(FRAMES):
        for state in shot_state(frame).values():
            actor, action, _ = pose_ref(state)
            key = (actor, action)
            if key not in clips:
                folder = root / "assets/runtime/motion" / key[0] / key[1]
                clips[key] = (folder, json.loads((folder / "clip.json").read_text(encoding="utf-8")))
    return clips


def create_camera(scene):
    import bpy

    data = bpy.data.cameras.new("Garden shot camera")
    data.type = "PERSP"
    data.lens = 45
    data.sensor_width = 36
    camera = bpy.data.objects.new("Garden shot camera", data)
    scene.collection.objects.link(camera)
    camera.location = (0, -CAMERA_DISTANCE, CAMERA_HEIGHT)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    scene.camera = camera


def sprite_material(image):
    import bpy

    material = bpy.data.materials.new("Sprite " + image.name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    texture.interpolation = "Linear"
    emission = nodes.new("ShaderNodeEmission")
    diffuse = nodes.new("ShaderNodeBsdfDiffuse")
    links.new(texture.outputs["Color"], emission.inputs["Color"])
    links.new(texture.outputs["Color"], diffuse.inputs["Color"])
    lit = nodes.new("ShaderNodeMixShader")
    lit.inputs[0].default_value = 0.16
    links.new(emission.outputs[0], lit.inputs[1])
    links.new(diffuse.outputs[0], lit.inputs[2])
    transparent = nodes.new("ShaderNodeBsdfTransparent")
    alpha = nodes.new("ShaderNodeMixShader")
    links.new(texture.outputs["Alpha"], alpha.inputs[0])
    links.new(transparent.outputs[0], alpha.inputs[1])
    links.new(lit.outputs[0], alpha.inputs[2])
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(alpha.outputs[0], output.inputs["Surface"])
    material.surface_render_method = "DITHERED"
    return material


def create_sprite(scene, folder, entry, root):
    import bpy

    image = bpy.data.images.load(str(folder / entry["file"]), check_existing=True)
    image.alpha_mode = "STRAIGHT"
    image.pack()
    image.filepath_raw = "//" + (folder / entry["file"]).relative_to(root).as_posix()
    x0 = -entry["anchorX"] / PIXELS_PER_UNIT
    x1 = (entry["width"] - entry["anchorX"]) / PIXELS_PER_UNIT
    z0 = (entry["anchorY"] - entry["height"]) / PIXELS_PER_UNIT
    z1 = entry["anchorY"] / PIXELS_PER_UNIT
    mesh = bpy.data.meshes.new("Sprite plane")
    mesh.from_pydata([(x0, 0, z0), (x1, 0, z0), (x1, 0, z1), (x0, 0, z1)],
                     [], [(0, 1, 2, 3)])
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    for loop, coord in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = coord
    obj = bpy.data.objects.new("Pose " + folder.parent.name + "/" + folder.name + "/" + entry["file"], mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(sprite_material(image))
    return obj


def set_interpolation(obj, mode, paths=None):
    """Set interpolation on the object's action in Blender 5."""
    animation = obj.animation_data
    if not animation or not animation.action:
        return
    action = animation.action
    for layer in action.layers:
        for strip in layer.strips:
            bag = strip.channelbag(animation.action_slot)
            if bag:
                for curve in bag.fcurves:
                    if paths is not None and curve.data_path not in paths:
                        continue
                    for key in curve.keyframe_points:
                        key.interpolation = mode


def animate_sprites(scene, clips, root):
    objects = {}
    states = []
    for frame in range(FRAMES):
        state = shot_state(frame)
        active = {}
        for role, actor in state.items():
            name, action, tick = pose_ref(actor)
            key = (name, action)
            folder, clip = clips[key]
            index = sample_pose(clip, tick)
            pose_key = (*key, index)
            if pose_key not in objects:
                objects[pose_key] = create_sprite(scene, folder, clip["frames"][index], root)
            active[role] = (pose_key, actor)
        states.append(active)
    previous = set()
    for frame, active in enumerate(states, 1):
        current = {key for key, _ in active.values()}
        if frame == 1:
            for key, obj in objects.items():
                obj.hide_render = key not in current
                obj.hide_viewport = key not in current
                obj.keyframe_insert(data_path="hide_render", frame=frame)
                obj.keyframe_insert(data_path="hide_viewport", frame=frame)
        for key in previous ^ current:
            obj = objects[key]
            obj.hide_render = key not in current
            obj.hide_viewport = key not in current
            obj.keyframe_insert(data_path="hide_render", frame=frame)
            obj.keyframe_insert(data_path="hide_viewport", frame=frame)
        for key, actor in active.values():
            obj = objects[key]
            obj.location = (screen_to_world(actor["x"], actor["depth"]), actor["depth"], actor["lift"])
            obj.keyframe_insert(data_path="location", frame=frame)
        previous = current
    for obj in objects.values():
        set_interpolation(obj, "CONSTANT")
        for layer in obj.animation_data.action.layers:
            for strip in layer.strips:
                bag = strip.channelbag(obj.animation_data.action_slot)
                if bag:
                    for curve in bag.fcurves:
                        if curve.data_path == "location":
                            for key in curve.keyframe_points:
                                key.interpolation = "LINEAR"
    return states, len(objects)


def shadow_material():
    """Make a soft, transparent contact shadow on the ground plane."""
    import bpy

    mat = bpy.data.materials.new("Garden contact shadow")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    coords = nodes.new("ShaderNodeTexCoord")
    flat = nodes.new("ShaderNodeVectorMath")
    flat.operation = "MULTIPLY"
    links.new(coords.outputs["Generated"], flat.inputs[0])
    flat.inputs[1].default_value = (1, 1, 0)
    distance = nodes.new("ShaderNodeVectorMath")
    distance.operation = "DISTANCE"
    links.new(flat.outputs["Vector"], distance.inputs[0])
    distance.inputs[1].default_value = (0.5, 0.5, 0)
    falloff = nodes.new("ShaderNodeMapRange")
    falloff.interpolation_type = "SMOOTHERSTEP"
    falloff.clamp = True
    links.new(distance.outputs["Value"], falloff.inputs["Value"])
    falloff.inputs["From Min"].default_value = 0
    falloff.inputs["From Max"].default_value = 0.5
    falloff.inputs["To Min"].default_value = 0.42
    falloff.inputs["To Max"].default_value = 0
    transparent = nodes.new("ShaderNodeBsdfTransparent")
    diffuse = nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (0.018, 0.012, 0.025, 1)
    mix = nodes.new("ShaderNodeMixShader")
    links.new(falloff.outputs["Result"], mix.inputs[0])
    links.new(transparent.outputs[0], mix.inputs[1])
    links.new(diffuse.outputs[0], mix.inputs[2])
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(mix.outputs[0], output.inputs["Surface"])
    mat.surface_render_method = "DITHERED"
    return mat


def create_shadow(scene, name, radius_x, radius_y, material):
    import bpy

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)],
                     [], [(0, 1, 2, 3)])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.scale = (radius_x, radius_y, 1)
    obj.data.materials.append(material)
    return obj


def create_flash(scene, name, color, radius):
    import bpy

    light = bpy.data.lights.new(name, "POINT")
    light.color = color
    light.shadow_soft_size = radius
    light.energy = 0
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    return obj


def flash_position(actor, role, entry):
    """Place light near the weapon tip or the Boss's striking limb."""
    x = screen_to_world(actor["x"], actor["depth"])
    if role == "hero":
        bounds = entry["bounds"]
        x += (bounds["x"] + bounds["width"] - entry["anchorX"]) / PIXELS_PER_UNIT
        z = (entry["anchorY"] - bounds["y"] - bounds["height"] * 0.42) / PIXELS_PER_UNIT
        return (x, actor["depth"] - 0.22, max(0.2, z) + actor["lift"])
    offset, z = (0.6, 3.8) if actor["action"] == "gust" else (-4.3, 0.7)
    return (x + offset, actor["depth"] - 0.5, z)


def flash_energy(actor, role):
    action, tick = actor["action"], actor["tick"]
    if role == "hero" and action == "attack":
        return 26 * max(0, 1 - abs(tick - 12) / 6)
    if role == "boss" and action in ("sweep", "slam", "gust"):
        hit = {"sweep": 42, "slam": 57, "gust": 75}[action]
        return 38 * max(0, 1 - abs(tick - hit - 3) / 8)
    return 0


def animate_ground_effects(scene, clips):
    material = shadow_material()
    shadows = {
        "hero": create_shadow(scene, "Cen contact", 0.52, 0.24, material),
        "boss": create_shadow(scene, "Mingfan contact", 3.6, 0.8, material),
    }
    flashes = {
        "hero": create_flash(scene, "Cen weapon light", (1, 0.68, 0.32), 0.28),
        "boss": create_flash(scene, "Mingfan impact light", (0.42, 0.8, 1), 0.55),
    }
    for frame in range(FRAMES):
        for role, actor in shot_state(frame).items():
            shadow = shadows[role]
            x = screen_to_world(actor["x"], actor["depth"])
            shadow.location = (x - (0.5 if role == "boss" else 0), actor["depth"], 0.014)
            shadow.keyframe_insert(data_path="location", frame=frame + 1)
            flash = flashes[role]
            name, action, tick = pose_ref(actor)
            folder, clip = clips[(name, action)]
            index = sample_pose(clip, tick)
            entry = clip["frames"][index]
            flash.location = flash_position(actor, role, entry)
            flash.data.energy = flash_energy(actor, role)
            flash.keyframe_insert(data_path="location", frame=frame + 1)
            flash.data.keyframe_insert(data_path="energy", frame=frame + 1)
    for obj in (*shadows.values(), *flashes.values(), *(light.data for light in flashes.values())):
        set_interpolation(obj, "LINEAR")


def break_sparks(scene):
    """Animate a small burst of amber fragments at the first cuff impact."""
    import bpy

    rng = random.Random(37)
    center = (screen_to_world(1048, 0.08), -0.18, 1.32)
    material = bpy.data.materials.new("Amber fragments")
    material.diffuse_color = (0.95, 0.42, 0.035, 1)
    material.use_nodes = True
    surface = material.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (0.95, 0.42, 0.035, 1)
    surface.inputs["Roughness"].default_value = 0.27
    surface.inputs["Emission Color"].default_value = (1, 0.32, 0.025, 1)
    surface.inputs["Emission Strength"].default_value = 0.18
    mesh = bpy.data.meshes.new("Amber shard")
    mesh.from_pydata([(0, 0, 1), (1, 0, 0), (0, 1, 0), (-1, 0, 0),
                      (0, -1, 0), (0, 0, -0.7)], [],
                     [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1),
                      (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4)])
    mesh.update()
    mesh.materials.append(material)
    for index in range(12):
        obj = bpy.data.objects.new(f"Amber fragment {index + 1}", mesh)
        scene.collection.objects.link(obj)
        size = rng.uniform(0.025, 0.065)
        obj.scale = (size, size * 0.55, size * rng.uniform(1.2, 2.0))
        velocity = (rng.uniform(-0.085, 0.045), rng.uniform(-0.035, 0.025),
                    rng.uniform(0.045, 0.13))
        spin = tuple(rng.uniform(-0.5, 0.5) for _ in range(3))
        for frame, hidden in ((1, True), (69, False), (86, True)):
            obj.hide_render = hidden
            obj.hide_viewport = hidden
            obj.keyframe_insert(data_path="hide_render", frame=frame)
            obj.keyframe_insert(data_path="hide_viewport", frame=frame)
        for age in range(17):
            obj.location = (center[0] + velocity[0] * age,
                            center[1] + velocity[1] * age,
                            max(0.03, center[2] + velocity[2] * age - 0.009 * age * age))
            obj.rotation_euler = tuple(rate * age for rate in spin)
            obj.keyframe_insert(data_path="location", frame=69 + age)
            obj.keyframe_insert(data_path="rotation_euler", frame=69 + age)
        set_interpolation(obj, "LINEAR", {"location", "rotation_euler"})
        set_interpolation(obj, "CONSTANT", {"hide_render", "hide_viewport"})
    flash = create_flash(scene, "Amber cuff impact", (1, 0.55, 0.14), 0.32)
    flash.location = center
    for frame, energy in ((1, 0), (68, 0), (69, 72), (72, 28), (77, 0)):
        flash.data.energy = energy
        flash.data.keyframe_insert(data_path="energy", frame=frame)
    set_interpolation(flash.data, "LINEAR")


def build_actors(scene, root: Path):
    """Create the camera, sprite planes and light animation in the supplied scene."""
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = FRAMES
    if scene.camera is None:
        create_camera(scene)
    root = Path(root)
    clips = load_clips(root)
    _, count = animate_sprites(scene, clips, root)
    animate_ground_effects(scene, clips)
    break_sparks(scene)
    scene.frame_set(1)
    return {"frames": FRAMES, "fps": FPS, "logicalHz": 60,
            "spritePlanes": count, "clips": len(clips), "camera": scene.camera.name}
