Models Settings
###############

.. omw-setting::
   :title: load unsupported nif files
   :type: boolean
   :range: true, false
   :default: false

   Allows the engine to load arbitrary NIF files that appear valid.
   Support is limited and experimental; enabling may cause crashes or memory issues.
   Do not enable unless you understand the risks.

.. omw-setting::
   :title: mesh cleanup
   :type: boolean
   :range: true, false
   :default: true

   Cleans meshes as they load: drops degenerate triangles, empty shapes, unnamed empty nodes and
   properties that repeat one already in effect from an ancestor. The result looks the same and
   collides the same; it only saves draw work. Rendering and collision both read the cleaned mesh,
   so every process sharing a multiplayer world must use the same value (the server sets it).

.. omw-setting::
   :title: texture atlas
   :type: boolean
   :range: true, false
   :default: true

   Packs the base textures of sibling shapes within one mesh into a single S3TC atlas as the mesh
   loads and remaps their texture coordinates, so the shapes can merge into fewer draw calls.
   Compressed blocks are copied as they are, without re-encoding. Each tile is surrounded by a
   gutter holding what the texture's own wrap mode would sample past its edge, so filtering never
   reads a neighbouring tile; the small mip levels where a tile is under one block are rebuilt, so
   the atlas keeps a full mip chain. Only shapes whose texture coordinates stay inside the texture
   (no tiling), whose state differs only in that texture and whose texture stores its mips down to
   8 texels (as the retail textures do) take part; a texture with a namesake normal or specular map
   keeps its own texture. Visual only.
   Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh fix alpha
   :type: boolean
   :range: true, false
   :default: true

   Applies the alpha entries of the mesh fix list (``meshfixes/meshfixes.yaml``): each listed
   mesh's sorted alpha-blended shapes, whose texture alpha is binary, draw with an alpha test
   (greater than 128) instead, so they no longer need depth sorting and can merge into fewer draw
   calls. Visual only. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh fix collision
   :type: boolean
   :range: true, false
   :default: false

   Applies the collision entries of the mesh fix list: the named shapes (the leaf cards of flora
   meshes that have no collision mesh of their own) still draw but no longer collide. This changes
   collision, so every process that shares a world must use the same value; in OpenTES3
   multiplayer the server decides it. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh fix hair
   :type: boolean
   :range: true, false
   :default: false

   Applies the hair entries of the mesh fix list: 16 hair models that are drawn blended, without an
   alpha test, get one and keep the blending. Their clear parts then no longer hide the hair behind
   them. Visual only. Has no effect unless mesh cleanup and mesh fix alpha are on.

.. omw-setting::
   :title: mesh fall speed
   :type: boolean
   :range: true, false
   :default: false

   Lays the texture of the five waterfall meshes of the original out by the time a fall takes, so the
   water leaves the lip slowly and gathers speed on its way down. Visual only.

.. omw-setting::
   :title: mesh merge nodes
   :type: boolean
   :range: true, false
   :default: true

   Lets the mesh cleanup pass remove the static nodes that only group shapes, handing their
   properties and transform down to each shape, so shapes under separate parents merge into one
   draw call. Collision is bit-identical either way. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh repair
   :type: boolean
   :range: true, false
   :default: true

   Lets the mesh cleanup pass repair broken geometry: vertex normals that point away from their
   faces (not on alpha shapes), and on shapes the collision does not read, zero-area triangles and
   hairline seams. Collision is the same either way. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh foliage normals
   :type: boolean
   :range: true, false
   :default: false

   Gives the leaf clumps of flora models foliage normals pointing out from each clump's centre, so
   the alpha cards shade as one rounded canopy. Visual only. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh smooth normals
   :type: boolean
   :range: true, false
   :default: false

   Smooths the shading of round things that were modelled with one normal per side. Hard edges and UV
   seams stay as they are. Visual only. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh face normals
   :type: boolean
   :range: true, false
   :default: false

   Weighs the vertex normals of buildings by the size of the faces around them, so that walls shade
   flat and bevelled edges stand out. Collision is the same. Has no effect unless mesh cleanup is on.

.. omw-setting::
   :title: mesh round outlines
   :type: boolean
   :range: true, false
   :default: false

   Gives round things in the cells around the player twice the sides, worked out as the mesh loads.
   Collision and distant objects keep the triangles of the file.

.. omw-setting::
   :title: weapon close up
   :type: boolean
   :range: true, false
   :default: false

   Gives the player's own weapon in first person real edges in the light and rounder hafts and grips.
   Weapons in third person, in other hands and on the ground keep the triangles of the file.

.. omw-setting::
   :title: xbaseanim
   :type: string
   :default: meshes/xbase_anim.nif

   Path to the 3rd person base animation model file; expects a matching KF file.
   For COLLADA, use the same file for all animation entries with corresponding textkeys.

.. omw-setting::
   :title: baseanim
   :type: string
   :default: meshes/base_anim.nif

   Path to the 3rd person base model file with textkeys data.

.. omw-setting::
   :title: xbaseanim1st
   :type: string
   :default: meshes/xbase_anim.1st.nif

   Path to the 1st person base animation model file; expects a matching KF file.

.. omw-setting::
   :title: baseanimkna
   :type: string
   :default: meshes/base_animkna.nif

   Path to the 3rd person beast race base model with textkeys data.

.. omw-setting::
   :title: baseanimkna1st
   :type: string
   :default: meshes/base_animkna.1st.nif

   Path to the 1st person beast race base animation model.

.. omw-setting::
   :title: xbaseanimfemale
   :type: string
   :default: meshes/xbase_anim_female.nif

   Path to the 3rd person female base animation model.

.. omw-setting::
   :title: baseanimfemale
   :type: string
   :default: meshes/base_anim_female.nif

   Path to the 3rd person female base model with textkeys data.

.. omw-setting::
   :title: baseanimfemale1st
   :type: string
   :default: meshes/base_anim_female.1st.nif

   Path to the 1st person female base model with textkeys data.

.. omw-setting::
   :title: wolfskin
   :type: string
   :default: meshes/wolf/skin.nif

   Path to the 3rd person werewolf skin model.

.. omw-setting::
   :title: wolfskin1st
   :type: string
   :default: meshes/wolf/skin.1st.nif

   Path to the 1st person werewolf skin model.

.. omw-setting::
   :title: xargonianswimkna
   :type: string
   :default: meshes/xargonian_swimkna.nif

   Path to the Argonian swimkna model.

.. omw-setting::
   :title: xbaseanimkf
   :type: string
   :default: meshes/xbase_anim.kf

   Animation file for xbaseanim 3rd person animations.

.. omw-setting::
   :title: xbaseanim1stkf
   :type: string
   :default: meshes/xbase_anim.1st.kf

   Animation file for xbaseanim 1st person animations.

.. omw-setting::
   :title: xbaseanimfemalekf
   :type: string
   :default: meshes/xbase_anim_female.kf

   Animation file for xbaseanim female animations.

.. omw-setting::
   :title: xargonianswimknakf
   :type: string
   :default: meshes/xargonian_swimkna.kf

   Animation file for xargonianswimkna animations.

.. omw-setting::
   :title: skyatmosphere
   :type: string
   :default: meshes/sky_atmosphere.nif

   Sky atmosphere mesh for the top half of the sky.

.. omw-setting::
   :title: skyclouds
   :type: string
   :default: meshes/sky_clouds_01.nif

   Sky clouds mesh displaying scrolling cloud textures.

.. omw-setting::
   :title: skynight01
   :type: string
   :default: meshes/sky_night_01.nif

   Sky stars mesh used during night if skynight02 is not present.

.. omw-setting::
   :title: skynight02
   :type: string
   :default: meshes/sky_night_02.nif

   Sky stars mesh used during night, takes priority over skynight01.

.. omw-setting::
   :title: weatherashcloud
   :type: string
   :default: meshes/ashcloud.nif

   Ash clouds weather effect file from Morrowind (not used by OpenMW).

.. omw-setting::
   :title: weatherblightcloud
   :type: string
   :default: meshes/blightcloud.nif

   Blight clouds weather effect file from Morrowind (not used by OpenMW).

.. omw-setting::
   :title: weathersnow
   :type: string
   :default: meshes/snow.nif

   Snow falling weather effect file from Morrowind (not used by OpenMW).

.. omw-setting::
   :title: weatherblizzard
   :type: string
   :default: meshes/blizzard.nif

   Blizzard weather effect file from Morrowind (not used by OpenMW).
