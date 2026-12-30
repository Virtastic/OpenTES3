// OT3-2211: as much of the Lua C API and of sol as openmw/apps/openmw/mwlua/objectcache.cpp uses, so that file
// can be compiled and run without either library. Tables, the stack and weak values behave as in Lua, except
// that a userdata nobody holds is gone at once, not at the next collection.
#pragma once
#include <cstring>
#include <map>
#include <memory>
#include <stdexcept>
#include <tuple>
#include <type_traits>
#include <vector>

struct FakeBox
{
    virtual ~FakeBox() = default;
};
template <class T>
struct FakeBoxOf final : FakeBox
{
    T mValue;
    explicit FakeBoxOf(const T& v)
        : mValue(v)
    {
    }
};
struct FakeTable;
struct FakeValue
{
    enum Kind { Nil, Number, Light, Table, User } mKind = Nil;
    double mNumber = 0;
    const void* mLight = nullptr;
    std::shared_ptr<FakeTable> mTable;
    std::shared_ptr<FakeBox> mUser;

    static FakeValue number(double v) { FakeValue r; r.mKind = Number; r.mNumber = v; return r; }
    static FakeValue light(const void* v) { FakeValue r; r.mKind = Light; r.mLight = v; return r; }
    static FakeValue table(std::shared_ptr<FakeTable> v) { FakeValue r; r.mKind = Table; r.mTable = std::move(v); return r; }
    static FakeValue user(std::shared_ptr<FakeBox> v) { FakeValue r; r.mKind = User; r.mUser = std::move(v); return r; }
};
struct FakeTable
{
    using Key = std::tuple<int, double, const void*>;
    struct Slot
    {
        FakeValue mValue;
        std::weak_ptr<FakeBox> mWeak;
    };
    std::map<Key, Slot> mSlots;
    bool mWeakValues = false; // its metatable says __mode = "v"
    bool mModeV = false; // it is such a metatable

    static Key key(const FakeValue& k)
    {
        if (k.mKind != FakeValue::Number && k.mKind != FakeValue::Light)
            throw std::logic_error("a key of a kind these stubs do not know");
        return { k.mKind, k.mNumber, k.mLight };
    }
    FakeValue get(const FakeValue& k) const
    {
        const auto it = mSlots.find(key(k));
        if (it == mSlots.end())
            return {};
        if (it->second.mValue.mKind != FakeValue::Nil)
            return it->second.mValue;
        std::shared_ptr<FakeBox> held = it->second.mWeak.lock();
        return held ? FakeValue::user(std::move(held)) : FakeValue();
    }
    void set(const FakeValue& k, const FakeValue& v)
    {
        if (v.mKind == FakeValue::Nil)
            mSlots.erase(key(k));
        else if (mWeakValues && v.mKind == FakeValue::User)
            mSlots[key(k)] = Slot{ {}, v.mUser };
        else
            mSlots[key(k)] = Slot{ v, {} };
    }
};

struct lua_State
{
    std::vector<FakeValue> mStack;
    std::shared_ptr<FakeTable> mRegistry = std::make_shared<FakeTable>();
};
inline constexpr int LUA_REGISTRYINDEX = -1001000;

inline std::size_t fakeIndex(lua_State* L, int i)
{
    const int at = i > 0 ? i - 1 : static_cast<int>(L->mStack.size()) + i;
    if (at < 0 || at >= static_cast<int>(L->mStack.size()))
        throw std::logic_error("outside the stack");
    return static_cast<std::size_t>(at);
}
inline FakeTable& fakeTableAt(lua_State* L, int i)
{
    FakeTable* t = i == LUA_REGISTRYINDEX ? L->mRegistry.get() : L->mStack[fakeIndex(L, i)].mTable.get();
    if (!t)
        throw std::logic_error("not a table");
    return *t;
}
inline int lua_gettop(lua_State* L) { return static_cast<int>(L->mStack.size()); }
inline void lua_pop(lua_State* L, int n)
{
    for (; n > 0; --n)
        L->mStack.erase(L->mStack.begin() + static_cast<std::ptrdiff_t>(fakeIndex(L, -1)));
}
inline void lua_remove(lua_State* L, int i) { L->mStack.erase(L->mStack.begin() + static_cast<std::ptrdiff_t>(fakeIndex(L, i))); }
inline bool lua_istable(lua_State* L, int i) { return L->mStack[fakeIndex(L, i)].mKind == FakeValue::Table; }
inline bool lua_isnil(lua_State* L, int i) { return L->mStack[fakeIndex(L, i)].mKind == FakeValue::Nil; }
inline void lua_pushnumber(lua_State* L, double v) { L->mStack.push_back(FakeValue::number(v)); }
inline void lua_pushlightuserdata(lua_State* L, void* v) { L->mStack.push_back(FakeValue::light(v)); }
inline void lua_pushvalue(lua_State* L, int i)
{
    const FakeValue v = L->mStack[fakeIndex(L, i)];
    L->mStack.push_back(v);
}
inline void lua_rawget(lua_State* L, int i)
{
    const FakeValue v = fakeTableAt(L, i).get(L->mStack.back());
    L->mStack.back() = v;
}
inline void lua_rawset(lua_State* L, int i)
{
    FakeTable& t = fakeTableAt(L, i);
    t.set(L->mStack[fakeIndex(L, -2)], L->mStack[fakeIndex(L, -1)]);
    lua_pop(L, 2);
}

namespace sol
{
    struct metatable_key_t
    {
    };
    inline constexpr metatable_key_t metatable_key{};
    struct nil_t
    {
    };
    inline constexpr nil_t nil{};
    struct lightuserdata_value
    {
        void* mValue;
        explicit lightuserdata_value(void* v)
            : mValue(v)
        {
        }
    };

    class table
    {
    public:
        table(lua_State* L, std::shared_ptr<FakeTable> t)
            : mState(L)
            , mTable(std::move(t))
        {
        }
        static table create(lua_State* L) { return table(L, std::make_shared<FakeTable>()); }
        static table create_with(lua_State* L, const char* key, const char* value)
        {
            table r = create(L);
            r.mTable->mModeV = !std::strcmp(key, "__mode") && !std::strcmp(value, "v");
            return r;
        }
        struct Metatable
        {
            FakeTable& mOf;
            void operator=(const table& meta) { mOf.mWeakValues = meta.mTable->mModeV; }
        };
        Metatable operator[](metatable_key_t) { return Metatable{ *mTable }; }
        void raw_set(const lightuserdata_value& k, const table& v) { mTable->set(FakeValue::light(k.mValue), FakeValue::table(v.mTable)); }
        void raw_set(const lightuserdata_value& k, nil_t) { mTable->set(FakeValue::light(k.mValue), {}); }
        int push() const
        {
            mState->mStack.push_back(FakeValue::table(mTable));
            return 1;
        }

    private:
        lua_State* mState;
        std::shared_ptr<FakeTable> mTable;
    };

    class state_view
    {
    public:
        explicit state_view(lua_State* L)
            : mState(L)
        {
        }
        table registry() const { return table(mState, mState->mRegistry); }

    private:
        lua_State* mState;
    };

    namespace detail
    {
        template <class T>
        struct as_value_tag
        {
            using type = T;
        };
    }

    namespace stack
    {
        template <class T, class = void>
        struct unqualified_pusher;

        // A new userdata, past the specialisation above.
        template <class Tag, class V>
            requires std::is_same_v<Tag, detail::as_value_tag<V>>
        int push(lua_State* L, const V& v)
        {
            L->mStack.push_back(FakeValue::user(std::make_shared<FakeBoxOf<V>>(v)));
            return 1;
        }
        template <class V>
        int push(lua_State* L, const V& v)
        {
            return unqualified_pusher<V>::push(L, v);
        }
        // Throws where the userdata is of another kind.
        template <class T>
        T get(lua_State* L, int i)
        {
            return dynamic_cast<FakeBoxOf<std::remove_cvref_t<T>>&>(*L->mStack[fakeIndex(L, i)].mUser).mValue;
        }
    }
}
