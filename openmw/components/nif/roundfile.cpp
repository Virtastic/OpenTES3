#include "roundfile.hpp"

#include "data.hpp"
#include "drawnshapes.hpp"
#include "niffile.hpp"
#include "node.hpp"

namespace Nif
{
    namespace
    {
        constexpr std::size_t sMostTriangles = 6000;
    }

    RoundedFile roundFile(const NIFFile& file)
    {
        RoundedFile out;
        if (!mayRound(file.mPath.value()) || !standsStill(file))
            return out;
        const std::vector<DrawnShape> drawn = drawnShapes(file);
        std::vector<RoundPart> parts;
        std::vector<const NiTriShape*> shapes;
        std::size_t triangles = 0;
        for (const DrawnShape& p : drawn)
        {
            const auto& data = static_cast<const NiTriShapeData&>(p.mShape->mData.get());
            if (data.mNormals.size() != data.mVertices.size() || data.mVertices.empty())
                return out; // cannot hold its neighbours' edges
            RoundPart part;
            part.mVertices = &data.mVertices;
            part.mNormals = &data.mNormals;
            part.mTriangles = &data.mTriangles;
            part.mRotation = p.mRotation;
            part.mTranslation = p.mTranslation;
            part.mFixed = p.mFixed || p.mAlpha;
            parts.push_back(part);
            shapes.push_back(p.mShape);
            triangles += data.mTriangles.size() / 3;
        }
        if (triangles > sMostTriangles)
            return out;
        std::vector<RoundedShape> rounded = roundOutlines(parts);
        for (std::size_t i = 0; i < rounded.size(); ++i)
            if (!rounded[i].empty())
                out.emplace(shapes[i], std::move(rounded[i]));
        return out;
    }

    std::size_t addedVertices(const RoundedFile& rounded)
    {
        std::size_t n = 0;
        for (const auto& [geometry, shape] : rounded)
            n += shape.mAdded.size();
        return n;
    }
}
