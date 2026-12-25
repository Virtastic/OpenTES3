// Host stand-in for emscripten.h (tools/scene-keep): the page's switches come from hostAsmInt.
#pragma once
extern "C" double emscripten_get_now();
int hostAsmInt(const char* code);
#define EM_JS(ret, name, params, ...) extern "C" ret name params;
#define EM_ASM(...) ((void)0)
#define EM_ASM_INT(...) hostAsmInt(#__VA_ARGS__)
#define EM_ASM_DOUBLE(...) 0.0
#define EM_ASM_PTR(...) ((void*)0)
#define MAIN_THREAD_EM_ASM(...) ((void)0)
#define MAIN_THREAD_ASYNC_EM_ASM(...) ((void)0)
#define MAIN_THREAD_EM_ASM_INT(...) 0
#define EMSCRIPTEN_KEEPALIVE
