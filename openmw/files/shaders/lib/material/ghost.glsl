#ifndef LIB_MATERIAL_GHOST
#define LIB_MATERIAL_GHOST

// OT3-2475: somebody at another stage of a quest, drawn as one see-through shape in his own colours
// (components/sceneutil/ghostshell.hpp; server/test/cleanghosts.test.ts). Seen through in the middle and nearly
// solid toward the outline, which no Chameleon and no ghost of the game is; the outline has a little light of its
// own, or a dark ghost would be lost at night.

// x: how much of a ghost, 0 (nobody else is) to 1; below 0 only its depth is drawn. y: what else fades it.
uniform vec2 ghostLook;

const float GHOST_MIDDLE = 0.40;
const float GHOST_OUTLINE = 0.85;
const vec3 GHOST_LIGHT = vec3(0.10, 0.12, 0.14);
const float GHOST_DEPTH_CUT = 0.5; // thinner than this (the soft edge of hair) hides nothing behind it

vec4 ghostShade(vec4 color, float facing, vec2 look)
{
    float outline = (1.0 - facing) * (1.0 - facing);
    float shown = mix(GHOST_MIDDLE, GHOST_OUTLINE, outline);
    return vec4(color.xyz + GHOST_LIGHT * (outline * look.x), color.w * mix(1.0, shown, look.x) * look.y);
}

#endif
