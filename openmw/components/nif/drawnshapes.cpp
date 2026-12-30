#include "drawnshapes.hpp"

#include <cmath>
#include <unordered_map>

#include <components/misc/strings/algorithm.hpp>

#include "controller.hpp"
#include "data.hpp"
#include "effect.hpp"
#include "niffile.hpp"
#include "node.hpp"
#include "property.hpp"
#include "roundmath.hpp"

namespace Nif
{
    namespace
    {
        struct Walk
        {
            std::vector<DrawnShape> mShapes;
            std::unordered_map<const NiGeometryData*, unsigned> mUses;

            void visit(NiAVObject& object, std::array<double, 9> rotation, std::array<double, 3> translation, bool alpha,
                bool fixed, unsigned depth)
            {
                // Not drawn, as the loader has it (NifOsg: hidden nodes, collision, editor markers, shadows).
                if (depth > 64 || object.isHidden() || object.mRecordType == RC_RootCollisionNode
                    || object.mRecordType == RC_AvoidNode)
                    return;
                const NiTransform& t = object.mTransform;
                std::array<double, 9> r{};
                std::array<double, 3> p = translation;
                for (int i = 0; i < 3; ++i)
                    for (int j = 0; j < 3; ++j)
                    {
                        for (int k = 0; k < 3; ++k)
                            r[3 * i + j] += rotation[3 * i + k] * t.mRotation.mValues[k][j] * t.mScale;
                        p[i] += rotation[3 * i + j] * t.mTranslation[j];
                    }
                for (const auto& property : object.mProperties)
                    if (!property.empty() && property->mRecordType == RC_NiAlphaProperty)
                    {
                        const auto& a = static_cast<const NiAlphaProperty&>(property.get());
                        alpha = a.useAlphaBlending() || a.useAlphaTesting();
                    }
                if (object.mRecordType == RC_NiTriShape)
                {
                    auto& shape = static_cast<NiTriShape&>(object);
                    if (shape.mData.empty() || shape.mData->mRecordType != RC_NiTriShapeData
                        || Misc::StringUtils::ciStartsWith(shape.mName, "shadow")
                        || Misc::StringUtils::ciStartsWith(shape.mName, "tri shadow")
                        || Misc::StringUtils::ciStartsWith(shape.mName, "tri editormarker"))
                        return;
                    ++mUses[shape.mData.getPtr()];
                    mShapes.push_back({ &shape, r, p, alpha, fixed || !Round::even(r) });
                    return;
                }
                if (auto* node = dynamic_cast<NiNode*>(&object))
                    for (auto& child : node->mChildren)
                        if (!child.empty())
                            visit(child.get(), r, p, alpha, fixed || object.mRecordType != RC_NiNode, depth + 1);
            }
        };
    }

    bool standsStill(const NIFFile& file)
    {
        if (file.mVersion > NIFFile::VER_MW)
            return false;
        for (const auto& record : file.mRecords)
            if (const Record* r = record.get(); r != nullptr
                && (dynamic_cast<const NiTimeController*>(r) || dynamic_cast<const NiDynamicEffect*>(r)
                    || dynamic_cast<const NiParticles*>(r) || r->mRecordType == RC_NiSkinInstance))
                return false;
        return true;
    }

    std::vector<DrawnShape> drawnShapes(const NIFFile& file)
    {
        Walk walk;
        for (Record* root : file.mRoots)
            if (auto* object = dynamic_cast<NiAVObject*>(root))
                walk.visit(*object, { 1, 0, 0, 0, 1, 0, 0, 0, 1 }, { 0, 0, 0 }, false, false, 0);
        for (DrawnShape& s : walk.mShapes)
            s.mFixed = s.mFixed || walk.mUses.at(s.mShape->mData.getPtr()) != 1;
        return std::move(walk.mShapes);
    }
}
