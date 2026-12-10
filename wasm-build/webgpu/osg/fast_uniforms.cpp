// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// UA1 (OT3-1510), step 2: the one explicit instantiation that reaches
// PerContextProgram::_lastAppliedUniformList (protected), for fast_uniforms.hpp's appliedListOf. It
// lives in one TU because the WebGPU bridge and the WebGL2 leaf (osg_gl_fastleaf.cpp) both use the
// header: an explicit instantiation definition repeated across TUs is ill-formed NDR
// ([temp.spec.general]/5), and the friend it defines is inline, so it must stay in the TU that uses it.
#include "fast_uniforms.hpp"

#include <type_traits>

namespace omw::fastuniforms
{
    namespace
    {
        using MemberPointer = AppliedUniformList osg::Program::PerContextProgram::*;

        // An explicit instantiation may name a protected member ([temp.spec.general]/6), and the friend
        // defined in it hands the member pointer out.
        struct LastAppliedUniformsTag
        {
            friend MemberPointer get(LastAppliedUniformsTag);
        };
        template <typename Tag, MemberPointer M>
        struct ExposeMember
        {
            friend MemberPointer get(Tag) { return M; }
        };
        // The member's type is the header's spelled-out AppliedUniformList, or this does not compile.
        // Clang requires the explicit instantiation in the template's own (anonymous) namespace.
        template struct ExposeMember<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;
    }

    AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp)
    {
        return const_cast<osg::Program::PerContextProgram*>(pcp)->*get(LastAppliedUniformsTag{});
    }
}
