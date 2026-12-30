#include "material.hpp"

#include <osg/BlendFunc>
#include <osg/Capability>
#include <osg/Depth>
#include <osg/Fog>
#include <osg/Image>
#include <osg/TexMat>
#include <osg/Texture2D>
#include <osg/Uniform>

#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/util.hpp>
#include <components/settings/values.hpp>
#include <components/shader/shadermanager.hpp>
#include <components/stereo/stereomanager.hpp>

#include <algorithm>
#include <cstdlib>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>

namespace
{
    class BlendmapTexMat
    {
    public:
        static const osg::ref_ptr<osg::TexMat>& value(const int blendmapScale)
        {
            static BlendmapTexMat instance;
            return instance.get(static_cast<float>(blendmapScale));
        }

        const osg::ref_ptr<osg::TexMat>& get(const float blendmapScale)
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            auto texMat = mTexMatMap.find(blendmapScale);
            if (texMat == mTexMatMap.end())
            {
                osg::Matrixf matrix;
                float scale = (blendmapScale / (blendmapScale + 1.f));
                matrix.preMultTranslate(osg::Vec3f(0.5f, 0.5f, 0.f));
                matrix.preMultScale(osg::Vec3f(scale, scale, 1.f));
                matrix.preMultTranslate(osg::Vec3f(-0.5f, -0.5f, 0.f));
                // We need to nudge the blendmap to look like vanilla.
                // This causes visible seams unless the blendmap's resolution is doubled, but Vanilla also doubles the
                // blendmap, apparently.
                matrix.preMultTranslate(osg::Vec3f(1.0f / blendmapScale / 4.0f, -1.0f / blendmapScale / 4.0f, 0.f));

                texMat = mTexMatMap.emplace(blendmapScale, new osg::TexMat(matrix)).first;
            }
            return texMat->second;
        }

    private:
        std::mutex mMutex;
        std::map<float, osg::ref_ptr<osg::TexMat>> mTexMatMap;
    };

#ifdef __EMSCRIPTEN__
    // OT3-923: GLES has no texture matrix (OSG's TexMat::apply does nothing there), so the web
    // shader rewrite reads the units listed in the textureMatrixUniforms define from the flat
    // uniforms osg_TextureMatrix<unit>. One shared uniform per unit and matrix, like the TexMats:
    // passes with the same matrix share the object, so OSG uploads it once per program.
    constexpr const char* sTextureMatrixUnits = "0,1";

    class TexMatUniform
    {
    public:
        static const osg::ref_ptr<osg::Uniform>& value(unsigned int unit, const osg::TexMat* texMat)
        {
            static TexMatUniform instance;
            return instance.get(unit, texMat ? osg::Matrixf(texMat->getMatrix()) : osg::Matrixf());
        }

    private:
        const osg::ref_ptr<osg::Uniform>& get(unsigned int unit, const osg::Matrixf& matrix)
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            std::vector<float> key(matrix.ptr(), matrix.ptr() + 16);
            key.push_back(static_cast<float>(unit));
            auto it = mUniforms.find(key);
            if (it == mUniforms.end())
                it = mUniforms
                         .emplace(std::move(key),
                             new osg::Uniform(("osg_TextureMatrix" + std::to_string(unit)).c_str(), matrix))
                         .first;
            return it->second;
        }

        std::mutex mMutex;
        std::map<std::vector<float>, osg::ref_ptr<osg::Uniform>> mUniforms;
    };
#endif

    class LayerTexMat
    {
    public:
        static const osg::ref_ptr<osg::TexMat>& value(const float layerTileSize)
        {
            static LayerTexMat instance;
            return instance.get(layerTileSize);
        }

        const osg::ref_ptr<osg::TexMat>& get(const float layerTileSize)
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            auto texMat = mTexMatMap.find(layerTileSize);
            if (texMat == mTexMatMap.end())
            {
                texMat = mTexMatMap
                             .insert(std::make_pair(layerTileSize,
                                 new osg::TexMat(osg::Matrix::scale(osg::Vec3f(layerTileSize, layerTileSize, 1.f)))))
                             .first;
            }
            return texMat->second;
        }

    private:
        std::mutex mMutex;
        std::map<float, osg::ref_ptr<osg::TexMat>> mTexMatMap;
    };

    class EqualDepth
    {
    public:
        static const osg::ref_ptr<osg::Depth>& value()
        {
            static EqualDepth instance;
            return instance.mValue;
        }

    private:
        osg::ref_ptr<osg::Depth> mValue;

        EqualDepth()
            : mValue(new SceneUtil::AutoDepth)
        {
            mValue->setFunction(osg::Depth::EQUAL);
        }
    };

    class LequalDepth
    {
    public:
        static const osg::ref_ptr<osg::Depth>& value()
        {
            static LequalDepth instance;
            return instance.mValue;
        }

    private:
        osg::ref_ptr<osg::Depth> mValue;

        LequalDepth()
            : mValue(new SceneUtil::AutoDepth(osg::Depth::LEQUAL))
        {
        }
    };

    class BlendFuncFirst
    {
    public:
        static const osg::ref_ptr<osg::BlendFunc>& value()
        {
            static BlendFuncFirst instance;
            return instance.mValue;
        }

    private:
        osg::ref_ptr<osg::BlendFunc> mValue;

        BlendFuncFirst()
            : mValue(new osg::BlendFunc(osg::BlendFunc::SRC_ALPHA, osg::BlendFunc::ZERO))
        {
        }
    };

    class BlendFunc
    {
    public:
        static const osg::ref_ptr<osg::BlendFunc>& value()
        {
            static BlendFunc instance;
            return instance.mValue;
        }

    private:
        osg::ref_ptr<osg::BlendFunc> mValue;

        BlendFunc()
            : mValue(new osg::BlendFunc(osg::BlendFunc::SRC_ALPHA, osg::BlendFunc::ONE))
        {
        }
    };

    class UniformCollection
    {
    public:
        static const UniformCollection& value()
        {
            static UniformCollection instance;
            return instance;
        }

        osg::ref_ptr<osg::Uniform> mDiffuseMap;
        osg::ref_ptr<osg::Uniform> mBlendMap;
        osg::ref_ptr<osg::Uniform> mNormalMap;
        osg::ref_ptr<osg::Uniform> mColorMode;

        UniformCollection()
            : mDiffuseMap(new osg::Uniform("diffuseMap", 0))
            , mBlendMap(new osg::Uniform("blendMap", 1))
            , mNormalMap(new osg::Uniform("normalMap", 2))
            , mColorMode(new osg::Uniform("colorMode", 2))
        {
        }
    };
}

namespace
{
    // A red-green normal map (e.g. BC5 or R8G8): the shader makes the third axis itself.
    bool isTwoChannel(const osg::Texture2D& map)
    {
        const osg::Image* const image = map.getImage(0);
        if (image == nullptr)
            return false;
        const GLenum format = SceneUtil::computeUnsizedPixelFormat(image->getPixelFormat());
        return format == GL_RG || format == GL_RG_INTEGER;
    }
}

#ifdef __EMSCRIPTEN__
namespace
{
    // OT3-1073: the web draws a chunk's texture layers kLayersPerPass at a time. Upstream draws the
    // chunk once per layer (2.4-3.7 times for a near chunk of the retail land, counted from the
    // masters' VTEX), and every pass runs the whole terrain fragment shader: 32 point lights, the
    // shadow lookup, fog. terrain_layers.frag blends up to four layers' textures by their blendmaps
    // and lights the result once, writing rgb = sum(w_i * tex_i) / W and alpha = W (W = sum of the
    // group's weights); with the first group's SRC_ALPHA, ZERO and the others' SRC_ALPHA, ONE the
    // framebuffer gets sum over groups of W * lit(sum/W) = sum over layers of w_i * lit(tex_i): the
    // multi-pass result (lighting, specular and fog are linear in the colour and the blend weights
    // of a chunk sum to 1), in ceil(n / 4) passes. Retail land layers have no normal, specular or
    // parallax maps; a chunk with any (a mod) keeps the per-layer path, as do composite maps.
    // The normal maps the page makes itself (OT3-1157) go in a group too with [Terrain] web ground one pass: without
    // it, three quarters of the ground's textures have one on mid and high and the land near the player is lit about
    // three times a pixel. A mod's map of two channels is one of these; one of three, or with a height, is not.
    // OMW_TERRAIN_MULTIPASS=1 (the page's ?terrainpasses=multi, QA) forces the per-layer path.
    constexpr std::size_t kLayersPerPass = 4;

    // A group with normal maps takes two textures a layer and one for the weights. A shader of the web may name 16, on
    // every card (engine.cpp counts no more, omw_webgpu.cpp asks for no more). freeUnits is what the shadow maps, the
    // roofs, the sky and the depth leave of them; WebGPU counts two more that the shared shader text names without a
    // unit of their own (lib/core/fragment.glsl: reflectionMap, lastShader). Four layers with two shadow maps are 16.
    // With fewer than two shadow maps no such shader is baked for WebGPU (permutations.mjs generatesMaps), and the
    // nearest one, without maps, would read its weights from the normal maps.
    constexpr std::size_t kNamedWithoutUnit = 2;
    constexpr bool mappedGroupFits(std::size_t layers, int freeUnits)
    {
        return static_cast<int>(2 * std::min(layers, kLayersPerPass) + 1 + kNamedWithoutUnit) <= freeUnits;
    }

    bool groupedLayersApply(const std::vector<Terrain::TextureLayer>& layers,
        const std::vector<osg::ref_ptr<osg::Texture2D>>& blendmaps, bool isComposite, bool esm4terrain, int freeUnits)
    {
        if (isComposite || esm4terrain || layers.size() < 2 || blendmaps.size() != layers.size())
            return false;
        for (const auto& layer : layers)
        {
            if (layer.mSpecular || layer.mParallax)
                return false;
            if (layer.mNormalMap
                && !(Settings::terrain().mWebGroundOnePass && Settings::shadows().mEnableShadows
                    && Settings::shadows().mNumberOfShadowMaps > 1 && isTwoChannel(*layer.mNormalMap)
                    && mappedGroupFits(layers.size(), freeUnits)))
                return false;
        }
        static const bool forcedOff = [] {
            const char* v = std::getenv("OMW_TERRAIN_MULTIPASS");
            return v != nullptr && v[0] == '1';
        }();
        return !forcedOff;
    }

    // The weights of up to four layers in one texture: r, g, b, a = the first to the fourth. getBlendmaps makes one
    // GL_ALPHA image a layer, all of one size.
    osg::ref_ptr<osg::Texture2D> packBlendmaps(
        const std::vector<osg::ref_ptr<osg::Texture2D>>& blendmaps, std::size_t first, std::size_t count)
    {
        const osg::Image& like = *blendmaps[first]->getImage(0);
        osg::ref_ptr<osg::Image> image(new osg::Image);
        image->allocateImage(like.s(), like.t(), 1, GL_RGBA, GL_UNSIGNED_BYTE);
        const std::size_t pixels = static_cast<std::size_t>(like.s()) * like.t();
        std::fill_n(image->data(), pixels * 4, static_cast<unsigned char>(0));
        for (std::size_t k = 0; k < count; ++k)
        {
            const unsigned char* const weights = blendmaps[first + k]->getImage(0)->data();
            for (std::size_t i = 0; i < pixels; ++i)
                image->data()[4 * i + k] = weights[i];
        }
        osg::ref_ptr<osg::Texture2D> texture(new osg::Texture2D(image));
        texture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        texture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
        texture->setResizeNonPowerOfTwoHint(false);
        return texture;
    }

    // For a layer without a normal map: something must be bound to its unit (its layerRelief is 0).
    const osg::ref_ptr<osg::Texture2D>& flatNormalMap()
    {
        static const osg::ref_ptr<osg::Texture2D> texture = [] {
            osg::ref_ptr<osg::Image> image(new osg::Image);
            image->allocateImage(1, 1, 1, GL_RG, GL_UNSIGNED_BYTE);
            std::fill_n(image->data(), 2, static_cast<unsigned char>(128));
            osg::ref_ptr<osg::Texture2D> flat(new osg::Texture2D(image));
            flat->setInternalFormat(GL_RG8);
            flat->setFilter(osg::Texture::MIN_FILTER, osg::Texture::NEAREST);
            flat->setFilter(osg::Texture::MAG_FILTER, osg::Texture::NEAREST);
            return flat;
        }();
        return texture;
    }
}
#endif

namespace Terrain
{
#ifdef __EMSCRIPTEN__
    // OT3-1073: a pass per group of up to kLayersPerPass layers (groupedLayersApply above).
    static std::vector<osg::ref_ptr<osg::StateSet>> createGroupedPasses(Resource::SceneManager* sceneManager,
        const std::vector<TextureLayer>& layers, const std::vector<osg::ref_ptr<osg::Texture2D>>& blendmaps,
        int blendmapScale, float layerTileSize)
    {
        auto& shaderManager = sceneManager->getShaderManager();
        std::vector<osg::ref_ptr<osg::StateSet>> passes;
        const osg::TexMat* layerTexMat = layerTileSize != 1.f ? LayerTexMat::value(layerTileSize).get() : nullptr;
        const osg::TexMat* blendmapTexMat = BlendmapTexMat::value(blendmapScale).get();

        for (std::size_t first = 0; first < layers.size(); first += kLayersPerPass)
        {
            const std::size_t count = std::min(kLayersPerPass, layers.size() - first);
            const bool firstPass = first == 0;
            osg::Vec4f grain; // OT3-2213: which of the group's layers show their own grain
            const bool lastPass = first + count == layers.size();

            osg::ref_ptr<osg::StateSet> stateset(new osg::StateSet);
            stateset->setMode(GL_BLEND, osg::StateAttribute::ON);
            if (sceneManager->getSupportsNormalsRT())
                stateset->setAttribute(new osg::Disablei(GL_BLEND, 1));
            stateset->setRenderBinDetails(firstPass ? 0 : 1, "RenderBin");
            if (firstPass)
            {
                stateset->setAttributeAndModes(BlendFuncFirst::value(), osg::StateAttribute::ON);
                stateset->setAttributeAndModes(LequalDepth::value(), osg::StateAttribute::ON);
            }
            else
            {
                stateset->setAttributeAndModes(BlendFunc::value(), osg::StateAttribute::ON);
                stateset->setAttributeAndModes(EqualDepth::value(), osg::StateAttribute::ON);
            }

            // Layer k of the group: its texture on unit 2k+1 and its blendmap on 2k+2, except the
            // group's first (units 0 and 1, as the per-layer path binds them, with their TexMats).
            // Unit 2 stays the per-layer path's normal map slot. A group with normal maps has all its weights in one
            // texture on unit 1, and layer k's normal map takes the blendmap's place on 2k+2.
            bool mapped = false;
            for (std::size_t k = 0; k < count; ++k)
                mapped = mapped || layers[first + k].mNormalMap;
            osg::Vec4f relief;
            for (std::size_t k = 0; k < count; ++k)
            {
                const unsigned int diffuseUnit = k == 0 ? 0 : static_cast<unsigned int>(2 * k + 1);
                const unsigned int blendUnit = k == 0 ? 1 : static_cast<unsigned int>(2 * k + 2);
                stateset->setTextureAttributeAndModes(diffuseUnit, layers[first + k].mDiffuseMap);
                if (!mapped)
                    stateset->setTextureAttributeAndModes(blendUnit, blendmaps[first + k].get());
                grain[k] = sceneManager->hasSelfGrain(layers[first + k].mDiffuseMap)
                    ? sceneManager->getGrainAmount()
                    : 0.f;
                const std::string suffix = k == 0 ? std::string() : std::to_string(k);
                stateset->addUniform(shaderManager.getConstUniform("diffuseMap" + suffix, static_cast<int>(diffuseUnit)));
                if (!mapped)
                {
                    stateset->addUniform(
                        shaderManager.getConstUniform("blendMap" + suffix, static_cast<int>(blendUnit)));
                    continue;
                }
                const osg::ref_ptr<osg::Texture2D>& normalMap = layers[first + k].mNormalMap;
                const unsigned int normalUnit = static_cast<unsigned int>(2 * k + 2);
                relief[k] = normalMap ? 1.f : 0.f;
                stateset->setTextureAttributeAndModes(normalUnit, normalMap ? normalMap : flatNormalMap());
                stateset->addUniform(shaderManager.getConstUniform("normalMap" + suffix, static_cast<int>(normalUnit)));
            }
            if (mapped)
            {
                stateset->setTextureAttributeAndModes(1, packBlendmaps(blendmaps, first, count));
                stateset->addUniform(UniformCollection::value().mBlendMap);
                stateset->addUniform(new osg::Uniform("layerRelief", relief));
            }
            if (layerTexMat)
                stateset->setTextureAttributeAndModes(0, LayerTexMat::value(layerTileSize), osg::StateAttribute::ON);
            stateset->setTextureAttributeAndModes(1, BlendmapTexMat::value(blendmapScale));
            stateset->addUniform(TexMatUniform::value(0, layerTexMat));
            stateset->addUniform(TexMatUniform::value(1, blendmapTexMat));

            if (grain != osg::Vec4f())
                stateset->addUniform(new osg::Uniform("layerGrain", grain));

            // The vertex shader is the per-layer path's blended layer, byte for byte (same source,
            // same hash, the module WebGPU already has); the fragment shader adds the layer count.
            Shader::ShaderManager::DefineMap defineMap;
            defineMap["normalMap"] = mapped ? "1" : "0";
            defineMap["blendMap"] = "1";
            defineMap["specularMap"] = "0";
            defineMap["parallax"] = "0";
            defineMap["writeNormals"] = lastPass ? "1" : "0";
            defineMap["reconstructNormalZ"] = mapped ? "1" : "0";
            Stereo::shaderStereoDefines(defineMap);
            defineMap["textureMatrixUniforms"] = sTextureMatrixUnits;
            Shader::ShaderManager::DefineMap fragDefines = defineMap;
            fragDefines["layerCount"] = std::to_string(count);
            auto vert = shaderManager.getShader("terrain.vert", defineMap, osg::Shader::VERTEX);
            auto frag = shaderManager.getShader("terrain_layers.frag", fragDefines, osg::Shader::FRAGMENT);
            if (!vert || !frag)
                throw std::runtime_error("failed initializing shader: terrain_layers");
            stateset->setAttributeAndModes(shaderManager.getProgram(std::move(vert), std::move(frag)));
            stateset->addUniform(UniformCollection::value().mColorMode);

            passes.push_back(stateset);
        }
        return passes;
    }
#endif

    std::vector<osg::ref_ptr<osg::StateSet>> createPasses(Resource::SceneManager* sceneManager,
        const std::vector<TextureLayer>& layers, const std::vector<osg::ref_ptr<osg::Texture2D>>& blendmaps,
        int blendmapScale, float layerTileSize, bool isComposite, bool esm4terrain)
    {
#ifdef __EMSCRIPTEN__
        if (groupedLayersApply(layers, blendmaps, isComposite, esm4terrain,
                sceneManager->getShaderManager().getAvailableTextureUnits()))
            return createGroupedPasses(sceneManager, layers, blendmaps, blendmapScale, layerTileSize);
#endif
        auto& shaderManager = sceneManager->getShaderManager();
        std::vector<osg::ref_ptr<osg::StateSet>> passes;

        unsigned int blendmapIndex = 0;
        for (std::vector<TextureLayer>::const_iterator it = layers.begin(); it != layers.end(); ++it)
        {
            bool firstLayer = (it == layers.begin());

            osg::ref_ptr<osg::StateSet> stateset(new osg::StateSet);

            if (!blendmaps.empty())
            {
                stateset->setMode(GL_BLEND, osg::StateAttribute::ON);
                if (sceneManager->getSupportsNormalsRT())
                    stateset->setAttribute(new osg::Disablei(GL_BLEND, 1));
                stateset->setRenderBinDetails(firstLayer ? 0 : 1, "RenderBin");
                if (!firstLayer)
                {
                    stateset->setAttributeAndModes(BlendFunc::value(), osg::StateAttribute::ON);
                    stateset->setAttributeAndModes(EqualDepth::value(), osg::StateAttribute::ON);
                }
                else
                {
                    stateset->setAttributeAndModes(BlendFuncFirst::value(), osg::StateAttribute::ON);
                    stateset->setAttributeAndModes(LequalDepth::value(), osg::StateAttribute::ON);
                }
            }

            stateset->setTextureAttributeAndModes(0, it->mDiffuseMap);
            stateset->addUniform(UniformCollection::value().mDiffuseMap);
            if (!isComposite && sceneManager->hasSelfGrain(it->mDiffuseMap)) // OT3-2213
                stateset->addUniform(new osg::Uniform("selfGrain", sceneManager->getGrainAmount()));

            const osg::TexMat* layerTexMat = nullptr;
            const osg::TexMat* blendmapTexMat = nullptr;
            if (layerTileSize != 1.f)
            {
                layerTexMat = LayerTexMat::value(layerTileSize).get();
                stateset->setTextureAttributeAndModes(0, LayerTexMat::value(layerTileSize), osg::StateAttribute::ON);
            }

            if (!blendmaps.empty())
            {
                osg::ref_ptr<osg::Texture2D> blendmap = blendmaps.at(blendmapIndex++);

                stateset->setTextureAttributeAndModes(1, blendmap.get());
                if (!esm4terrain)
                {
                    blendmapTexMat = BlendmapTexMat::value(blendmapScale).get();
                    stateset->setTextureAttributeAndModes(1, BlendmapTexMat::value(blendmapScale));
                }
                stateset->addUniform(UniformCollection::value().mBlendMap);
            }
#ifdef __EMSCRIPTEN__
            // Both units, always (identity where desktop sets no TexMat): a unit the program lists
            // in textureMatrixUniforms with no uniform set would read a zero matrix (OT3-923).
            stateset->addUniform(TexMatUniform::value(0, layerTexMat));
            stateset->addUniform(TexMatUniform::value(1, blendmapTexMat));
#else
            (void)layerTexMat;
            (void)blendmapTexMat;
#endif
            if (isComposite)
            {
                Shader::ShaderManager::DefineMap compositeDefines{ { "blendMap", !blendmaps.empty() ? "1" : "0" } };
#ifdef __EMSCRIPTEN__
                compositeDefines["textureMatrixUniforms"] = sTextureMatrixUnits;
#endif
                stateset->setAttributeAndModes(shaderManager.getProgram("terrain_composite", compositeDefines));
            }
            else
            {
                bool parallax = it->mNormalMap && it->mParallax;
                bool reconstructNormalZ = false;

                if (it->mNormalMap)
                {
                    stateset->setTextureAttributeAndModes(2, it->mNormalMap);
                    stateset->addUniform(UniformCollection::value().mNormalMap);

                    if (isTwoChannel(*it->mNormalMap))
                    {
                        reconstructNormalZ = true;
                        parallax = false;
                    }
                }

                Shader::ShaderManager::DefineMap defineMap;
                defineMap["normalMap"] = (it->mNormalMap) ? "1" : "0";
                defineMap["blendMap"] = (!blendmaps.empty()) ? "1" : "0";
                defineMap["specularMap"] = it->mSpecular ? "1" : "0";
                defineMap["parallax"] = parallax ? "1" : "0";
                defineMap["writeNormals"] = (it == layers.end() - 1) ? "1" : "0";
                defineMap["reconstructNormalZ"] = reconstructNormalZ ? "1" : "0";
                Stereo::shaderStereoDefines(defineMap);
#ifdef __EMSCRIPTEN__
                defineMap["textureMatrixUniforms"] = sTextureMatrixUnits;
#endif

                stateset->setAttributeAndModes(shaderManager.getProgram("terrain", defineMap));
                stateset->addUniform(UniformCollection::value().mColorMode);
            }

            passes.push_back(stateset);
        }
        return passes;
    }

}
