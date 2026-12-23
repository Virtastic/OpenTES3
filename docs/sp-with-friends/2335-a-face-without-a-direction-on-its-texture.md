# 2335: a face without a direction on its texture was lit by no number

- **Where:** `openmw/components/shader/shadervisitor.cpp`, where a mesh gets its tangents; `compatibility/normals.glsl` uses them.
- **What happens:** a surface with a relief map needs to know which way the texture runs across it, its tangent. Some faces of the original meshes lie on their texture as a line or a
  point, so there is no such way, and OSG's generator leaves a tangent of length 0. The vertex shader makes it length 1, which divides 0 by 0. Every pixel of such a face gets a normal
  that is no number (NaN). The plain light hides it (`max` picks the 0), the highlight carries it into the picture. God rays then drew such a pixel out into a black band: finding 2334.
- **Shown on the card:** the game's own `generateTangentSpace`, `normalToView` and `pbrSpecular` in Chrome on the Arc A750, WebGL2 and WebGPU: with a tangent of length 0 at all three
  corners, or at only one of them, all 256 pixels of the picture are no number; with a sound one, none. A one-time run; the tool is not in the repository.
- **How many:** counted over the 7,319 meshes of the three archives, with the engine's own mesh repairs applied: 1,931 textured shapes in 1,180 meshes have such corners, among them 217
  meshes of clothes and armour. Not every one of these textures gets a relief map; cloth, wood, stone and metal do. No mesh has a normal of length 0.
- **Why it is seen so rarely:** those looked at one by one are faces the makers did not paint because something covers them: the strips under a jetty's planks, the undersides of eaves,
  the fan that closes a shirt at the hip. They show for a moment, when somebody walks or bends.
- **The band of 23 December:** it began at the hand of a walking townsman. A resident of Seyda Neen wears a shirt with 14 such triangles at the hip (`c_m_shirt_common_5_c.nif`). That fits, but
  who is in the picture is not known, so it is **not proven** that this face made that band.
- **Who is affected:** everybody on medium and high (relief maps are off on low), alone or with friends, WebGPU and WebGL2. Live as well.
- **The mend (OT3-3422):** a tangent of no length (or no number) becomes a direction across the vertex normal, as soon as it is made (`components/shader/tangents.hpp`). All others stay
  as they are. The faces are now lit like their neighbours instead of black. No shader text changes, so no shader module gets a new name.
- **Proof:** `nanpixel.test.ts` compiles `tangents.hpp` on the host (`wasm-build/tangents-hosttest`) and checks where it is called. The mended engine has not been built or played.
- **To look at on the final build:** Seyda Neen by day on high, people walking past close by: no black specks at hips and hands, clothes and jetties as before.
