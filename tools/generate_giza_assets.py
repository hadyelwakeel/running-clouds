# Blender Python script: generate_giza_assets.py
# Usage: blender --background --python tools/generate_giza_assets.py
# Generates optimized GLB assets for the Running Clouds Giza map into public/giza/models/

import bpy, os, math

OUT = os.path.join(os.path.dirname(os.path.dirname(__file__)), "public", "giza", "models")
os.makedirs(OUT, exist_ok=True)

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def export(name):
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_apply=True)
    print("exported", path)

def mat(name, color, rough=0.85, metallic=0.02):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    return m

def assign(obj, m):
    if obj.data.materials: obj.data.materials[0] = m
    else: obj.data.materials.append(m)

# Pyramid
clear()
bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=2, radius2=0, depth=2.4, location=(0,0,1.2))
p = bpy.context.active_object
p.name = "Pyramid"
assign(p, mat("Limestone", (0.84,0.72,0.48)))
bpy.ops.mesh.primitive_cube_add(size=2, location=(0,0,0.05))
base = bpy.context.active_object
base.scale = (2.2,2.2,0.05)
assign(base, mat("Sandstone", (0.78,0.65,0.42)))
export("pyramid")

# Obelisk
clear()
bpy.ops.mesh.primitive_cube_add(size=1, location=(0,0,1.5))
o = bpy.context.active_object
o.scale = (0.22,0.22,1.5)
assign(o, mat("Granite", (0.72,0.58,0.40), 0.7, 0.03))
bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.22, radius2=0, depth=0.35, location=(0,0,3.15))
cap = bpy.context.active_object
assign(cap, mat("Gold", (0.95,0.78,0.35), 0.35, 0.6))
export("obelisk")

# Palm
clear()
bpy.ops.mesh.primitive_cylinder_add(radius=0.12, depth=3, location=(0,0,1.5))
trunk = bpy.context.active_object
assign(trunk, mat("Trunk", (0.45,0.30,0.18), 0.9))
for i in range(8):
    ang = i * (math.pi*2/8)
    bpy.ops.mesh.primitive_plane_add(size=1.4, location=(math.cos(ang)*0.6, math.sin(ang)*0.6, 3.1))
    leaf = bpy.context.active_object
    leaf.scale = (0.9,0.25,1)
    leaf.rotation_euler = (0.7, 0, ang)
    assign(leaf, mat("Leaf", (0.25,0.52,0.22), 0.8))
export("palm")

# Sphinx (stylized blocky)
clear()
bpy.ops.mesh.primitive_cube_add(size=1, location=(0,0,0.6))
body = bpy.context.active_object; body.scale=(2.2,0.8,0.6)
assign(body, mat("SphinxStone", (0.82,0.70,0.46)))
bpy.ops.mesh.primitive_cube_add(size=1, location=(-1.2,0,1.3))
head = bpy.context.active_object; head.scale=(0.6,0.55,0.7)
assign(head, mat("SphinxStone2", (0.83,0.71,0.47)))
bpy.ops.mesh.primitive_cube_add(size=1, location=(1.3,0,0.35))
paw = bpy.context.active_object; paw.scale=(0.5,0.9,0.35)
assign(paw, mat("SphinxStone3", (0.80,0.68,0.45)))
export("sphinx")

print("Done")
