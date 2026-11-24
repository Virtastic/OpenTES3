// Host stand-in for <emscripten.h>, used only by shader_expand.cpp (OT3-247): ShaderManager's
// web-only permutation recorder (EM_ASM) has nothing to talk to on the host.
#pragma once
#define EM_ASM(...) ((void)0)
