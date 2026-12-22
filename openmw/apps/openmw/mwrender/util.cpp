#include "util.hpp"

#include <algorithm>

#include <osg/Image>
#include <osg/Node>
#include <osg/StateSet>
#include <osg/Texture2D>
#include <osg/Uniform>
#include <osg/ValueObject>

#include <components/misc/resourcehelpers.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/texturetype.hpp>
#include <components/sceneutil/visitor.hpp>
#include <components/settings/values.hpp>
#include <components/shader/shadermanager.hpp>

namespace MWRender
{
    namespace
    {
        struct TextureOverrideVisitor : osg::NodeVisitor
        {
            explicit TextureOverrideVisitor(VFS::Path::NormalizedView texture, Resource::ResourceSystem* resourcesystem)
                : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
                , mTexture(texture)
                , mResourcesystem(resourcesystem)
            {
            }

            void apply(osg::Node& node) override
            {
                int index = 0;
                if (node.getUserValue("overrideFx", index))
                {
                    if (index == 1)
                        overrideTexture(mTexture, mResourcesystem, node);
                }
                traverse(node);
            }

            VFS::Path::NormalizedView mTexture;
            Resource::ResourceSystem* mResourcesystem;
        };
    }

    void overrideFirstRootTexture(
        VFS::Path::NormalizedView texture, Resource::ResourceSystem* resourceSystem, osg::Node& node)
    {
        TextureOverrideVisitor overrideVisitor(texture, resourceSystem);
        node.accept(overrideVisitor);
    }

    void overrideTexture(VFS::Path::NormalizedView texture, Resource::ResourceSystem* resourceSystem, osg::Node& node)
    {
        if (texture.empty())
            return;
        const VFS::Path::Normalized correctedTexture
            = Misc::ResourceHelpers::correctTexturePath(texture, *resourceSystem->getVFS());
        // Not sure if wrap settings should be pulled from the overridden texture?
        osg::ref_ptr<osg::Texture2D> tex
            = new osg::Texture2D(resourceSystem->getImageManager()->getImage(correctedTexture));
        tex->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        tex->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
        resourceSystem->getSceneManager()->applyFilterSettings(tex);

        osg::ref_ptr<osg::StateSet> stateset;
        if (const osg::StateSet* const src = node.getStateSet())
            stateset = new osg::StateSet(*src, osg::CopyOp::SHALLOW_COPY);
        else
            stateset = new osg::StateSet;

        stateset->setTextureAttribute(0, tex, osg::StateAttribute::OVERRIDE);
        stateset->setTextureAttribute(0, new SceneUtil::TextureType("diffuseMap"), osg::StateAttribute::OVERRIDE);

        node.setStateSet(stateset);
    }

    void bindNoSky(osg::StateSet& stateset, Shader::ShaderManager& shaderManager)
    {
        const Shader::ShaderManager::DefineMap defines = shaderManager.getGlobalDefines();
        const auto blending = defines.find("skyBlending");
        if (blending == defines.end() || blending->second != "1")
            return;
        osg::ref_ptr<osg::Image> image = new osg::Image;
        image->allocateImage(1, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE);
        std::fill_n(image->data(), 4, static_cast<unsigned char>(255));
        osg::ref_ptr<osg::Texture2D> texture = new osg::Texture2D(image);
        texture->setName("omw-no-sky");
        const int unit = shaderManager.reserveGlobalTextureUnits(Shader::ShaderManager::Slot::SkyTexture); // the root's
        stateset.setTextureAttribute(unit, texture);
        stateset.addUniform(new osg::Uniform("sky", unit));
    }

    bool shouldAddMSAAIntermediateTarget()
    {
        return Settings::shaders().mAntialiasAlphaTest && Settings::video().mAntialiasing > 1;
    }

    bool shouldConvertAlphaTestToAlphaToCoverage()
    {
#if defined(__EMSCRIPTEN__)
        // OT3-1601: never on the web, either renderer. A2C makes alphaTest() (lib/material/alpha.glsl)
        // RETURN a coverage alpha instead of discarding, so the cut-out is only made by the sample
        // mask. (1) WebGL2, the dual engine's default: PostProcessor renders the scene single-sample
        // on Emscripten (effectiveSamples = 1, postprocessor.cpp), so GL ignores the A2C mode and the
        // leaf cards' transparent texels draw opaque -- the solid dark quads of s1010/s1013 msaa.
        // (2) WebGPU: the bake has the alphaToCoverage=1 module only for GEQUAL (permutations.mjs
        // 'alpha-tested+a2c'); retail flora is GREATER, so its fragment is a "[gpu] wgsl miss" and
        // the leaves are not drawn. Plain alpha test is correct on both, MSAA or not.
        return false;
#else
        return shouldAddMSAAIntermediateTarget();
#endif
    }
}
