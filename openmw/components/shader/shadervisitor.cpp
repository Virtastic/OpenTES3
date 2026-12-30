// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "shadervisitor.hpp"

#include <array>
#include <set>
#include <string>
#include <unordered_map>
#include <unordered_set>

#include <osg/AlphaFunc>
#include <osg/BlendFunc>
#include <osg/ColorMaski>
#include <osg/GLExtensions>
#include <osg/Geometry>
#include <osg/Material>
#include <osg/Multisample>
#include <osg/TexMat>
#include <osg/Texture>
#include <osg/Uniform>
#include <osg/ValueObject>

#include <osgParticle/ParticleSystem>

#include <osgUtil/TangentSpaceGenerator>

#include <components/debug/debuglog.hpp>
#include <components/misc/osguservalues.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/materials.hpp>
#include <components/sceneutil/glextensions.hpp>
#include <components/sceneutil/morphgeometry.hpp>
#include <components/sceneutil/pbrlite.hpp>
#include <components/sceneutil/riggeometry.hpp>
#include <components/sceneutil/riggeometryosgaextension.hpp>
#include <components/sceneutil/softrim.hpp>
#include <components/sceneutil/texturetype.hpp>
#include <components/sceneutil/util.hpp>
#include <components/sceneutil/whitewater.hpp>
#include <components/settings/values.hpp>
#include <components/stereo/stereomanager.hpp>
#include <components/vfs/manager.hpp>

#include "removedalphafunc.hpp"
#include "shadermanager.hpp"
#include "tangents.hpp"

namespace Shader
{
    /**
     * Miniature version of osg::StateSet used to track state added by the shader visitor which should be ignored when
     * it's applied a second time, and removed when shaders are removed.
     * Actual StateAttributes aren't kept as they're recoverable from the StateSet this is attached to - we just want
     * the TypeMemberPair as that uniquely identifies which of those StateAttributes it was we're tracking.
     * Not all StateSet features have been added yet - we implement an equivalently-named method to each of the StateSet
     * methods called in createProgram, and implement new ones as they're needed.
     */
    class AddedState : public osg::Object
    {
    public:
        AddedState() = default;
        AddedState(const AddedState& rhs, const osg::CopyOp& copyOp)
            : osg::Object(rhs, copyOp)
            , mUniforms(rhs.mUniforms)
            , mModes(rhs.mModes)
            , mAttributes(rhs.mAttributes)
            , mTextureModes(rhs.mTextureModes)
        {
        }

        void addUniform(const std::string& name) { mUniforms.emplace(name); }
        void setMode(osg::StateAttribute::GLMode mode) { mModes.emplace(mode); }
        void setAttribute(osg::StateAttribute::TypeMemberPair typeMemberPair) { mAttributes.emplace(typeMemberPair); }

        void setAttribute(const osg::StateAttribute* attribute) { mAttributes.emplace(attribute->getTypeMemberPair()); }
        template <typename T>
        void setAttribute(osg::ref_ptr<T> attribute)
        {
            setAttribute(attribute.get());
        }

        void setAttributeAndModes(const osg::StateAttribute* attribute)
        {
            setAttribute(attribute);
            InterrogateModesHelper helper(this);
            attribute->getModeUsage(helper);
        }
        template <typename T>
        void setAttributeAndModes(osg::ref_ptr<T> attribute)
        {
            setAttributeAndModes(attribute.get());
        }

        void setTextureMode(unsigned int unit, osg::StateAttribute::GLMode mode) { mTextureModes[unit].emplace(mode); }
        void setTextureAttribute(int unit, osg::StateAttribute::TypeMemberPair typeMemberPair)
        {
            mTextureAttributes[unit].emplace(typeMemberPair);
        }

        void setTextureAttribute(unsigned int unit, const osg::StateAttribute* attribute)
        {
            mTextureAttributes[unit].emplace(attribute->getTypeMemberPair());
        }
        template <typename T>
        void setTextureAttribute(unsigned int unit, osg::ref_ptr<T> attribute)
        {
            setTextureAttribute(unit, attribute.get());
        }

        void setTextureAttributeAndModes(unsigned int unit, const osg::StateAttribute* attribute)
        {
            setTextureAttribute(unit, attribute);
            InterrogateModesHelper helper(this, unit);
            attribute->getModeUsage(helper);
        }
        template <typename T>
        void setTextureAttributeAndModes(unsigned int unit, osg::ref_ptr<T> attribute)
        {
            setTextureAttributeAndModes(unit, attribute.get());
        }

        bool hasUniform(const std::string& name) { return mUniforms.count(name); }
        bool hasMode(osg::StateAttribute::GLMode mode) { return mModes.count(mode); }
        bool hasAttribute(const osg::StateAttribute::TypeMemberPair& typeMemberPair)
        {
            return mAttributes.count(typeMemberPair);
        }
        bool hasAttribute(osg::StateAttribute::Type type, unsigned int member)
        {
            return hasAttribute(osg::StateAttribute::TypeMemberPair(type, member));
        }
        bool hasTextureMode(int unit, osg::StateAttribute::GLMode mode)
        {
            auto it = mTextureModes.find(unit);
            if (it == mTextureModes.cend())
                return false;

            return it->second.count(mode);
        }

        const std::set<osg::StateAttribute::TypeMemberPair>& getAttributes() { return mAttributes; }
        const std::unordered_map<unsigned int, std::set<osg::StateAttribute::TypeMemberPair>>& getTextureAttributes()
        {
            return mTextureAttributes;
        }

        bool empty()
        {
            return mUniforms.empty() && mModes.empty() && mAttributes.empty() && mTextureModes.empty()
                && mTextureAttributes.empty();
        }

        META_Object(Shader, AddedState)

    private:
        class InterrogateModesHelper : public osg::StateAttribute::ModeUsage
        {
        public:
            InterrogateModesHelper(AddedState* tracker, unsigned int textureUnit = 0)
                : mTracker(tracker)
                , mTextureUnit(textureUnit)
            {
            }
            void usesMode(osg::StateAttribute::GLMode mode) override { mTracker->setMode(mode); }
            void usesTextureMode(osg::StateAttribute::GLMode mode) override
            {
                mTracker->setTextureMode(mTextureUnit, mode);
            }

        private:
            AddedState* mTracker;
            unsigned int mTextureUnit;
        };

        using ModeSet = std::unordered_set<osg::StateAttribute::GLMode>;
        using AttributeSet = std::set<osg::StateAttribute::TypeMemberPair>;

        std::unordered_set<std::string> mUniforms;
        ModeSet mModes;
        AttributeSet mAttributes;
        std::unordered_map<unsigned int, ModeSet> mTextureModes;
        std::unordered_map<unsigned int, AttributeSet> mTextureAttributes;
    };

    ShaderVisitor::ShaderRequirements::ShaderRequirements()
        : mColorMode(0)
        , mMaterialOverridden(false)
        , mAlphaTestOverridden(false)
        , mAlphaBlendOverridden(false)
        , mAlphaFunc(GL_ALWAYS)
        , mAlphaRef(1.0)
        , mAlphaBlend(false)
        , mBlendFuncOverridden(false)
        , mAdditiveBlending(false)
        , mDiffuseHeight(false)
        , mNormalHeight(false)
        , mReconstructNormalZ(false)
        , mTexStageRequiringTangents(-1)
        , mSoftParticles(false)
        , mNode(nullptr)
    {
    }

    ShaderVisitor::ShaderVisitor(
        ShaderManager& shaderManager, Resource::ImageManager& imageManager, const std::string& defaultShaderPrefix)
        : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        , mAllowedToModifyStateSets(true)
        , mAutoUseNormalMaps(false)
        , mAutoUseSpecularMaps(false)
        , mConvertAlphaTestToAlphaToCoverage(false)
        , mAdjustCoverageForAlphaTest(false)
        , mSupportsNormalsRT(false)
        , mShaderManager(shaderManager)
        , mImageManager(imageManager)
        , mDefaultShaderPrefix(defaultShaderPrefix)
    {
    }

    void ShaderVisitor::apply(osg::Node& node)
    {
        bool needPop = false;
        if (node.getStateSet() || mRequirements.empty())
        {
            needPop = true;
            pushRequirements(node);
            if (node.getStateSet())
                applyStateSet(node.getStateSet(), node);
        }
        traverse(node);
        if (needPop)
            popRequirements();
    }

    osg::StateSet* getWritableStateSet(osg::Node& node)
    {
        if (!node.getStateSet())
            return node.getOrCreateStateSet();

        osg::ref_ptr<osg::StateSet> newStateSet = new osg::StateSet(*node.getStateSet(), osg::CopyOp::SHALLOW_COPY);
        node.setStateSet(newStateSet);
        return newStateSet.get();
    }

    osg::UserDataContainer* getWritableUserDataContainer(osg::Object& object)
    {
        if (!object.getUserDataContainer())
            return object.getOrCreateUserDataContainer();

        osg::ref_ptr<osg::UserDataContainer> newUserData
            = static_cast<osg::UserDataContainer*>(object.getUserDataContainer()->clone(osg::CopyOp::SHALLOW_COPY));
        object.setUserDataContainer(newUserData);
        return newUserData.get();
    }

    osg::StateSet* getRemovedState(osg::StateSet& stateSet)
    {
        if (!stateSet.getUserDataContainer())
            return nullptr;

        return static_cast<osg::StateSet*>(stateSet.getUserDataContainer()->getUserObject("removedState"));
    }

    void updateRemovedState(osg::UserDataContainer& userData, osg::StateSet* removedState)
    {
        unsigned int index = userData.getUserObjectIndex("removedState");
        if (index < userData.getNumUserObjects())
            userData.setUserObject(index, removedState);
        else
            userData.addUserObject(removedState);
        removedState->setName("removedState");
    }

    AddedState* getAddedState(osg::StateSet& stateSet)
    {
        if (!stateSet.getUserDataContainer())
            return nullptr;

        return static_cast<AddedState*>(stateSet.getUserDataContainer()->getUserObject("addedState"));
    }

    void updateAddedState(osg::UserDataContainer& userData, AddedState* addedState)
    {
        unsigned int index = userData.getUserObjectIndex("addedState");
        if (index < userData.getNumUserObjects())
            userData.setUserObject(index, addedState);
        else
            userData.addUserObject(addedState);
        addedState->setName("addedState");
    }

    // This list is used both for detecting known texture types (including added normal maps etc.) and setting the
    // shader defines. Normal maps and normal height maps both get sent to the shader as a normal map, so the latter
    // must be detected separately.
    // OT3-1170: glowMap is the enchantment glow (SceneUtil::addEnchantedGlow), apart from envMap.
    const char* defaultTextures[] = { "diffuseMap", "normalMap", "emissiveMap", "darkMap", "detailMap", "envMap",
        "specularMap", "decalMap", "bumpMap", "glossMap", "glowMap" };
    // OT3-1242 (WF0): a map the visitor adds (auto use object normal / specular maps) gets a new unit
    // and UV set 0 but no TexMat: a NIF UVController was built at load for the units bound then, so
    // under a scrolling diffuse (waterfalls, lava, force fields) the relief stood still while the
    // colour flowed. A normal or specular map with no TexMat of its own on a drawable whose diffuse
    // has one reads the diffuse's coordinates (objects.vert normalMapFollowsDiffuse): it is named
    // after the diffuse, so it is authored for its UVs. Decided from the final requirements, so a
    // second visit (recreateShaders), which finds the added map as an ordinary one, decides alike.
    bool mapFollowsDiffuse(const std::map<int, std::string>& textures, unsigned int texMatUnits, std::string_view name)
    {
        int diffuseUnit = -1, mapUnit = -1;
        for (const auto& [unit, texName] : textures)
        {
            if (texName == "diffuseMap")
                diffuseUnit = unit;
            else if (texName == name)
                mapUnit = unit;
        }
        const auto hasTexMat = [&](int unit) { return unit >= 0 && unit < 32 && (texMatUnits & (1u << unit)) != 0; };
        return mapUnit >= 0 && hasTexMat(diffuseUnit) && !hasTexMat(mapUnit);
    }

    bool isTextureNameRecognized(std::string_view name)
    {
        if (std::find(std::begin(defaultTextures), std::end(defaultTextures), name) != std::end(defaultTextures))
            return true;
        else
            return name == "normalHeightMap";
    }

    void ShaderVisitor::applyStateSet(osg::ref_ptr<osg::StateSet> stateset, osg::Node& node)
    {
        osg::StateSet* writableStateSet = nullptr;
        if (mAllowedToModifyStateSets)
            writableStateSet = node.getStateSet();
        const osg::StateSet::TextureAttributeList& texAttributes = stateset->getTextureAttributeList();

        bool softEffect = false;
        if (node.getUserValue(Misc::OsgUserValues::sXSoftEffect, softEffect) && softEffect)
            mRequirements.back().mSoftParticles = true;

        // Make sure to disregard any state that came from a previous call to createProgram
        osg::ref_ptr<AddedState> addedState = getAddedState(*stateset);

        if (!texAttributes.empty())
        {
            // OT3-924: units with a texture matrix (GLES applies no TexMat, see createProgram).
            for (unsigned int unit = 0; unit < texAttributes.size() && unit < 32; ++unit)
            {
                const auto* texMat = static_cast<const osg::TexMat*>(
                    stateset->getTextureAttribute(unit, osg::StateAttribute::TEXMAT));
                if (!texMat)
                    continue;
                mRequirements.back().mTexMatUnits |= 1u << unit;
#ifdef __EMSCRIPTEN__
                // A unit the program lists must always have its uniform set (unset = a zero
                // matrix), and it must sit beside the TexMat so a controller's stateset above it
                // (UVController::setDefaults) overrides it as the TexMat is overridden. Owners that
                // animate their TexMat (UVController, CloudUpdater) add and update their own.
                const std::string name = "osg_TextureMatrix" + std::to_string(unit);
                if (!stateset->getUniform(name))
                {
                    if (!writableStateSet)
                        writableStateSet = getWritableStateSet(node);
                    writableStateSet->addUniform(new osg::Uniform(name.c_str(), osg::Matrixf(texMat->getMatrix())));
                }
#endif
            }

            const osg::Texture* diffuseMap = nullptr;
            const osg::Texture* normalMap = nullptr;
            const osg::Texture* specularMap = nullptr;
            const osg::Texture* bumpMap = nullptr;
            for (unsigned int unit = 0; unit < texAttributes.size(); ++unit)
            {
                const osg::StateAttribute* attr = stateset->getTextureAttribute(unit, osg::StateAttribute::TEXTURE);
                if (attr)
                {
                    // If textures ever get removed in createProgram, expand this to check we're operating on main
                    // texture attribute list rather than the removed list
                    if (addedState && addedState->hasTextureMode(unit, GL_TEXTURE_2D))
                        continue;

                    const osg::Texture* texture = attr->asTexture();
                    if (texture)
                    {
                        std::string texName = SceneUtil::getTextureType(*stateset, *texture, unit);
                        if ((texName.empty() || !isTextureNameRecognized(texName)) && unit == 0)
                            texName = "diffuseMap";

                        if (texName == "normalHeightMap")
                        {
                            mRequirements.back().mNormalHeight = true;
                            texName = "normalMap";
                        }

                        if (!texName.empty())
                        {
                            mRequirements.back().mTextures[unit] = texName;
                            if (texName == "normalMap")
                            {
                                mRequirements.back().mTexStageRequiringTangents = unit;
                                normalMap = texture;
                            }
                            else if (texName == "diffuseMap")
                            {
                                int applyMode;
                                // Oblivion parallax
                                if (node.getUserValue("applyMode", applyMode) && applyMode == 4)
                                {
                                    mRequirements.back().mDiffuseHeight = true;
                                    mRequirements.back().mTexStageRequiringTangents = unit;
                                }
                                diffuseMap = texture;
                            }
                            else if (texName == "specularMap")
                                specularMap = texture;
                            else if (texName == "bumpMap")
                            {
                                bumpMap = texture;
                            }
                        }
                        else
                            Log(Debug::Error) << "ShaderVisitor encountered unknown texture " << texture;
                    }
                }
            }

            // OT3-1181: the diffuse texture's material class (materials.yaml) as two uniforms; the
            // root state set carries the default (SceneUtil::addPbrLiteDefaults), so a texture of the
            // default class costs nothing. matF0 = (f0 rgb, glass), matParams = (roughness with the
            // grit floor and M2's painted bump, metal, painted scale, wet).
            if (mPbrLite && diffuseMap != nullptr && diffuseMap->getImage(0))
            {
                const Resource::Material m
                    = Resource::sharedMaterials(mImageManager.getVFS()).lookup(diffuseMap->getImage(0)->getFileName());
                osg::Vec4f f0(m.mF0[0], m.mF0[1], m.mF0[2], m.mGlass ? 1.f : 0.f);
                osg::Vec4f params(Resource::effectiveRoughness(m, mPbrPainted), m.mMetal,
                    Resource::effectivePainted(m, mPbrPainted), m.mWet ? 1.f : 0.f);
                // OT3-1264: falling water lets light through and glints. Written where it changes, in both directions,
                // as selfGrain below.
                const float white = mWhiteWater ? SceneUtil::WhiteWater::amount(
                                        Resource::MaterialTable::baseName(diffuseMap->getImage(0)->getFileName()))
                                                : 0.f;
                if (white > 0.f)
                {
                    constexpr float f = SceneUtil::WhiteWater::sReflectance;
                    f0 = osg::Vec4f(f, f, f, 0.f);
                    params = osg::Vec4f(SceneUtil::WhiteWater::sRoughness, 0.f, 1.f, 0.f);
                }
                const bool whiteChanged = white != mRequirements.back().mWhiteWater;
                if (whiteChanged)
                {
                    if (!writableStateSet)
                        writableStateSet = getWritableStateSet(node);
                    writableStateSet->addUniform(new osg::Uniform("whiteWater", white));
                    mRequirements.back().mWhiteWater = white;
                }
                // A plain part below a fall takes back the fall's material as well.
                if (whiteChanged || f0 != SceneUtil::kPbrDefaultF0 || params != SceneUtil::kPbrDefaultParams)
                {
                    if (!writableStateSet)
                        writableStateSet = getWritableStateSet(node);
                    writableStateSet->addUniform(new osg::Uniform("matF0", f0));
                    writableStateSet->addUniform(new osg::Uniform("matParams", params));
                }
            }

            // OT3-2213: an even material shows its own grain up close (0 at the scene root).
            // Written only where it changes, but in both directions: a uniform reaches everything below its node, so
            // a part with a texture of its own under a listed one has to take it back.
            if (mSelfGrain && diffuseMap != nullptr)
            {
                const bool grain = diffuseMap->getImage(0)
                    && Resource::sharedMaterials(mImageManager.getVFS())
                           .hasGrain(diffuseMap->getImage(0)->getFileName());
                if (grain != mRequirements.back().mGrain)
                {
                    // One amount for the whole session: the settings are read at startup.
                    static const osg::ref_ptr<osg::Uniform> sGrainOn = new osg::Uniform("selfGrain", mGrainAmount);
                    static const osg::ref_ptr<osg::Uniform> sGrainOff = new osg::Uniform("selfGrain", 0.f);
                    if (!writableStateSet)
                        writableStateSet = getWritableStateSet(node);
                    writableStateSet->addUniform(grain ? sGrainOn : sGrainOff);
                    mRequirements.back().mGrain = grain;
                }
            }

            if (mAutoUseNormalMaps && diffuseMap != nullptr && normalMap == nullptr && diffuseMap->getImage(0))
            {
                std::string normalMapFileName = diffuseMap->getImage(0)->getFileName();

                osg::ref_ptr<osg::Image> image;
                bool normalHeight = false;
                std::string normalHeightMap = normalMapFileName;
                Misc::StringUtils::replaceLast(normalHeightMap, ".", mNormalHeightMapPattern + ".");
                const VFS::Path::Normalized normalHeightMapPath(normalHeightMap);
                if (mImageManager.getVFS()->exists(normalHeightMapPath))
                {
                    image = mImageManager.getImage(normalHeightMapPath);
                    normalHeight = true;
                }
                else
                {
                    Misc::StringUtils::replaceLast(normalMapFileName, ".", mNormalMapPattern + ".");
                    const VFS::Path::Normalized normalMapPath(normalMapFileName);
                    // OT3-1157: or a map generated from this diffuse (ImageManager::namesakeMapExists).
                    if (mImageManager.namesakeMapExists(normalMapPath))
                    {
                        image = mImageManager.getImage(normalMapPath);
                    }
                }
                // Avoid using the auto-detected normal map if it's already being used as a bump map.
                // It's probably not an actual normal map.
                bool hasNamesakeBumpMap = image && bumpMap && bumpMap->getImage(0)
                    && image->getFileName() == bumpMap->getImage(0)->getFileName();

                if (!hasNamesakeBumpMap && image)
                {
                    osg::ref_ptr<osg::Texture2D> normalMapTex(new osg::Texture2D(image));
                    normalMapTex->setTextureSize(image->s(), image->t());
                    normalMapTex->setWrap(osg::Texture::WRAP_S, diffuseMap->getWrap(osg::Texture::WRAP_S));
                    normalMapTex->setWrap(osg::Texture::WRAP_T, diffuseMap->getWrap(osg::Texture::WRAP_T));
                    normalMapTex->setFilter(osg::Texture::MIN_FILTER, diffuseMap->getFilter(osg::Texture::MIN_FILTER));
                    normalMapTex->setFilter(osg::Texture::MAG_FILTER, diffuseMap->getFilter(osg::Texture::MAG_FILTER));
                    normalMapTex->setMaxAnisotropy(diffuseMap->getMaxAnisotropy());
                    normalMap = normalMapTex;

                    int unit = static_cast<int>(texAttributes.size());
                    if (!writableStateSet)
                        writableStateSet = getWritableStateSet(node);
                    writableStateSet->setTextureAttributeAndModes(unit, normalMapTex, osg::StateAttribute::ON);
                    writableStateSet->setTextureAttributeAndModes(unit,
                        new SceneUtil::TextureType(normalHeight ? "normalHeightMap" : "normalMap"),
                        osg::StateAttribute::ON);
                    mRequirements.back().mTextures[unit] = "normalMap";
                    mRequirements.back().mTexStageRequiringTangents = unit;
                    mRequirements.back().mNormalHeight = normalHeight;
                }
            }

            if (normalMap != nullptr && normalMap->getImage(0))
            {
                // Special handling for red-green normal maps (e.g. BC5 or R8G8)
                switch (SceneUtil::computeUnsizedPixelFormat(normalMap->getImage(0)->getPixelFormat()))
                {
                    case GL_RG:
                    case GL_RG_INTEGER:
                    {
                        mRequirements.back().mReconstructNormalZ = true;
                        mRequirements.back().mNormalHeight = false;
                    }
                }
            }

            if (mAutoUseSpecularMaps && diffuseMap != nullptr && specularMap == nullptr && diffuseMap->getImage(0))
            {
                std::string specularMapFileName = diffuseMap->getImage(0)->getFileName();
                Misc::StringUtils::replaceLast(specularMapFileName, ".", mSpecularMapPattern + ".");
                const VFS::Path::Normalized specularMapPath(specularMapFileName);
                // OT3-1157: or a gloss map generated from this diffuse (level 2).
                if (mImageManager.namesakeMapExists(specularMapPath))
                {
                    osg::ref_ptr<osg::Image> image(mImageManager.getImage(specularMapPath));
                    osg::ref_ptr<osg::Texture2D> specularMapTex(new osg::Texture2D(image));
                    specularMapTex->setTextureSize(image->s(), image->t());
                    specularMapTex->setWrap(osg::Texture::WRAP_S, diffuseMap->getWrap(osg::Texture::WRAP_S));
                    specularMapTex->setWrap(osg::Texture::WRAP_T, diffuseMap->getWrap(osg::Texture::WRAP_T));
                    specularMapTex->setFilter(
                        osg::Texture::MIN_FILTER, diffuseMap->getFilter(osg::Texture::MIN_FILTER));
                    specularMapTex->setFilter(
                        osg::Texture::MAG_FILTER, diffuseMap->getFilter(osg::Texture::MAG_FILTER));
                    specularMapTex->setMaxAnisotropy(diffuseMap->getMaxAnisotropy());

                    int unit = static_cast<int>(texAttributes.size());
                    if (!writableStateSet)
                        writableStateSet = getWritableStateSet(node);
                    writableStateSet->setTextureAttributeAndModes(unit, specularMapTex, osg::StateAttribute::ON);
                    writableStateSet->setTextureAttributeAndModes(
                        unit, new SceneUtil::TextureType("specularMap"), osg::StateAttribute::ON);
                    mRequirements.back().mTextures[unit] = "specularMap";
                }
            }
        }

        const osg::StateSet::AttributeList& attributes = stateset->getAttributeList();
        osg::StateSet::AttributeList removedAttributes;
        if (osg::ref_ptr<osg::StateSet> removedState = getRemovedState(*stateset))
            removedAttributes = removedState->getAttributeList();

        for (const auto* attributeMap :
            std::initializer_list<const osg::StateSet::AttributeList*>{ &attributes, &removedAttributes })
        {
            for (osg::StateSet::AttributeList::const_iterator it = attributeMap->begin(); it != attributeMap->end();
                 ++it)
            {
                if (addedState && attributeMap != &removedAttributes && addedState->hasAttribute(it->first))
                    continue;
                if (it->first.first == osg::StateAttribute::MATERIAL)
                {
                    // This should probably be moved out of ShaderRequirements and be applied directly now it's a
                    // uniform instead of a define
                    if (!mRequirements.back().mMaterialOverridden || it->second.second & osg::StateAttribute::PROTECTED)
                    {
                        if (it->second.second & osg::StateAttribute::OVERRIDE)
                            mRequirements.back().mMaterialOverridden = true;

                        const osg::Material* mat = static_cast<const osg::Material*>(it->second.first.get());

                        int colorMode;
                        switch (mat->getColorMode())
                        {
                            case osg::Material::OFF:
                                colorMode = 0;
                                break;
                            case osg::Material::EMISSION:
                                colorMode = 1;
                                break;
                            default:
                            case osg::Material::AMBIENT_AND_DIFFUSE:
                                colorMode = 2;
                                break;
                            case osg::Material::AMBIENT:
                                colorMode = 3;
                                break;
                            case osg::Material::DIFFUSE:
                                colorMode = 4;
                                break;
                            case osg::Material::SPECULAR:
                                colorMode = 5;
                                break;
                        }

                        mRequirements.back().mColorMode = colorMode;

                        // Capture fixed-function material values so they can be fed as uniforms
                        // (gl_FrontMaterial) on platforms without a fixed-function pipeline.
                        mRequirements.back().mHasMaterial = true;
                        mRequirements.back().mMaterialEmission = mat->getEmission(osg::Material::FRONT);
                        mRequirements.back().mMaterialAmbient = mat->getAmbient(osg::Material::FRONT);
                        mRequirements.back().mMaterialDiffuse = mat->getDiffuse(osg::Material::FRONT);
                        mRequirements.back().mMaterialSpecular = mat->getSpecular(osg::Material::FRONT);
                        mRequirements.back().mMaterialShininess = mat->getShininess(osg::Material::FRONT);
                    }
                }
                else if (it->first.first == osg::StateAttribute::ALPHAFUNC)
                {
                    if (!mRequirements.back().mAlphaTestOverridden
                        || it->second.second & osg::StateAttribute::PROTECTED)
                    {
                        if (it->second.second & osg::StateAttribute::OVERRIDE)
                            mRequirements.back().mAlphaTestOverridden = true;

                        const osg::AlphaFunc* alpha = static_cast<const osg::AlphaFunc*>(it->second.first.get());
                        mRequirements.back().mAlphaFunc = alpha->getFunction();
                        mRequirements.back().mAlphaRef = alpha->getReferenceValue();
                        bool wasBlended = false;
                        stateset->getUserValue(Misc::OsgUserValues::sWasBlended, wasBlended);
                        mRequirements.back().mWasBlended = wasBlended;
                    }
                }
                else if (it->first.first == osg::StateAttribute::BLENDFUNC)
                {
                    if (!mRequirements.back().mBlendFuncOverridden
                        || it->second.second & osg::StateAttribute::PROTECTED)
                    {
                        if (it->second.second & osg::StateAttribute::OVERRIDE)
                            mRequirements.back().mBlendFuncOverridden = true;

                        const osg::BlendFunc* blend = static_cast<const osg::BlendFunc*>(it->second.first.get());
                        mRequirements.back().mAdditiveBlending = blend->getSource() == osg::BlendFunc::SRC_ALPHA
                            && blend->getDestination() == osg::BlendFunc::ONE;
                    }
                }
            }
        }

        unsigned int alphaBlend = stateset->getMode(GL_BLEND);
        if (alphaBlend != osg::StateAttribute::INHERIT
            && (!mRequirements.back().mAlphaBlendOverridden || alphaBlend & osg::StateAttribute::PROTECTED))
        {
            if (alphaBlend & osg::StateAttribute::OVERRIDE)
                mRequirements.back().mAlphaBlendOverridden = true;

            mRequirements.back().mAlphaBlend = alphaBlend & osg::StateAttribute::ON;
        }
    }

    void ShaderVisitor::pushRequirements(osg::Node& node)
    {
        if (mRequirements.empty())
            mRequirements.emplace_back();
        else
            mRequirements.push_back(mRequirements.back());
        mRequirements.back().mNode = &node;
    }

    void ShaderVisitor::popRequirements()
    {
        mRequirements.pop_back();
    }

    void ShaderVisitor::createProgram(const ShaderRequirements& reqs)
    {
        /**
         * The shader visitor is supposed to be idempotent and undoable.
         * That means we need to back up state we've removed (so it can be restored and/or considered by further
         * applications of the visitor) and track which state we added (so it can be removed and/or ignored by further
         * applications of the visitor).
         * Before editing writableStateSet in a way that explicitly removes state or might overwrite existing state, it
         * should be copied to removedState, another StateSet, unless it's there already or was added by a previous
         * application of the visitor (is in previousAddedState).
         * If it's a new class of state that's not already handled by ReinstateRemovedStateVisitor::apply, make sure to
         * add handling there.
         * Similarly, any time new state is added to writableStateSet, the equivalent method should be called on
         * addedState.
         * If that method doesn't exist yet, implement it - we don't use a full StateSet as we only need to check
         * existence, not equality, and don't need to actually get the value as we can get it from writableStateSet
         * instead.
         */
        osg::Node& node = *reqs.mNode;
        osg::StateSet* writableStateSet = nullptr;
        if (mAllowedToModifyStateSets)
            writableStateSet = node.getOrCreateStateSet();
        else
            writableStateSet = getWritableStateSet(node);
        osg::ref_ptr<AddedState> addedState = new AddedState;
        osg::ref_ptr<AddedState> previousAddedState = getAddedState(*writableStateSet);
        if (!previousAddedState)
            previousAddedState = new AddedState;

        ShaderManager::DefineMap defineMap;
        for (unsigned int i = 0; i < sizeof(defaultTextures) / sizeof(defaultTextures[0]); ++i)
        {
            defineMap[defaultTextures[i]] = "0";
            defineMap[std::string(defaultTextures[i]) + std::string("UV")] = "0";
        }
        for (std::map<int, std::string>::const_iterator texIt = reqs.mTextures.begin(); texIt != reqs.mTextures.end();
             ++texIt)
        {
            defineMap[texIt->second] = "1";
            defineMap[texIt->second + std::string("UV")] = std::to_string(texIt->first);
        }

        if (defineMap["diffuseMap"] == "0")
        {
            // Always false at this site, and never set() afterwards -- one shared instance keeps
            // OSG's pointer-identity upload dedup working across statesets.
            static const osg::ref_ptr<osg::Uniform> sNoDiffuseShadowAlpha
                = new osg::Uniform("useDiffuseMapForShadowAlpha", false);
            writableStateSet->addUniform(sNoDiffuseShadowAlpha);
            addedState->addUniform("useDiffuseMapForShadowAlpha");
        }

        defineMap["diffuseParallax"] = reqs.mDiffuseHeight ? "1" : "0";
        defineMap["parallax"] = reqs.mNormalHeight ? "1" : "0";
        defineMap["reconstructNormalZ"] = reqs.mReconstructNormalZ ? "1" : "0";
        defineMap["normalMapFollowsDiffuse"] = mapFollowsDiffuse(reqs.mTextures, reqs.mTexMatUnits, "normalMap") ? "1" : "0";
        defineMap["specularMapFollowsDiffuse"]
            = mapFollowsDiffuse(reqs.mTextures, reqs.mTexMatUnits, "specularMap") ? "1" : "0";

        writableStateSet->addUniform(mShaderManager.getConstUniform("colorMode", reqs.mColorMode));
        addedState->addUniform("colorMode");

#ifdef __EMSCRIPTEN__
        // No fixed-function pipeline on the web: feed gl_FrontMaterial as FLAT uniforms (the shader
        // transform in shadermanager.cpp expands gl_FrontMaterial.<member> -> osg_FrontMaterial_<member>).
        // Struct-member uniforms don't reliably apply on WebGL2/ANGLE — see shadermanager.cpp — so
        // flat names are required or the material RGB reads black (black smoke / black sky).
        if (reqs.mHasMaterial)
        {
            writableStateSet->addUniform(new osg::Uniform("osg_FrontMaterial_emission", reqs.mMaterialEmission));
            writableStateSet->addUniform(new osg::Uniform("osg_FrontMaterial_ambient", reqs.mMaterialAmbient));
            writableStateSet->addUniform(new osg::Uniform("osg_FrontMaterial_diffuse", reqs.mMaterialDiffuse));
            writableStateSet->addUniform(new osg::Uniform("osg_FrontMaterial_specular", reqs.mMaterialSpecular));
            writableStateSet->addUniform(new osg::Uniform("osg_FrontMaterial_shininess", reqs.mMaterialShininess));
            addedState->addUniform("osg_FrontMaterial_emission");
            addedState->addUniform("osg_FrontMaterial_ambient");
            addedState->addUniform("osg_FrontMaterial_diffuse");
            addedState->addUniform("osg_FrontMaterial_specular");
            addedState->addUniform("osg_FrontMaterial_shininess");
        }
        else
        {
            // No osg::Material anywhere in the visited chain (pushRequirements copies the parent frame, so
            // mHasMaterial==false means none upstream either). Without these uniforms the flat
            // osg_FrontMaterial_* read 0 and the surface renders black.
            //
            // OT3-1542: upstream there is one all the same. This visitor runs on a model before it hangs in the
            // scene, whose root carries a white default (renderingmanager.cpp, characterpreview.cpp), and the NIF
            // loader leaves a material out when it equals that one: a plain white NiMaterialProperty without vertex
            // colours, which nearly every body part, creature, garment and leaf of the original has. They are white
            // here too. GL's own default (ambient 0.2, diffuse 0.8), which they had, took four fifths of the ambient
            // light off them: black people and trees in the shade. ?whitemat=0 shows it for one boot.
            //
            // PERF (web): this default material is IMMUTABLE and shared by every material-less object
            // (a large fraction of the scene). Adding a fresh Uniform per stateset gives each draw a
            // distinct uniform POINTER at the same location, so OSG's per-location upload dedup can
            // never skip them — 5 identical glUniform uploads per default-material draw. Share ONE
            // instance of each: consecutive default-material draws then hit the dedup fast-path (pointer
            // + modifiedCount match → no re-upload). Pixel-identical (same constant values); safe to
            // share because default material is never animated (a NiMaterialColorController requires an
            // osg::Material, which is absent here). Magic-static init is thread-safe; the uniforms are
            // read-only after construction.
            static const bool white = Settings::shaders().mWebWhiteMaterial;
            static const osg::ref_ptr<osg::Uniform> sWhiteEmission
                = new osg::Uniform("osg_FrontMaterial_emission", osg::Vec4f(0.f, 0.f, 0.f, 1.f));
            static const osg::ref_ptr<osg::Uniform> sWhiteAmbient
                = new osg::Uniform("osg_FrontMaterial_ambient",
                    white ? osg::Vec4f(1.f, 1.f, 1.f, 1.f) : osg::Vec4f(0.2f, 0.2f, 0.2f, 1.f));
            static const osg::ref_ptr<osg::Uniform> sWhiteDiffuse
                = new osg::Uniform("osg_FrontMaterial_diffuse",
                    white ? osg::Vec4f(1.f, 1.f, 1.f, 1.f) : osg::Vec4f(0.8f, 0.8f, 0.8f, 1.f));
            static const osg::ref_ptr<osg::Uniform> sWhiteSpecular
                = new osg::Uniform("osg_FrontMaterial_specular", osg::Vec4f(0.f, 0.f, 0.f, 1.f));
            static const osg::ref_ptr<osg::Uniform> sWhiteShininess
                = new osg::Uniform("osg_FrontMaterial_shininess", 0.f);
            writableStateSet->addUniform(sWhiteEmission);
            writableStateSet->addUniform(sWhiteAmbient);
            writableStateSet->addUniform(sWhiteDiffuse);
            writableStateSet->addUniform(sWhiteSpecular);
            writableStateSet->addUniform(sWhiteShininess);
            addedState->addUniform("osg_FrontMaterial_emission");
            addedState->addUniform("osg_FrontMaterial_ambient");
            addedState->addUniform("osg_FrontMaterial_diffuse");
            addedState->addUniform("osg_FrontMaterial_specular");
            addedState->addUniform("osg_FrontMaterial_shininess");
        }
#endif

        defineMap["alphaFunc"] = std::to_string(reqs.mAlphaFunc);

        defineMap["additiveBlending"] = reqs.mAdditiveBlending ? "1" : "0";

        osg::ref_ptr<osg::StateSet> removedState;
        if ((removedState = getRemovedState(*writableStateSet)) && !mAllowedToModifyStateSets)
            removedState = new osg::StateSet(*removedState, osg::CopyOp::SHALLOW_COPY);
        if (!removedState)
            removedState = new osg::StateSet();

        defineMap["alphaToCoverage"] = "0";
        defineMap["adjustCoverage"] = "0";
        if (reqs.mAlphaFunc != osg::AlphaFunc::ALWAYS)
        {
            writableStateSet->addUniform(mShaderManager.getConstUniform("alphaRef", reqs.mAlphaRef));
            addedState->addUniform("alphaRef");

            if (!removedState->getAttributePair(osg::StateAttribute::ALPHAFUNC))
            {
                const auto* alphaFunc = writableStateSet->getAttributePair(osg::StateAttribute::ALPHAFUNC);
                if (alphaFunc && !previousAddedState->hasAttribute(osg::StateAttribute::ALPHAFUNC, 0))
                    removedState->setAttribute(alphaFunc->first, alphaFunc->second);
            }
            // This prevents redundant glAlphaFunc calls while letting the shadows bin still see the test
            writableStateSet->setAttribute(RemovedAlphaFunc::getInstance(reqs.mAlphaFunc),
                osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
            addedState->setAttribute(RemovedAlphaFunc::getInstance(reqs.mAlphaFunc));

            // Blending won't work with A2C as we use the alpha channel for coverage. gl_SampleCoverage from
            // ARB_sample_shading would save the day, but requires GLSL 130
            if (mConvertAlphaTestToAlphaToCoverage && !reqs.mAlphaBlend)
            {
                writableStateSet->setMode(GL_SAMPLE_ALPHA_TO_COVERAGE_ARB, osg::StateAttribute::ON);
                addedState->setMode(GL_SAMPLE_ALPHA_TO_COVERAGE_ARB);
                defineMap["alphaToCoverage"] = "1";
            }

            // Adjusting coverage isn't safe with blending on as blending requires the alpha to be intact.
            // Maybe we could also somehow (e.g. userdata) detect when the diffuse map has coverage-preserving mip maps
            // in the future
            if (mAdjustCoverageForAlphaTest && !reqs.mAlphaBlend)
                defineMap["adjustCoverage"] = "1";

            // Preventing alpha tested stuff shrinking as lower mip levels are used requires knowing the texture size
            if (SceneUtil::getGLExtensions().isGpuShader4Supported)
                defineMap["useGPUShader4"] = "1";
            // We could fall back to a texture size uniform if EXT_gpu_shader4 is missing
        }

        bool isParticle = dynamic_cast<osgParticle::ParticleSystem*>(&node);
        defineMap["particle"] = isParticle ? "1" : "0";

        bool simpleLighting = false;
        node.getUserValue("simpleLighting", simpleLighting);

        if (simpleLighting)
            defineMap["simpleLighting"] = "1";

        bool rainPointLighting = false; // OT3-1232: lamps, for the rain alone
        node.getUserValue("rainPointLighting", rainPointLighting);
        if (rainPointLighting)
            defineMap["rainPointLighting"] = "1";

        if (simpleLighting || isParticle)
            defineMap["forcePPL"] = "0";

        bool particleOcclusion = false;
        node.getUserValue("particleOcclusion", particleOcclusion);
        defineMap["particleOcclusion"] = particleOcclusion && mWeatherParticleOcclusion ? "1" : "0";

        if (reqs.mAlphaBlend && mSupportsNormalsRT)
        {
            if (reqs.mSoftParticles)
                defineMap["disableNormals"] = "1";
            auto colorMask = new osg::ColorMaski(1, false, false, false, false);
            writableStateSet->setAttribute(colorMask);
            addedState->setAttribute(colorMask);
        }

        if (reqs.mSoftParticles)
        {
            const int unitSoftEffect
                = mShaderManager.reserveGlobalTextureUnits(Shader::ShaderManager::Slot::OpaqueDepthTexture);
            writableStateSet->addUniform(mShaderManager.getConstUniform("opaqueDepthTex", unitSoftEffect));
            addedState->addUniform("opaqueDepthTex");
        }

        if (writableStateSet->getMode(GL_ALPHA_TEST) != osg::StateAttribute::INHERIT
            && !previousAddedState->hasMode(GL_ALPHA_TEST))
            removedState->setMode(GL_ALPHA_TEST, writableStateSet->getMode(GL_ALPHA_TEST));
        // This disables the deprecated fixed-function alpha test
        writableStateSet->setMode(GL_ALPHA_TEST, osg::StateAttribute::OFF | osg::StateAttribute::PROTECTED);
        addedState->setMode(GL_ALPHA_TEST);

        if (!removedState->getModeList().empty() || !removedState->getAttributeList().empty())
        {
            // user data is normally shallow copied so shared with the original stateset
            osg::ref_ptr<osg::UserDataContainer> writableUserData;
            if (mAllowedToModifyStateSets)
                writableUserData = writableStateSet->getOrCreateUserDataContainer();
            else
                writableUserData = getWritableUserDataContainer(*writableStateSet);

            updateRemovedState(*writableUserData, removedState);
        }

        defineMap["softParticles"] = reqs.mSoftParticles ? "1" : "0";

#ifdef __EMSCRIPTEN__
        // OT3-924: the web shader rewrite turns gl_TextureMatrix[N] into mat4(1.0) (GLES has no
        // texture matrix stack and OSG's TexMat::apply does nothing there), so NIF UV animation
        // (UVController: lava, waterfalls, magic effects) and static UV transforms were ignored.
        // List the units of this drawable's textures that carry a TexMat: the rewrite reads those
        // from osg_TextureMatrixN (applyStateSet / UVController keep it equal to the TexMat). Only
        // such drawables get the define, so every other object's program and source are unchanged.
        // objects.vert reads gl_TextureMatrix[@xxxMapUV], and xxxMapUV is the texture's unit.
        {
            std::string units;
            for (const auto& [unit, name] : reqs.mTextures)
            {
                if (unit < 0 || unit >= 32 || !(reqs.mTexMatUnits & (1u << unit)))
                    continue;
                if (!units.empty())
                    units += ',';
                units += std::to_string(unit);
            }
            if (!units.empty())
                defineMap["textureMatrixUniforms"] = units;
        }
#endif

        Stereo::shaderStereoDefines(defineMap);

        std::string shaderPrefix;
        if (!node.getUserValue("shaderPrefix", shaderPrefix))
            shaderPrefix = mDefaultShaderPrefix;

        // OT3-3651: what a mesh fix cut out can be drawn once more for its soft rim: with the shader of a blended shape that is
        // tested too, which is in the WebGPU bake already.
        static const bool softRims = Settings::shaders().mWebSoftRim;
        if (softRims && reqs.mWasBlended && reqs.mAlphaFunc == osg::AlphaFunc::GREATER && !reqs.mAlphaBlend && !isParticle)
        {
            ShaderManager::DefineMap rimDefines = defineMap;
            rimDefines["alphaToCoverage"] = "0";
            rimDefines["adjustCoverage"] = "0";
            std::array<osg::ref_ptr<osg::Uniform>, SceneUtil::SoftRims::sSteps> thresholds;
            for (int i = 0; i < SceneUtil::SoftRims::sSteps; ++i)
                thresholds[i] = mShaderManager.getConstUniform(
                    "alphaRef", SceneUtil::SoftRims::threshold(i, static_cast<float>(reqs.mAlphaRef)));
            const osg::ref_ptr<SceneUtil::SoftRim> rim = new SceneUtil::SoftRim(
                mShaderManager.getProgram(shaderPrefix, rimDefines, mProgramTemplate), thresholds, mSupportsNormalsRT);
            osg::UserDataContainer* const userData = mAllowedToModifyStateSets
                ? writableStateSet->getOrCreateUserDataContainer()
                : getWritableUserDataContainer(*writableStateSet);
            const unsigned int index = userData->getUserObjectIndex(rim->getName());
            if (index < userData->getNumUserObjects())
                userData->setUserObject(index, rim);
            else
                userData->addUserObject(rim);
        }

        auto program = mShaderManager.getProgram(shaderPrefix, defineMap, mProgramTemplate);
        writableStateSet->setAttributeAndModes(program, osg::StateAttribute::ON);
        addedState->setAttributeAndModes(std::move(program));

        for (const auto& [unit, name] : reqs.mTextures)
        {
            // Interned: see ShaderManager::getSamplerUniform. A fresh Uniform per stateset defeated
            // osg::Program's pointer-identity upload cache and re-sent this every stateset change.
            writableStateSet->addUniform(mShaderManager.getConstUniform(name, unit), osg::StateAttribute::ON);
            addedState->addUniform(name);
        }

        if (!addedState->empty())
        {
            // user data is normally shallow copied so shared with the original stateset
            osg::ref_ptr<osg::UserDataContainer> writableUserData;
            if (mAllowedToModifyStateSets)
                writableUserData = writableStateSet->getOrCreateUserDataContainer();
            else
                writableUserData = getWritableUserDataContainer(*writableStateSet);

            updateAddedState(*writableUserData, addedState);
        }
    }

    bool ShaderVisitor::adjustGeometry(osg::Geometry& sourceGeometry, const ShaderRequirements& reqs)
    {
        bool changed = false;

        if (mAllowedToModifyStateSets)
        {
            // make sure that all UV sets are there
            // it's not safe to assume there's one for slot zero, so try and use one from another slot if possible
            // if there are none at all, bail.
            // the TangentSpaceGenerator would bail, but getTangentArray would give an empty array, which is enough to
            // bypass null checks, but feeds the driver a bad pointer
            if (sourceGeometry.getTexCoordArray(0) == nullptr)
            {
                for (const auto& array : sourceGeometry.getTexCoordArrayList())
                {
                    if (array)
                    {
                        sourceGeometry.setTexCoordArray(0, array);
                        break;
                    }
                }
                if (sourceGeometry.getTexCoordArray(0) == nullptr)
                    return changed;
            }

            for (const auto& [unit, name] : reqs.mTextures)
            {
                if (sourceGeometry.getTexCoordArray(unit) == nullptr)
                {
                    sourceGeometry.setTexCoordArray(unit, sourceGeometry.getTexCoordArray(0));
                    changed = true;
                }
            }

            bool generateTangents = reqs.mTexStageRequiringTangents != -1;

            if (generateTangents)
            {
                osg::ref_ptr<osgUtil::TangentSpaceGenerator> generator(new osgUtil::TangentSpaceGenerator);
                generator->generate(&sourceGeometry, reqs.mTexStageRequiringTangents);
                // OT3-3422: a vertex without a direction on the texture must not reach the shader (tangents.hpp).
                if (osg::Vec4Array* tangents = generator->getTangentArray())
                    mendTangents(*tangents, dynamic_cast<const osg::Vec3Array*>(sourceGeometry.getNormalArray()));

                sourceGeometry.setTexCoordArray(7, generator->getTangentArray(), osg::Array::BIND_PER_VERTEX);
                changed = true;
            }
        }
        return changed;
    }

    void ShaderVisitor::apply(osg::Geometry& geometry)
    {
        bool needPop = geometry.getStateSet() || mRequirements.empty();
        if (needPop)
            pushRequirements(geometry);

        if (geometry.getStateSet()) // TODO: check if stateset affects shader permutation before pushing it
            applyStateSet(geometry.getStateSet(), geometry);

        if (!mRequirements.empty())
        {
            const ShaderRequirements& reqs = mRequirements.back();

            adjustGeometry(geometry, reqs);

            createProgram(reqs);
        }

        if (needPop)
            popRequirements();
    }

    void ShaderVisitor::apply(osg::Drawable& drawable)
    {
        bool needPop = drawable.getStateSet() || mRequirements.empty();

        // We need to push and pop a requirements object because particle systems can have
        // different shader requirements to other drawables, so might need a different shader variant.
        if (!needPop && dynamic_cast<osgParticle::ParticleSystem*>(&drawable))
            needPop = true;

        if (needPop)
        {
            pushRequirements(drawable);

            if (drawable.getStateSet())
                applyStateSet(drawable.getStateSet(), drawable);
        }

        const ShaderRequirements& reqs = mRequirements.back();
        createProgram(reqs);

        if (auto rig = dynamic_cast<SceneUtil::RigGeometry*>(&drawable))
        {
            osg::ref_ptr<osg::Geometry> sourceGeometry = rig->getSourceGeometry();
            if (sourceGeometry && adjustGeometry(*sourceGeometry, reqs))
                rig->setSourceGeometry(std::move(sourceGeometry));
        }
        else if (auto morph = dynamic_cast<SceneUtil::MorphGeometry*>(&drawable))
        {
            osg::ref_ptr<osg::Geometry> sourceGeometry = morph->getSourceGeometry();
            if (sourceGeometry && adjustGeometry(*sourceGeometry, reqs))
                morph->setSourceGeometry(std::move(sourceGeometry));
        }
        else if (auto osgaRig = dynamic_cast<SceneUtil::RigGeometryHolder*>(&drawable))
        {
            osg::ref_ptr<SceneUtil::OsgaRigGeometry> sourceOsgaRigGeometry = osgaRig->getSourceRigGeometry();
            osg::ref_ptr<osg::Geometry> sourceGeometry = sourceOsgaRigGeometry->getSourceGeometry();
            if (sourceGeometry && adjustGeometry(*sourceGeometry, reqs))
            {
                sourceOsgaRigGeometry->setSourceGeometry(std::move(sourceGeometry));
                osgaRig->setSourceRigGeometry(std::move(sourceOsgaRigGeometry));
            }
        }

        if (needPop)
            popRequirements();
    }

    void ShaderVisitor::setAllowedToModifyStateSets(bool allowed)
    {
        mAllowedToModifyStateSets = allowed;
    }

    void ShaderVisitor::setAutoUseNormalMaps(bool use)
    {
        mAutoUseNormalMaps = use;
    }

    void ShaderVisitor::setNormalMapPattern(const std::string& pattern)
    {
        mNormalMapPattern = pattern;
    }

    void ShaderVisitor::setNormalHeightMapPattern(const std::string& pattern)
    {
        mNormalHeightMapPattern = pattern;
    }

    void ShaderVisitor::setAutoUseSpecularMaps(bool use)
    {
        mAutoUseSpecularMaps = use;
    }

    void ShaderVisitor::setSpecularMapPattern(const std::string& pattern)
    {
        mSpecularMapPattern = pattern;
    }

    void ShaderVisitor::setConvertAlphaTestToAlphaToCoverage(bool convert)
    {
        mConvertAlphaTestToAlphaToCoverage = convert;
    }

    void ShaderVisitor::setAdjustCoverageForAlphaTest(bool adjustCoverage)
    {
        mAdjustCoverageForAlphaTest = adjustCoverage;
    }

    ReinstateRemovedStateVisitor::ReinstateRemovedStateVisitor(bool allowedToModifyStateSets)
        : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        , mAllowedToModifyStateSets(allowedToModifyStateSets)
    {
    }

    void ReinstateRemovedStateVisitor::apply(osg::Node& node)
    {
        // TODO: this may eventually need to remove added state.
        // If so, we can migrate from explicitly copying removed state to just calling osg::StateSet::merge.
        // Not everything is transferred from removedState yet - implement more when createProgram starts marking more
        // as removed.
        if (node.getStateSet())
        {
            osg::ref_ptr<osg::StateSet> removedState = getRemovedState(*node.getStateSet());
            if (removedState)
            {
                osg::ref_ptr<osg::StateSet> writableStateSet;
                if (mAllowedToModifyStateSets)
                    writableStateSet = node.getStateSet();
                else
                    writableStateSet = getWritableStateSet(node);

                // user data is normally shallow copied so shared with the original stateset
                osg::ref_ptr<osg::UserDataContainer> writableUserData;
                if (mAllowedToModifyStateSets)
                    writableUserData = writableStateSet->getUserDataContainer();
                else
                    writableUserData = getWritableUserDataContainer(*writableStateSet);
                unsigned int index = writableUserData->getUserObjectIndex("removedState");
                writableUserData->removeUserObject(index);

                for (const auto& [mode, value] : removedState->getModeList())
                    writableStateSet->setMode(mode, value);

                for (const auto& attribute : removedState->getAttributeList())
                    writableStateSet->setAttribute(attribute.second.first, attribute.second.second);

                for (unsigned int unit = 0; unit < removedState->getTextureModeList().size(); ++unit)
                {
                    for (const auto& [mode, value] : removedState->getTextureModeList()[unit])
                        writableStateSet->setTextureMode(unit, mode, value);
                }
            }
        }

        traverse(node);
    }

}
