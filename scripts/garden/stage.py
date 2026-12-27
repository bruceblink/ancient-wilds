"""Perspective stage, camera and light for the Root Observatory."""

import math
from pathlib import Path

WIDTH, HEIGHT = 1920, 1080
FPS, FRAME_COUNT = 30, 360
CAMERA_Y, CAMERA_Z = -24, 4.25
FOCAL_PIXELS = 2400
LANDMARK_Y = 10
LANDMARK_X = -5.1
LANDMARK_HEIGHT = 9.65


def project(x, y, z, camera_x=0):
    """Project world coordinates into the 1920×1080 image."""
    depth = y - CAMERA_Y
    if depth <= 0:
        raise ValueError("Point must be in front of the camera")
    return (WIDTH / 2 + FOCAL_PIXELS * (x - camera_x) / depth,
            HEIGHT / 2 + FOCAL_PIXELS * (CAMERA_Z - z) / depth)


def unproject(u, v, y, camera_x=0):
    """Recover X and Z on a plane at a given Y depth."""
    depth = y - CAMERA_Y
    if depth <= 0:
        raise ValueError("Plane must be in front of the camera")
    return (camera_x + (u - WIDTH / 2) * depth / FOCAL_PIXELS,
            CAMERA_Z - (v - HEIGHT / 2) * depth / FOCAL_PIXELS)


def image_plane_size(y):
    depth = y - CAMERA_Y
    return WIDTH * depth / FOCAL_PIXELS, HEIGHT * depth / FOCAL_PIXELS


def landmark_transform(width, height):
    """Keep the cutout aspect ratio and its base at ground level."""
    return {"width": LANDMARK_HEIGHT * width / height, "height": LANDMARK_HEIGHT,
            "center_x": LANDMARK_X, "y": LANDMARK_Y, "bottom": 0}


def camera_x(frame):
    """Slow lateral move with a gentle start and finish."""
    t = (frame - 1) / (FRAME_COUNT - 1)
    return 0.7 * math.cos(math.pi * t)


def mesh_plane(scene, name, vertices, uv):
    import bpy

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], [(0, 1, 2, 3)])
    mesh.update()
    layer = mesh.uv_layers.new(name="UVMap")
    for loop in mesh.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def image_material(name, image, emission=0.86, transparent=False, ground=False):
    """Blend painted colour with lit surface shading to retain the ink and colours."""
    import bpy

    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    texture.interpolation = "Linear"
    texture.extension = "REPEAT" if ground else "CLIP"
    surface = nodes.new("ShaderNodeBsdfPrincipled")
    surface.inputs["Roughness"].default_value = 0.72 if ground else 0.8
    if ground:
        surface.inputs["Specular IOR Level"].default_value = 0.18
    links.new(texture.outputs["Color"], surface.inputs["Base Color"])
    glow = nodes.new("ShaderNodeEmission")
    links.new(texture.outputs["Color"], glow.inputs["Color"])
    mix = nodes.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = emission
    links.new(surface.outputs[0], mix.inputs[1])
    links.new(glow.outputs[0], mix.inputs[2])
    shader = mix.outputs[0]
    if transparent:
        clear = nodes.new("ShaderNodeBsdfTransparent")
        alpha = nodes.new("ShaderNodeMixShader")
        links.new(texture.outputs["Alpha"], alpha.inputs[0])
        links.new(clear.outputs[0], alpha.inputs[1])
        links.new(shader, alpha.inputs[2])
        shader = alpha.outputs[0]
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(shader, output.inputs["Surface"])
    return material


def load_image(root, name):
    import bpy

    path = root / "assets/source/garden" / (name + ".png")
    if not path.is_file():
        raise FileNotFoundError(path)
    return bpy.data.images.load(str(path), check_existing=True)


def cutout_bounds(image):
    """Find the nontransparent image extent in Blender's bottom-up UV coordinates."""
    import numpy as np

    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    alpha = pixels.reshape(height, width, 4)[:, :, 3]
    ys, xs = np.where(alpha >= 0.125)
    if not len(xs):
        raise ValueError(f"Empty cutout: {image.name}")
    return (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)


def vertical_plane(scene, name, y, left, right, bottom, top, uv=None):
    return mesh_plane(scene, name, [(left, y, bottom), (right, y, bottom),
                                    (right, y, top), (left, y, top)],
                      uv or [(0, 0), (1, 0), (1, 1), (0, 1)])


def build_backdrop(scene, root):
    far = load_image(root, "far")
    width, height = image_plane_size(95)
    width, height = width * 1.06, height * 1.06
    obj = vertical_plane(scene, "Distant ridges", 95, -width / 2, width / 2,
                         CAMERA_Z - height / 2, CAMERA_Z + height / 2)
    obj.data.materials.append(image_material("Distant paint", far, 0.96))
    obj.visible_shadow = False

    landmark = load_image(root, "landmark")
    x0, y0, x1, y1 = cutout_bounds(landmark)
    iw, ih = landmark.size
    placement = landmark_transform(x1 - x0, y1 - y0)
    half = placement["width"] / 2
    uv = [(x0 / iw, y0 / ih), (x1 / iw, y0 / ih),
          (x1 / iw, y1 / ih), (x0 / iw, y1 / ih)]
    obj = vertical_plane(scene, "Stone ring and sluice", LANDMARK_Y,
                         LANDMARK_X - half, LANDMARK_X + half, 0, LANDMARK_HEIGHT, uv)
    obj.data.materials.append(image_material("Landmark paint", landmark, 0.88, True))
    obj.visible_shadow = False
    return placement


def build_ground(scene, root):
    image = load_image(root, "stone")
    vertices = [(-45, -18, 0), (45, -18, 0), (45, 10, 0), (-45, 10, 0)]
    uv = [(x / 7.5, y / 7.5) for x, y, _ in vertices]
    obj = mesh_plane(scene, "Granite terrace", vertices, uv)
    obj.data.materials.append(image_material("Granite in sunlight", image, 0.62, ground=True))


def build_lake(scene, root):
    """Place the painted lake on a horizontal plane below the terrace."""
    image = load_image(root, "far")
    half_width = image_plane_size(62)[0] * 0.60
    vertices = [(-half_width, 30, -2.5), (half_width, 30, -2.5),
                (half_width, 62, -2.5), (-half_width, 62, -2.5)]
    # The lower strip of the distant painting contains only water.
    obj = mesh_plane(scene, "Lake below the terrace", vertices,
                     [(0, 0), (1, 0), (1, 0.125), (0, 0.125)])
    obj.data.materials.append(image_material("Lake paint", image, 0.88))


def build_foreground(scene, root):
    image = load_image(root, "foliage")
    width, height = image_plane_size(-5.5)
    width, height = width * 1.12, height * 1.12
    obj = vertical_plane(scene, "Near foliage", -5.5, -width / 2, width / 2,
                         CAMERA_Z - height / 2, CAMERA_Z + height / 2)
    obj.data.materials.append(image_material("Foreground paint", image, 0.88, True))
    obj.visible_shadow = False


def add_light(scene, name, kind, location, color, energy):
    import bpy

    data = bpy.data.lights.new(name, kind)
    data.color = color
    data.energy = energy
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = location
    return obj


def build_lighting(scene):
    from mathutils import Vector

    sun = add_light(scene, "Summer sunlight", "SUN", (-8, 12, 16), (1, 0.71, 0.43), 1.8)
    sun.rotation_euler = Vector((0.5, -0.4, -1)).to_track_quat("-Z", "Y").to_euler()
    sun.data.angle = math.radians(8)
    for frame, energy in [(1, 1.65), (90, 1.9), (180, 1.72), (270, 1.95), (360, 1.68)]:
        sun.data.energy = energy
        sun.data.keyframe_insert(data_path="energy", frame=frame)

    reflection = add_light(scene, "Water reflected light", "AREA", (-5, 6, 4),
                           (0.30, 0.88, 1), 850)
    reflection.data.shape = "DISK"
    reflection.data.size = 3.5
    for frame, x, energy in [(1, -6, 170), (90, -4.8, 260), (180, -5.6, 190),
                              (270, -4.6, 250), (360, -6, 170)]:
        reflection.location = (x, 6, 4)
        reflection.rotation_euler = Vector((0.3, -0.8, -1)).to_track_quat("-Z", "Y").to_euler()
        reflection.data.energy = energy
        reflection.keyframe_insert(data_path="location", frame=frame)
        reflection.data.keyframe_insert(data_path="energy", frame=frame)


def build_camera(scene):
    import bpy

    camera = bpy.data.cameras.new("Stage camera")
    camera.type = "PERSP"
    camera.lens = 45
    camera.sensor_width = 36
    camera.sensor_fit = "HORIZONTAL"
    camera.dof.use_dof = True
    camera.dof.focus_distance = 24
    camera.dof.aperture_fstop = 1.4
    obj = bpy.data.objects.new("Stage camera", camera)
    scene.collection.objects.link(obj)
    obj.rotation_euler = (math.pi / 2, 0, 0)
    for frame in (1, 90, 180, 270, 360):
        obj.location = (camera_x(frame), CAMERA_Y, CAMERA_Z)
        obj.keyframe_insert(data_path="location", frame=frame)
    scene.camera = obj


def build_stage(scene, root):
    """Build the scene layers before the actors and effects are added."""
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.use_persistent_data = True
    scene.render.use_motion_blur = False
    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 1, FRAME_COUNT
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    import bpy

    if scene.world is None:
        scene.world = bpy.data.worlds.new("Summer dusk")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.55, 0.68, 0.78, 1)
    background.inputs["Strength"].default_value = 0.25
    build_backdrop(scene, root)
    build_ground(scene, root)
    build_lake(scene, root)
    build_foreground(scene, root)
    build_lighting(scene)
    build_camera(scene)
    scene.frame_set(1)
