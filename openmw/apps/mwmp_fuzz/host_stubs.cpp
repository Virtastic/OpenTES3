// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
//
// OT3-745: the out-of-line symbols components/lua/serialization.cpp needs, for the host
// build (host-gcc.sh) that links serialization.cpp alone instead of the whole components library
// and the OSG libraries. Each is a copy of the real definition, or unreachable from the target.
#include <algorithm>
#include <stdexcept>

#include <osg/Matrixf>

#include <components/lua/luastate.hpp>
#include <components/misc/color.hpp>

// osg/Matrix_implementation.cpp
void osg::Matrixf::makeIdentity()
{
    for (int i = 0; i < 4; ++i)
        for (int j = 0; j < 4; ++j)
            _mat[i][j] = i == j ? 1.f : 0.f;
}

// components/misc/color.cpp
Misc::Color::Color(float r, float g, float b, float a)
    : mValue(std::clamp(r, 0.f, 1.f), std::clamp(g, 0.f, 1.f), std::clamp(b, 0.f, 1.f), std::clamp(a, 0.f, 1.f))
{
}

namespace Misc
{
    bool operator==(const Color& l, const Color& r)
    {
        return l.toVec() == r.toVec();
    }
}

// components/lua/luastate.cpp (shortened: the message only matters to a log line).
std::string LuaUtil::Internal::formatCastingError(const sol::object&, const std::type_info& t)
{
    return std::string("Value can not be casted to ") + t.name();
}

// components/lua/luastate.cpp: only LuaUtil::deserialize(..., readOnly = true) calls it, and an
// event body is deserialized with readOnly = false (ScriptsContainer::receiveEvent).
sol::table LuaUtil::makeReadOnly(const sol::table&, bool)
{
    throw std::logic_error("makeReadOnly is not linked into the host fuzz build");
}
