// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// A minimal check harness for the host tests of the pure WebGPU helpers (wasm-build/webgpu/wg_*.hpp).
// Each test is one translation unit with main(); server/test/webgpu-logic.test.ts compiles and
// runs every wasm-build/webgpu/test/*_test.cpp with the host c++ and fails on a non-zero exit.

#pragma once

#include <cmath>
#include <cstdio>

namespace omwcheck
{
    inline int& failures()
    {
        static int n = 0;
        return n;
    }
    inline int& passes()
    {
        static int n = 0;
        return n;
    }
}

#define CHECK(cond)                                                                                \
    do                                                                                             \
    {                                                                                              \
        if (cond)                                                                                  \
            ++omwcheck::passes();                                                                  \
        else                                                                                       \
        {                                                                                          \
            ++omwcheck::failures();                                                                \
            std::printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);                            \
        }                                                                                          \
    } while (0)

#define CHECK_NEAR(a, b, eps)                                                                      \
    do                                                                                             \
    {                                                                                              \
        const double va_ = (a), vb_ = (b);                                                         \
        if (std::abs(va_ - vb_) <= (eps))                                                          \
            ++omwcheck::passes();                                                                  \
        else                                                                                       \
        {                                                                                          \
            ++omwcheck::failures();                                                                \
            std::printf("FAIL %s:%d: %s = %.9g, %s = %.9g\n", __FILE__, __LINE__, #a, va_, #b, vb_); \
        }                                                                                          \
    } while (0)

#define CHECK_DONE()                                                                               \
    (std::printf("%d checks, %d failed\n", omwcheck::passes() + omwcheck::failures(),             \
         omwcheck::failures()),                                                                    \
        omwcheck::failures() == 0 ? 0 : 1)
