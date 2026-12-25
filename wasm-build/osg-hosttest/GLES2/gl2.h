// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1505: what OSG's headers need of GL beside nif-hosttest's stub, for the host build of BufferObject.cpp. Declared only:
// the driver (bufferwalk.cpp) links no function that calls GL.
#pragma once
#include "../../nif-hosttest/glstub/GLES2/gl2.h"
typedef int64_t GLint64;
typedef uint64_t GLuint64;
#define GL_BYTE 0x1400
#define GL_FALSE 0
#define GL_FLOAT 0x1406
#define GL_LINEAR 0x2601
#define GL_LINE_LOOP 0x0002
#define GL_LINES 0x0001
#define GL_LINE_STRIP 0x0003
#define GL_NEAREST 0x2600
#define GL_POINTS 0x0000
#define GL_SHORT 0x1402
#define GL_TRIANGLE_FAN 0x0006
#define GL_TRIANGLES 0x0004
#define GL_TRIANGLE_STRIP 0x0005
#define GL_TRUE 1
#define GL_UNSIGNED_BYTE 0x1401
#define GL_UNSIGNED_SHORT 0x1403
extern "C"
{
    void glEnable(GLenum);
    void glDisable(GLenum);
    void glDrawArrays(GLenum, GLint, GLsizei);
    void glDrawElements(GLenum, GLsizei, GLenum, const void*);
}
