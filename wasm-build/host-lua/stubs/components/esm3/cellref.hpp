// OT3-2211, for objectcache_test.cpp: an object's reference is only its number here.
#pragma once
#include <components/esm/formid.hpp>

namespace ESM
{
    using RefNum = FormId;
    struct CellRef
    {
        RefNum mRefNum;
    };
}
