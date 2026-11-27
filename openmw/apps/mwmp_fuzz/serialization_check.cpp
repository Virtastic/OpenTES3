// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
//
// Host checks of LuaUtil::serialize/deserialize for the bugs the fuzz target found, built by
// host-gcc.sh (ASan + UBSan, Lua 5.4 with ASan) as mwmp_serialization_check: the same cases as
// LuaSerializationTest in apps/components_tests/lua/testserialization.cpp, which needs gtest and
// the full CMake build. Exit status 0 = every check passed.
#include <cstdio>
#include <cstring>
#include <exception>
#include <string>

#include <components/lua/serialization.hpp>

namespace
{
    int sFailures = 0;

#define CHECK(cond)                                                                                                    \
    do                                                                                                                 \
    {                                                                                                                  \
        if (!(cond))                                                                                                   \
        {                                                                                                              \
            std::printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);                                                \
            ++sFailures;                                                                                               \
        }                                                                                                              \
    } while (0)

    template <class F>
    bool throwsWith(F&& f, const char* substr)
    {
        try
        {
            f();
        }
        catch (const std::exception& e)
        {
            if (std::strstr(e.what(), substr))
                return true;
            std::printf("  threw \"%s\", expected \"%s\"\n", e.what(), substr);
            return false;
        }
        std::printf("  did not throw, expected \"%s\"\n", substr);
        return false;
    }

    // OT3-937: 32 nested tables round trip, deeper ones are refused, and neither side pushes past
    // the end of the Lua stack (the old code: an ASan heap-buffer-overflow on both).
    void nestedTables()
    {
        sol::state lua;
        lua.safe_script(
            "function nest(n) local t = { leaf = true } for i = 1, n - 1 do t = { k = t } end return t end");
        sol::function nest = lua["nest"];
        const std::string deepest = LuaUtil::serialize(nest(32));
        sol::table t = LuaUtil::deserialize(lua, deepest);
        for (int i = 1; i < 32; ++i)
            t = t.get<sol::table>("k");
        CHECK(t.get<bool>("leaf"));
        CHECK(throwsWith([&] { LuaUtil::serialize(nest(33)); }, "Can not serialize more than 32 nested tables"));

        std::string body(1, '\0');
        for (int i = 0; i < 33; ++i)
            body += std::string("\x03\x21k", 3);
        body += std::string("\x02\x01", 2);
        body += std::string(33, '\x04');
        const int top = lua_gettop(lua);
        CHECK(throwsWith(
            [&] { LuaUtil::deserialize(lua, body); }, "Can not deserialize more than 32 nested tables"));
        CHECK(throwsWith([&] { LuaUtil::deserialize(lua, std::string(1, '\0') + std::string(4000, '\x03')); },
            "Can not deserialize more than 32 nested tables"));
        CHECK(lua_gettop(lua) == top); // a refusal leaves nothing on the stack
        CHECK(LuaUtil::deserialize(lua, deepest).get_type() == sol::type::table);
    }
}

int main()
{
    nestedTables();
    std::printf("mwmp_serialization_check: %s (%d failure(s))\n", sFailures ? "FAILED" : "ok", sFailures);
    return sFailures ? 1 : 0;
}
