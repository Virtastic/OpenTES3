#include "projectilemanager.hpp"

#include <algorithm>
#include <iomanip>
#include <memory>
#include <optional>
#include <sstream>

#include <osg/PositionAttitudeTransform>

#include <components/debug/debuglog.hpp>

#include <components/esm3/actoridconverter.hpp>
#include <components/esm3/esmreader.hpp>
#include <components/esm3/esmwriter.hpp>
#include <components/esm3/loadench.hpp>
#include <components/esm3/loadmgef.hpp>
#include <components/esm3/loadskil.hpp>
#include <components/esm3/loadstat.hpp>
#include <components/esm3/loadrace.hpp>
#include <components/esm3/loadweap.hpp>
#include <components/esm3/projectilestate.hpp>

#include <components/esm/quaternion.hpp>
#include <components/esm/vector3.hpp>

#include <components/misc/constants.hpp>
#include <components/misc/convert.hpp>
#include <components/misc/notanumber.hpp>
#include <components/misc/resourcehelpers.hpp>

#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>

#include <components/sceneutil/controller.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/nodecallback.hpp>
#include <components/sceneutil/visitor.hpp>

#include <components/settings/values.hpp>

#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/inventorystore.hpp"
#include "../mwworld/manualref.hpp"
#include "../mwworld/worldmodel.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/soundmanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/actorutil.hpp"
#include "../mwmechanics/combat.hpp"
#include "../mwmechanics/creaturestats.hpp"
#include "../mwmechanics/spellcasting.hpp"

#include "../mwrender/animation.hpp"
#include "../mwrender/renderingmanager.hpp"
#include "../mwrender/util.hpp"
#include "../mwrender/vismask.hpp"

#include "../mwsound/sound.hpp"

#include "../mwphysics/physicssystem.hpp"
#include "../mwphysics/projectile.hpp"

#include "../mwmp/cosmetichit.hpp"
#include "../mwmp/playersides.hpp"
#include "../mwmp/puppets.hpp"
#include "../mwmp/shotlife.hpp"

namespace
{
    // OT3-517: a cosmetic projectile (another player's shot) is removed after this many seconds
    // even if it never touches anything. A real arrow lands well inside it.
    constexpr float sCosmeticLifetime = 8.f;

    // Finding 961, sim peer only: the bodies near a player's shot that it flies past (a friend in the
    // line of fire, a stranger, their summons), so that it reaches the enemy behind them. The radius
    // is far more than a shot covers in a frame.
    constexpr float sPassedByRange = 2048.f;
    // Finding 977: the same on the shooter's own screen. An arrow there is only the picture of the shot; a
    // spell is the shot itself (its hit is sent from here). Whom we may hurt: MP_PvpPairs, scripts/mp/avatars.lua.
    std::vector<MWWorld::Ptr> passedByOwnShot(const osg::Vec3f& position, const ESM::EffectList* spell)
    {
        std::vector<MWMP::BoltEffect> effects;
        if (spell != nullptr)
            for (const ESM::IndexedENAMstruct& e : spell->mList)
            {
                if (e.mData.mRange != ESM::RT_Target)
                    continue;
                const ESM::RefId& id = e.mData.mEffectID;
                const auto* record
                    = MWBase::Environment::get().getESMStore()->get<ESM::MagicEffect>().search(id);
                using M = ESM::MagicEffect;
                const bool never = id == M::CalmHumanoid || id == M::CalmCreature || id == M::FrenzyHumanoid
                    || id == M::FrenzyCreature || id == M::DemoralizeHumanoid || id == M::DemoralizeCreature
                    || id == M::RallyHumanoid || id == M::RallyCreature || id == M::CommandHumanoid
                    || id == M::CommandCreature || id == M::Soultrap || id == M::Telekinesis || id == M::Open
                    || id == M::Lock || id == M::Mark || id == M::Recall || id == M::DivineIntervention
                    || id == M::AlmsiviIntervention;
                effects.push_back({ record != nullptr && (record->mData.mFlags & M::Harmful) != 0,
                    id == M::Dispel || id == M::Levitate, never });
            }
        std::vector<MWWorld::Ptr> found;
        MWBase::Environment::get().getMechanicsManager()->getActorsInRange(position, sPassedByRange, found);
        const int party = MWMP::partyOfPlayer(MWMP::localPlayer());
        std::erase_if(found, [&](const MWWorld::Ptr& actor) {
            const int player = MWMP::playerOfPuppet(actor.getCellRef().getRefNum());
            if (player <= 0)
                return true;
            const bool may = MWMP::pvpPairAllowed(MWMP::localPlayer(), player);
            if (spell == nullptr)
                return may;
            return !MWMP::boltPassesBy(effects, may, party > 0 && party == MWMP::partyOfPlayer(player));
        });
        return found;
    }

    std::vector<MWWorld::Ptr> passedBy(
        const MWWorld::Ptr& caster, const osg::Vec3f& position, const ESM::EffectList* spell = nullptr)
    {
        std::vector<MWWorld::Ptr> found;
        if (MWMP::isClient() && !caster.isEmpty() && caster == MWMechanics::getPlayer())
            return passedByOwnShot(position, spell);
        if (!MWMP::isSimPeer() || caster.isEmpty() || !caster.getClass().isActor()
            || !MWMP::isAvatar(caster.getCellRef().getRefNum()))
            return found;
        MWBase::Environment::get().getMechanicsManager()->getActorsInRange(position, sPassedByRange, found);
        std::erase_if(found, [&](const MWWorld::Ptr& actor) { return !MWMechanics::strikePassesBy(caster, actor); });
        return found;
    }

    // OT3-517: what the other players' engines need to fly the local player's shot.
    const char* projectileKind(const MWWorld::ConstPtr& projectile)
    {
        if (projectile.getType() != ESM::Weapon::sRecordId)
            return "thrown";
        const int type = projectile.get<ESM::Weapon>()->mBase->mData.mType;
        if (type == ESM::Weapon::Arrow)
            return "arrow";
        if (type == ESM::Weapon::Bolt)
            return "bolt";
        return "thrown";
    }

    /** Whose shot this engine shows to the others: on a client the local player's (OT3-517), on the sim
     *  peer an NPC's or a creature's (finding 537). Never an avatar's: its owner's client sends it. */
    void noteLaunch(const MWWorld::Ptr& shooter, const char* kind, const ESM::RefId& id, const osg::Vec3f& pos,
        const osg::Vec3f& direction, float speed)
    {
        const bool own = MWMP::isClient() && shooter == MWMechanics::getPlayer();
        const bool actors = MWMP::isSimPeer() && !shooter.isEmpty() && shooter.getClass().isActor()
            && shooter != MWMechanics::getPlayer() && !MWMP::isAvatar(shooter.getCellRef().getRefNum())
            && !MWMP::isPuppet(shooter.getCellRef().getRefNum());
        if (!own && !actors)
            return;
        MWMP::noteProjectileLaunch(kind, id.serializeText(), pos.x(), pos.y(), pos.z(), direction.x(), direction.y(),
            direction.z(), speed, actors ? shooter.getCellRef().getRefNum() : ESM::RefNum{});
    }

    ESM::EffectList getMagicBoltData(std::vector<ESM::RefId>& projectileIDs, std::set<ESM::RefId>& sounds, float& speed,
        VFS::Path::NormalizedView& texture, std::string& sourceName, const ESM::RefId& id)
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        const ESM::EffectList* effects;
        if (const ESM::Spell* spell = esmStore.get<ESM::Spell>().search(id)) // check if it's a spell
        {
            sourceName = spell->mName;
            effects = &spell->mEffects;
        }
        else // check if it's an enchanted item
        {
            MWWorld::ManualRef ref(esmStore, id);
            MWWorld::Ptr ptr = ref.getPtr();
            const ESM::Enchantment* ench = esmStore.get<ESM::Enchantment>().find(ptr.getClass().getEnchantment(ptr));
            sourceName = ptr.getClass().getName(ptr);
            effects = &ench->mEffects;
        }

        int count = 0;
        speed = 0.0f;
        ESM::EffectList projectileEffects;
        for (const ESM::IndexedENAMstruct& effect : effects->mList)
        {
            const ESM::MagicEffect* magicEffect
                = MWBase::Environment::get().getESMStore()->get<ESM::MagicEffect>().find(effect.mData.mEffectID);

            // Speed of multi-effect projectiles should be the average of the constituent effects,
            // based on observation of the original engine.
            speed += magicEffect->mData.mSpeed;
            count++;

            if (effect.mData.mRange != ESM::RT_Target)
                continue;

            if (magicEffect->mBolt.empty())
                projectileIDs.emplace_back(ESM::RefId::stringRefId("VFX_DefaultBolt"));
            else
                projectileIDs.push_back(magicEffect->mBolt);

            if (!magicEffect->mBoltSound.empty())
                sounds.emplace(magicEffect->mBoltSound);
            else
                sounds.emplace(MWBase::Environment::get()
                                   .getESMStore()
                                   ->get<ESM::Skill>()
                                   .find(magicEffect->mData.mSchool)
                                   ->mSchool->mBoltSound);
            projectileEffects.mList.push_back(effect);
        }

        if (count != 0)
            speed /= count;

        // the particle texture is only used if there is only one projectile
        if (projectileEffects.mList.size() == 1)
        {
            const ESM::MagicEffect* magicEffect
                = MWBase::Environment::get().getESMStore()->get<ESM::MagicEffect>().find(
                    effects->mList.begin()->mData.mEffectID);
            texture = magicEffect->mParticle.getNormalized();
        }

        // insert a VFX_Multiple projectile if there are multiple projectile effects
        if (projectileEffects.mList.size() > 1)
        {
            const ESM::RefId projectileId
                = ESM::RefId::stringRefId("VFX_Multiple" + std::to_string(effects->mList.size()));
            projectileIDs.insert(projectileIDs.begin(), projectileId);
        }

        return projectileEffects;
    }

    osg::Vec4 getMagicBoltLightDiffuseColor(const ESM::EffectList& effects)
    {
        // Calculate combined light diffuse color from magical effects
        osg::Vec4 lightDiffuseColor;
        for (const ESM::IndexedENAMstruct& enam : effects.mList)
        {
            const ESM::MagicEffect* magicEffect
                = MWBase::Environment::get().getESMStore()->get<ESM::MagicEffect>().find(enam.mData.mEffectID);
            lightDiffuseColor += magicEffect->getColor();
        }
        size_t numberOfEffects = effects.mList.size();
        lightDiffuseColor /= static_cast<float>(numberOfEffects);

        return lightDiffuseColor;
    }

    osg::Quat lookAt(const osg::Vec3f& pos)
    {
        // Rotate the forward vector towards the position (used for gravity-affected projectiles)
        // Can't use Quat::makeRotate as the shortest angle contains undesirable local roll
        const float dist = pos.length();
        if (dist < 1e-4f)
            return {};

        const osg::Vec3f dir = pos / dist;
        osg::Vec3f right = dir ^ osg::Z_AXIS;
        if (right.normalize() < 1e-4f)
            right = osg::X_AXIS;

        const osg::Vec3f up = right ^ dir;

        osg::Matrixf mat(right.x(), right.y(), right.z(), 0.f, dir.x(), dir.y(), dir.z(), 0.f, up.x(), up.y(), up.z(),
            0.f, 0.f, 0.f, 0.f, 1.f);

        osg::Quat orient;
        orient.set(mat);
        return orient;
    }
}

namespace MWWorld
{

    ProjectileManager::ProjectileManager(osg::Group* parent, Resource::ResourceSystem* resourceSystem,
        MWRender::RenderingManager* rendering, MWPhysics::PhysicsSystem* physics)
        : mParent(parent)
        , mResourceSystem(resourceSystem)
        , mRendering(rendering)
        , mPhysics(physics)
        , mCleanupTimer(0.0f)
    {
    }

    /// Rotates an osg::PositionAttitudeTransform over time.
    class RotateCallback : public SceneUtil::NodeCallback<RotateCallback, osg::PositionAttitudeTransform*>
    {
    public:
        RotateCallback(const osg::Vec3f& axis = osg::Vec3f(0, -1, 0), float rotateSpeed = osg::PI * 2)
            : mAxis(axis)
            , mRotateSpeed(rotateSpeed)
        {
        }

        void operator()(osg::PositionAttitudeTransform* node, osg::NodeVisitor* nv)
        {
            double time = nv->getFrameStamp()->getSimulationTime();

            osg::Quat orient = osg::Quat(time * mRotateSpeed, mAxis);
            node->setAttitude(orient);

            traverse(node, nv);
        }

    private:
        osg::Vec3f mAxis;
        float mRotateSpeed;
    };

    void ProjectileManager::createModel(State& state, VFS::Path::NormalizedView model, const osg::Vec3f& pos,
        const osg::Quat& orient, bool rotate, bool createLight, osg::Vec4 lightDiffuseColor,
        VFS::Path::NormalizedView texture)
    {
        state.mNode = new osg::PositionAttitudeTransform;
        state.mNode->setNodeMask(MWRender::Mask_Effect);
        state.mNode->setPosition(pos);
        state.mNode->setAttitude(orient);
        state.mStart = pos;

        osg::Group* attachTo = state.mNode;

        if (rotate)
        {
            osg::ref_ptr<osg::PositionAttitudeTransform> rotateNode(new osg::PositionAttitudeTransform);
            rotateNode->addUpdateCallback(new RotateCallback());
            state.mNode->addChild(rotateNode);
            attachTo = rotateNode;
        }

        osg::ref_ptr<osg::Node> projectile = mResourceSystem->getSceneManager()->getInstance(model, attachTo);

        if (state.mIdMagic.size() > 1)
        {
            for (size_t iter = 1; iter != state.mIdMagic.size(); ++iter)
            {
                std::ostringstream nodeName;
                nodeName << "Dummy" << std::setw(2) << std::setfill('0') << iter;
                const ESM::Weapon* weapon
                    = MWBase::Environment::get().getESMStore()->get<ESM::Weapon>().find(state.mIdMagic.at(iter));
                std::string nameToFind = nodeName.str();
                SceneUtil::FindByNameVisitor findVisitor(nameToFind);
                attachTo->accept(findVisitor);
                if (findVisitor.mFoundNode)
                    mResourceSystem->getSceneManager()->getInstance(
                        Misc::ResourceHelpers::correctMeshPath(weapon->mModel.getNormalized()), findVisitor.mFoundNode);
            }
        }

        if (createLight)
        {
            osg::ref_ptr<osg::Light> projectileLight(new osg::Light);
            projectileLight->setAmbient(osg::Vec4(1.0f, 1.0f, 1.0f, 1.0f));
            projectileLight->setDiffuse(lightDiffuseColor);
            projectileLight->setSpecular(osg::Vec4(0.0f, 0.0f, 0.0f, 0.0f));
            projectileLight->setConstantAttenuation(0.f);
            projectileLight->setLinearAttenuation(0.1f);
            projectileLight->setQuadraticAttenuation(0.f);
            projectileLight->setPosition(osg::Vec4(pos, 1.0));

            SceneUtil::LightSource* projectileLightSource = new SceneUtil::LightSource;
            projectileLightSource->setNodeMask(MWRender::Mask_Lighting);
            projectileLightSource->setRadius(66.f);

            state.mNode->addChild(projectileLightSource);
            projectileLightSource->setLight(projectileLight);

            // The bolt's own light is a few units from it: 10 / distance, far over 1.
            SceneUtil::capEffectLight(state.mNode->getOrCreateStateSet());
        }

        state.mNode->addCullCallback(new SceneUtil::LightListCallback);

        mParent->addChild(state.mNode);

        state.mEffectAnimationTime = std::make_shared<MWRender::EffectAnimationTime>();

        SceneUtil::AssignControllerSourcesVisitor assignVisitor(state.mEffectAnimationTime);
        state.mNode->accept(assignVisitor);

        MWRender::overrideFirstRootTexture(texture, mResourceSystem, *projectile);
    }

    void ProjectileManager::update(State& state, float duration)
    {
        state.mEffectAnimationTime->addTime(duration);
    }

    // Finding 1513: a shot from a place that is not a number, or on its way to one, is not made: it is an object of the
    // scene like any other (finding 1511). `way`: its direction or its speed.
    static bool canFly(const osg::Vec3f& pos, const osg::Vec3f& way, const Ptr& caster)
    {
        if (Misc::usable3(pos) && Misc::usable3(way))
            return true;
        static Misc::SayRarely say;
        if (say.due(Misc::steadySeconds()))
            Log(Debug::Error) << "Refused, not a number: a shot of " << caster.getCellRef().getRefId() << " from ("
                              << pos.x() << " " << pos.y() << " " << pos.z() << ") along (" << way.x() << " " << way.y()
                              << " " << way.z() << "); seen " << say.count() << " times.";
        return false;
    }

    void ProjectileManager::launchMagicBolt(
        const ESM::RefId& spellId, const Ptr& caster, const osg::Vec3f& fallbackDirection, ESM::RefNum item)
    {
        osg::Vec3f pos = caster.getRefData().getPosition().asVec3();
        if (caster.getClass().isActor())
        {
            // Note: we ignore the collision box offset, this is required to make some flying creatures work as
            // intended.
            pos.z() += mPhysics->getRenderingHalfExtents(caster).z() * 2 * Constants::TorsoHeight;
        }

        if (!canFly(pos, fallbackDirection, caster))
            return;

        // Actors can't cast target spells underwater
        if (caster.getClass().isActor() && MWBase::Environment::get().getWorld()->isUnderwater(caster.getCell(), pos))
            return;

        osg::Quat orient;
        if (caster.getClass().isActor())
            orient = osg::Quat(caster.getRefData().getPosition().rot[0], osg::Vec3f(-1, 0, 0))
                * osg::Quat(caster.getRefData().getPosition().rot[2], osg::Vec3f(0, 0, -1));
        else
            orient.makeRotate(osg::Vec3f(0, 1, 0), osg::Vec3f(fallbackDirection));

        MagicBoltState state;
        state.mSpellId = spellId;
        state.mCasterHandle = caster;
        state.mItem = item;
        MWBase::Environment::get().getWorldModel()->registerPtr(caster);
        state.mCaster = caster.getCellRef().getRefNum();

        VFS::Path::NormalizedView texture;

        state.mEffects = getMagicBoltData(
            state.mIdMagic, state.mSoundIds, state.mSpeed, texture, state.mSourceName, state.mSpellId);

        // Non-projectile should have been removed by getMagicBoltData
        if (state.mEffects.mList.empty())
            return;

        if (!caster.getClass().isActor() && fallbackDirection.length2() <= 0)
        {
            Log(Debug::Warning) << "Unable to launch magic bolt (direction to target is empty)";
            return;
        }

        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        MWWorld::ManualRef ref(esmStore, state.mIdMagic.at(0));
        MWWorld::Ptr ptr = ref.getPtr();

        osg::Vec4 lightDiffuseColor = getMagicBoltLightDiffuseColor(state.mEffects);

        VFS::Path::Normalized model = ptr.getClass().getCorrectedModel(ptr);
        createModel(state, model, pos, orient, true, true, lightDiffuseColor, texture);

        MWBase::SoundManager* sndMgr = MWBase::Environment::get().getSoundManager();
        for (const auto& soundid : state.mSoundIds)
        {
            MWBase::Sound* sound
                = sndMgr->playSound3D(pos, soundid, 1.0f, 1.0f, MWSound::Type::Sfx, MWSound::PlayMode::Loop);
            if (sound)
                state.mSounds.push_back(sound);
        }

        // in case there are multiple effects, the model is a dummy without geometry. Use the second effect for physics
        // shape
        if (state.mIdMagic.size() > 1)
        {
            model = Misc::ResourceHelpers::correctMeshPath(
                esmStore.get<ESM::Weapon>().find(state.mIdMagic[1])->mModel.getNormalized());
        }
        state.mProjectileId = mPhysics->addProjectile(caster, pos, model, true);
        state.mToDelete = false;
        // OT3-517 / finding 537: for the other players' screens (combat.lua sends it).
        noteLaunch(caster, "magic", spellId, pos, orient * osg::Vec3f(0, 1, 0), state.mSpeed);
        mMagicBolts.push_back(std::move(state));
    }

    void ProjectileManager::showCosmeticBoltHit(
        const MagicBoltState& state, const Ptr& target, const osg::Vec3f& hitPosition)
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        MWBase::World* world = MWBase::Environment::get().getWorld();
        MWBase::SoundManager* sndMgr = MWBase::Environment::get().getSoundManager();
        const bool onActor = !target.isEmpty() && target.getClass().isActor();
        for (const ESM::IndexedENAMstruct& info : state.mEffects.mList)
        {
            const ESM::MagicEffect* effect = esmStore.get<ESM::MagicEffect>().search(info.mData.mEffectID);
            if (effect == nullptr)
                continue;
            const MWMP::CosmeticHitPlan plan = MWMP::cosmeticHitPlan(info.mData.mRange, info.mData.mArea, onActor);
            if (plan.hitOnTarget // OT3-3667: once, though the simulator says it as well
                && MWMP::flashDue(target.getCellRef().getRefNum(), effect->mId.serializeText(), false))
                MWMechanics::playEffects(target, *effect, true);
            if (plan.spawnArea)
            {
                const ESM::Static* areaStatic = !effect->mArea.empty()
                    ? esmStore.get<ESM::Static>().search(effect->mArea)
                    : esmStore.get<ESM::Static>().search(ESM::RefId::stringRefId("VFX_DefaultArea"));
                if (areaStatic != nullptr && !areaStatic->mModel.empty())
                    world->spawnEffect(Misc::ResourceHelpers::correctMeshPath(areaStatic->mModel.getNormalized()),
                        effect->mParticle.getOriginal(), hitPosition, plan.areaScale);
            }
            if (plan.areaSound)
            {
                if (!effect->mAreaSound.empty())
                    sndMgr->playSound3D(hitPosition, effect->mAreaSound, 1.0f, 1.0f);
                else if (const ESM::Skill* school = esmStore.get<ESM::Skill>().search(effect->mData.mSchool))
                    sndMgr->playSound3D(hitPosition, school->mSchool->mAreaSound, 1.0f, 1.0f);
            }
        }
    }

    void ProjectileManager::launchCosmeticMagicBolt(
        const ESM::RefId& spellId, const Ptr& caster, const osg::Vec3f& pos, const osg::Vec3f& direction)
    {
        if (caster.isEmpty() || !caster.isInCell() || direction.length2() <= 0 || !canFly(pos, direction, caster))
            return;
        MagicBoltState state;
        VFS::Path::NormalizedView texture;
        try
        {
            // Throws on an id this engine does not know (a record only the shooter has).
            state.mEffects = getMagicBoltData(
                state.mIdMagic, state.mSoundIds, state.mSpeed, texture, state.mSourceName, spellId);
        }
        catch (const std::exception& e)
        {
            Log(Debug::Warning) << "Cosmetic magic bolt " << spellId << " not launched: " << e.what();
            return;
        }
        if (state.mEffects.mList.empty() || state.mIdMagic.empty())
            return;

        state.mSpellId = spellId;
        state.mCasterHandle = caster;
        MWBase::Environment::get().getWorldModel()->registerPtr(caster);
        state.mCaster = caster.getCellRef().getRefNum();
        state.mCosmetic = true;
        state.mCosmeticTtl = sCosmeticLifetime;

        osg::Quat orient;
        orient.makeRotate(osg::Vec3f(0, 1, 0), direction);

        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        MWWorld::ManualRef ref(esmStore, state.mIdMagic.at(0));
        MWWorld::Ptr ptr = ref.getPtr();

        osg::Vec4 lightDiffuseColor = getMagicBoltLightDiffuseColor(state.mEffects);

        VFS::Path::Normalized model = ptr.getClass().getCorrectedModel(ptr);
        createModel(state, model, pos, orient, true, true, lightDiffuseColor, texture);

        MWBase::SoundManager* sndMgr = MWBase::Environment::get().getSoundManager();
        for (const auto& soundid : state.mSoundIds)
        {
            MWBase::Sound* sound
                = sndMgr->playSound3D(pos, soundid, 1.0f, 1.0f, MWSound::Type::Sfx, MWSound::PlayMode::Loop);
            if (sound)
                state.mSounds.push_back(sound);
        }

        if (state.mIdMagic.size() > 1)
        {
            model = Misc::ResourceHelpers::correctMeshPath(
                esmStore.get<ESM::Weapon>().find(state.mIdMagic[1])->mModel.getNormalized());
        }
        state.mProjectileId = mPhysics->addProjectile(caster, pos, model, true);
        state.mToDelete = false;
        mMagicBolts.push_back(std::move(state));
    }

    void ProjectileManager::launchProjectile(const Ptr& actor, const ConstPtr& projectile, const osg::Vec3f& pos,
        const osg::Quat& orient, const Ptr& bow, float speed, float attackStrength)
    {
        if (!canFly(pos, orient * osg::Vec3f(0, 1, 0) * speed, actor))
            return;

        ProjectileState state;
        state.mCaster = actor.getCellRef().getRefNum();
        state.mBowId = bow.getCellRef().getRefId();
        state.mVelocity = orient * osg::Vec3f(0, 1, 0) * speed;
        state.mIdArrow = projectile.getCellRef().getRefId();
        state.mCasterHandle = actor;
        state.mAttackStrength = attackStrength;

        MWWorld::ManualRef ref(*MWBase::Environment::get().getESMStore(), projectile.getCellRef().getRefId());
        MWWorld::Ptr ptr = ref.getPtr();

        const VFS::Path::Normalized model = ptr.getClass().getCorrectedModel(ptr);
        createModel(state, model, pos, orient, false, false, osg::Vec4(0, 0, 0, 0));
        if (!ptr.getClass().getEnchantment(ptr).empty())
            SceneUtil::addEnchantedGlow(state.mNode, mResourceSystem, ptr.getClass().getEnchantmentColor(ptr));

        state.mProjectileId = mPhysics->addProjectile(actor, pos, model, false);
        state.mToDelete = false;
        // OT3-517 / finding 537: for the other players' screens (combat.lua sends it).
        noteLaunch(actor, projectileKind(projectile), state.mIdArrow, pos, orient * osg::Vec3f(0, 1, 0), speed);
        mProjectiles.push_back(std::move(state));
    }

    void ProjectileManager::launchCosmeticProjectile(const Ptr& caster, const ESM::RefId& projectileId,
        const osg::Vec3f& pos, const osg::Vec3f& direction, float speed)
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        if (caster.isEmpty() || !caster.isInCell() || direction.length2() <= 0
            || esmStore.get<ESM::Weapon>().search(projectileId) == nullptr
            || !canFly(pos, direction * speed, caster))
            return;

        osg::Quat orient;
        orient.makeRotate(osg::Vec3f(0, 1, 0), direction);

        ProjectileState state;
        MWBase::Environment::get().getWorldModel()->registerPtr(caster);
        state.mCaster = caster.getCellRef().getRefNum();
        state.mBowId = projectileId; // no bow: a cosmetic shot never reaches projectileHit
        state.mVelocity = orient * osg::Vec3f(0, 1, 0) * speed;
        state.mIdArrow = projectileId;
        state.mCasterHandle = caster;
        state.mAttackStrength = 0.f;
        state.mCosmetic = true;
        state.mCosmeticTtl = sCosmeticLifetime;

        MWWorld::ManualRef ref(esmStore, projectileId);
        MWWorld::Ptr ptr = ref.getPtr();

        const VFS::Path::Normalized model = ptr.getClass().getCorrectedModel(ptr);
        createModel(state, model, pos, orient, false, false, osg::Vec4(0, 0, 0, 0));
        if (!ptr.getClass().getEnchantment(ptr).empty())
            SceneUtil::addEnchantedGlow(state.mNode, mResourceSystem, ptr.getClass().getEnchantmentColor(ptr));

        state.mProjectileId = mPhysics->addProjectile(caster, pos, model, false);
        state.mToDelete = false;
        mProjectiles.push_back(std::move(state));
    }

    void ProjectileManager::updateCasters()
    {
        for (auto& state : mProjectiles)
        {
            if (state.mToDelete)
                continue;
            state.mCasterHandle = state.getCaster();
            // OT3-517: a cosmetic shot whose puppet is gone has nothing left to show.
            if (state.mCosmetic && state.mCasterHandle.isEmpty())
            {
                cleanupProjectile(state);
                continue;
            }
            mPhysics->setCaster(state.mProjectileId, state.mCasterHandle);
        }

        for (auto& state : mMagicBolts)
        {
            if (!state.mCaster.isSet())
                continue;

            state.mCasterHandle = state.getCaster();
            if (state.mCasterHandle.isEmpty())
            {
                Log(Debug::Error) << "Couldn't find caster with ID " << state.mCaster;
                cleanupMagicBolt(state);
                continue;
            }
            mPhysics->setCaster(state.mProjectileId, state.mCasterHandle);
        }
    }

    void ProjectileManager::update(float dt)
    {
        periodicCleanup(dt);
        moveProjectiles(dt);
        moveMagicBolts(dt);
    }

    void ProjectileManager::periodicCleanup(float dt)
    {
        mCleanupTimer -= dt;
        if (mCleanupTimer <= 0.0f)
        {
            constexpr float interval = 2.0f;
            mCleanupTimer = interval;

            // Finding 2656: on the sim peer not by its own player (mwmp/shotlife.hpp).
            const bool simPeer = MWMP::isSimPeer();
            const osg::Vec3f playerPos = MWMechanics::getPlayer().getRefData().getPosition().asVec3();
            const auto isCleanable = [&](ProjectileManager::State& state) -> bool {
                state.mSeconds += interval;
                const osg::Vec3f pos(state.mNode->getPosition());
                return MWMP::shotIsGone(
                    simPeer, (pos - playerPos).length2(), (pos - state.mStart).length2(), state.mSeconds);
            };

            for (auto& projectileState : mProjectiles)
            {
                if (isCleanable(projectileState))
                    cleanupProjectile(projectileState);
            }

            for (auto& magicBoltState : mMagicBolts)
            {
                if (isCleanable(magicBoltState))
                    cleanupMagicBolt(magicBoltState);
            }
        }
    }

    void ProjectileManager::moveMagicBolts(float duration)
    {
        const bool normaliseRaceSpeed = Settings::game().mNormaliseRaceSpeed;
        for (auto& magicBoltState : mMagicBolts)
        {
            if (magicBoltState.mToDelete)
                continue;

            // OT3-517: a cosmetic bolt that never touched anything goes away on its own.
            if (magicBoltState.mCosmetic && (magicBoltState.mCosmeticTtl -= duration) <= 0.f)
            {
                cleanupMagicBolt(magicBoltState);
                continue;
            }

            auto* projectile = mPhysics->getProjectile(magicBoltState.mProjectileId);
            if (!projectile->isActive())
                continue;
            // If the actor caster is gone, the magic bolt needs to be removed from the scene during the next frame.
            MWWorld::Ptr caster = magicBoltState.getCaster();
            if (!caster.isEmpty() && caster.getClass().isActor())
            {
                if (caster.getCellRef().getCount() <= 0 || caster.getClass().getCreatureStats(caster).isDead())
                {
                    cleanupMagicBolt(magicBoltState);
                    continue;
                }
            }

            const auto& store = *MWBase::Environment::get().getESMStore();
            osg::Quat orient = magicBoltState.mNode->getAttitude();
            static float fTargetSpellMaxSpeed
                = store.get<ESM::GameSetting>().find("fTargetSpellMaxSpeed")->mValue.getFloat();
            float speed = fTargetSpellMaxSpeed * magicBoltState.mSpeed;
            if (!normaliseRaceSpeed && !caster.isEmpty() && caster.getClass().isNpc())
            {
                const auto npc = caster.get<ESM::NPC>()->mBase;
                const auto race = store.get<ESM::Race>().find(npc->mRace);
                speed *= npc->isMale() ? race->mData.mMaleWeight : race->mData.mFemaleWeight;
            }
            osg::Vec3f direction = orient * osg::Vec3f(0, 1, 0);
            direction.normalize();
            projectile->setVelocity(direction * speed);

            update(magicBoltState, duration);

            for (const auto& sound : magicBoltState.mSounds)
            {
                sound->setVelocity(direction * speed);
            }

            // For AI actors, get combat targets to use in the ray cast. Only those targets will return a positive hit
            // result.
            std::vector<MWWorld::Ptr> targetActors;
            if (!caster.isEmpty() && caster.getClass().isActor() && caster != MWMechanics::getPlayer())
                caster.getClass().getCreatureStats(caster).getAiSequence().getCombatTargets(targetActors);
            projectile->setValidTargets(targetActors);
            projectile->setPassedBy(
                passedBy(caster, projectile->getSimulationPosition(), &magicBoltState.mEffects));
        }
    }

    void ProjectileManager::moveProjectiles(float duration)
    {
        for (auto& projectileState : mProjectiles)
        {
            if (projectileState.mToDelete)
                continue;

            // OT3-517: a cosmetic shot that never touched anything goes away on its own.
            if (projectileState.mCosmetic && (projectileState.mCosmeticTtl -= duration) <= 0.f)
            {
                cleanupProjectile(projectileState);
                continue;
            }

            auto* projectile = mPhysics->getProjectile(projectileState.mProjectileId);
            if (!projectile->isActive())
                continue;
            // gravity constant - must be way lower than the gravity affecting actors, since we're not
            // simulating aerodynamics at all
            projectileState.mVelocity
                -= osg::Vec3f(0, 0, Constants::GravityConst * Constants::UnitsPerMeter * 0.1f) * duration;

            projectile->setVelocity(projectileState.mVelocity);

            projectileState.mNode->setAttitude(lookAt(projectileState.mVelocity));

            update(projectileState, duration);

            MWWorld::Ptr caster = projectileState.getCaster();

            // For AI actors, get combat targets to use in the ray cast. Only those targets will return a positive hit
            // result.
            std::vector<MWWorld::Ptr> targetActors;
            if (!caster.isEmpty() && caster.getClass().isActor() && caster != MWMechanics::getPlayer())
                caster.getClass().getCreatureStats(caster).getAiSequence().getCombatTargets(targetActors);
            projectile->setValidTargets(targetActors);
            projectile->setPassedBy(passedBy(caster, projectile->getSimulationPosition()));
        }
    }

    void ProjectileManager::processHits()
    {
        for (auto& projectileState : mProjectiles)
        {
            if (projectileState.mToDelete)
                continue;

            auto* projectile = mPhysics->getProjectile(projectileState.mProjectileId);

            const auto pos = projectile->getSimulationPosition();
            projectileState.mNode->setPosition(pos);

            if (projectile->isActive())
                continue;

            // OT3-517: THE SAFETY PROPERTY. Another player's mirrored shot touched something here:
            // it stops and vanishes. Never projectileHit: no damage, no OnPCHitMe, no arrow left in
            // the target or on the ground. That player's own engine and the peer own the real hit.
            if (projectileState.mCosmetic)
            {
                if (projectile->getHitWater())
                    mRendering->emitWaterRipple(Misc::Convert::toOsg(projectile->getHitPosition()));
                projectileState.mToDelete = true;
                continue;
            }

            const auto target = projectile->getTarget();
            auto caster = projectileState.getCaster();
            assert(target != caster);

            if (caster.isEmpty())
                caster = target;

            // Try to get a Ptr to the bow that was used. It might no longer exist.
            MWWorld::ManualRef projectileRef(*MWBase::Environment::get().getESMStore(), projectileState.mIdArrow);
            MWWorld::Ptr bow = projectileRef.getPtr();
            if (!caster.isEmpty() && projectileState.mIdArrow != projectileState.mBowId)
            {
                MWWorld::InventoryStore& inv = caster.getClass().getInventoryStore(caster);
                MWWorld::ContainerStoreIterator invIt = inv.getSlot(MWWorld::InventoryStore::Slot_CarriedRight);
                if (invIt != inv.end() && invIt->getCellRef().getRefId() == projectileState.mBowId)
                    bow = *invIt;
            }

            const auto hitPosition = Misc::Convert::toOsg(projectile->getHitPosition());

            if (projectile->getHitWater())
                mRendering->emitWaterRipple(hitPosition);

            MWMechanics::projectileHit(
                caster, target, bow, projectileRef.getPtr(), hitPosition, projectileState.mAttackStrength);
            projectileState.mToDelete = true;
        }
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        for (auto& magicBoltState : mMagicBolts)
        {
            if (magicBoltState.mToDelete)
                continue;

            auto* projectile = mPhysics->getProjectile(magicBoltState.mProjectileId);

            const auto pos = projectile->getSimulationPosition();
            mRendering->boltMoved(magicBoltState.mNode->getPosition(), pos); // OT3-1207: friends' bolts too
            magicBoltState.mNode->setPosition(pos);
            for (const auto& sound : magicBoltState.mSounds)
                sound->setPosition(pos);

            // OT3-517: THE SAFETY PROPERTY, for spells: a mirrored bolt that touched something
            // vanishes. Never CastSpell::inflict: no effect on anyone, no OnPCHitMe.
            if (magicBoltState.mCosmetic)
            {
                if (!projectile->isActive())
                {
                    // OT3-1063 (finding 012): ...but it lands as it does on the caster's screen: the
                    // hit burst and sound on the actor it struck, the explosion orb (and an area
                    // bolt's sound) where it touched. Visual only (mwmp/cosmetichit.hpp).
                    showCosmeticBoltHit(magicBoltState, projectile->getTarget(),
                        Misc::Convert::makeOsgVec3f(projectile->getHitPosition()));
                    magicBoltState.mToDelete = true;
                }
                continue;
            }

            const Ptr caster = magicBoltState.getCaster();

            const MWBase::World& world = *MWBase::Environment::get().getWorld();
            const bool active = projectile->isActive();
            if (active && !world.isUnderwater(caster.getCell(), pos))
                continue;

            const Ptr target = !active ? projectile->getTarget() : Ptr();

            assert(target != caster);

            MWMechanics::CastSpell cast(caster, target);
            cast.mHitPosition = !active ? Misc::Convert::makeOsgVec3f(projectile->getHitPosition()) : pos;
            cast.mId = magicBoltState.mSpellId;
            cast.mSourceName = magicBoltState.mSourceName;
            cast.mItem = magicBoltState.mItem;
            // Grab original effect list so the indices are correct
            const ESM::EffectList* effects;
            if (const ESM::Spell* spell = esmStore.get<ESM::Spell>().search(magicBoltState.mSpellId))
                effects = &spell->mEffects;
            else
            {
                MWWorld::ManualRef ref(esmStore, magicBoltState.mSpellId);
                const MWWorld::Ptr& ptr = ref.getPtr();
                effects = &esmStore.get<ESM::Enchantment>().find(ptr.getClass().getEnchantment(ptr))->mEffects;
            }
            cast.inflict(target, *effects, ESM::RT_Target);

            magicBoltState.mToDelete = true;
        }

        for (auto& projectileState : mProjectiles)
        {
            if (projectileState.mToDelete)
                cleanupProjectile(projectileState);
        }

        for (auto& magicBoltState : mMagicBolts)
        {
            if (magicBoltState.mToDelete)
                cleanupMagicBolt(magicBoltState);
        }
        mProjectiles.erase(std::remove_if(mProjectiles.begin(), mProjectiles.end(),
                               [](const State& state) { return state.mToDelete; }),
            mProjectiles.end());
        mMagicBolts.erase(
            std::remove_if(mMagicBolts.begin(), mMagicBolts.end(), [](const State& state) { return state.mToDelete; }),
            mMagicBolts.end());
    }

    void ProjectileManager::cleanupProjectile(ProjectileManager::ProjectileState& state)
    {
        mParent->removeChild(state.mNode);
        mPhysics->removeProjectile(state.mProjectileId);
        state.mToDelete = true;
    }

    void ProjectileManager::cleanupMagicBolt(ProjectileManager::MagicBoltState& state)
    {
        mParent->removeChild(state.mNode);
        mPhysics->removeProjectile(state.mProjectileId);
        state.mToDelete = true;
        for (size_t soundIter = 0; soundIter != state.mSounds.size(); soundIter++)
        {
            MWBase::Environment::get().getSoundManager()->stopSound(state.mSounds.at(soundIter));
        }
    }

    void ProjectileManager::clear()
    {
        for (auto& mProjectile : mProjectiles)
            cleanupProjectile(mProjectile);
        mProjectiles.clear();

        for (auto& mMagicBolt : mMagicBolts)
            cleanupMagicBolt(mMagicBolt);
        mMagicBolts.clear();
    }

    void ProjectileManager::write(ESM::ESMWriter& writer, Loading::Listener& progress) const
    {
        for (const ProjectileState& projectile : mProjectiles)
        {
            if (projectile.mCosmetic) // OT3-517: another player's shot is not this game's state
                continue;
            writer.startRecord(ESM::REC_PROJ);

            ESM::ProjectileState state;
            state.mId = projectile.mIdArrow;
            state.mPosition = ESM::Vector3(osg::Vec3f(projectile.mNode->getPosition()));
            state.mOrientation = ESM::Quaternion(osg::Quat(projectile.mNode->getAttitude()));
            state.mCaster = projectile.mCaster;

            state.mBowId = projectile.mBowId;
            state.mVelocity = projectile.mVelocity;
            state.mAttackStrength = projectile.mAttackStrength;

            state.save(writer);

            writer.endRecord(ESM::REC_PROJ);
        }

        for (const MagicBoltState& bolt : mMagicBolts)
        {
            if (bolt.mCosmetic)
                continue;
            writer.startRecord(ESM::REC_MPRJ);

            ESM::MagicBoltState state;
            state.mId = bolt.mIdMagic.at(0);
            state.mPosition = ESM::Vector3(osg::Vec3f(bolt.mNode->getPosition()));
            state.mOrientation = ESM::Quaternion(osg::Quat(bolt.mNode->getAttitude()));
            state.mCaster = bolt.mCaster;
            state.mItem = bolt.mItem;
            state.mSpellId = bolt.mSpellId;
            state.mSpeed = bolt.mSpeed;

            state.save(writer);

            writer.endRecord(ESM::REC_MPRJ);
        }
    }

    bool ProjectileManager::readRecord(ESM::ESMReader& reader, uint32_t type)
    {
        if (type == ESM::REC_PROJ)
        {
            ESM::ProjectileState esm;
            esm.load(reader);

            ProjectileState state;
            state.mCaster = esm.mCaster;
            state.mBowId = esm.mBowId;
            state.mVelocity = esm.mVelocity;
            state.mIdArrow = esm.mId;
            state.mAttackStrength = esm.mAttackStrength;
            state.mToDelete = false;

            VFS::Path::Normalized model;
            try
            {
                MWWorld::ManualRef ref(*MWBase::Environment::get().getESMStore(), esm.mId);
                MWWorld::Ptr ptr = ref.getPtr();
                model = ptr.getClass().getCorrectedModel(ptr);

                state.mProjectileId
                    = mPhysics->addProjectile(state.getCaster(), osg::Vec3f(esm.mPosition), model, false);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Failed to add projectile for " << esm.mId
                                    << " while reading projectile record: " << e.what();
                return true;
            }

            createModel(state, model, osg::Vec3f(esm.mPosition), osg::Quat(esm.mOrientation), false, false,
                osg::Vec4(0, 0, 0, 0));

            mProjectiles.push_back(std::move(state));
            return true;
        }
        if (type == ESM::REC_MPRJ)
        {
            ESM::MagicBoltState esm;
            esm.load(reader);

            MagicBoltState state;
            state.mIdMagic.push_back(esm.mId);
            state.mSpellId = esm.mSpellId;
            state.mCaster = esm.mCaster;
            state.mToDelete = false;
            state.mItem = esm.mItem;
            VFS::Path::NormalizedView texture;

            try
            {
                state.mEffects = getMagicBoltData(
                    state.mIdMagic, state.mSoundIds, state.mSpeed, texture, state.mSourceName, state.mSpellId);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Failed to recreate magic projectile for " << esm.mId << " and spell "
                                    << state.mSpellId << " while reading projectile record: " << e.what();
                return true;
            }

            state.mSpeed = esm.mSpeed; // speed is derived from non-projectile effects as well as
                                       // projectile effects, so we can't calculate it from the save
                                       // file's effect list, which is already trimmed of non-projectile
                                       // effects. We need to use the stored value.

            VFS::Path::Normalized model;
            try
            {
                MWWorld::ManualRef ref(*MWBase::Environment::get().getESMStore(), state.mIdMagic.at(0));
                MWWorld::Ptr ptr = ref.getPtr();
                model = ptr.getClass().getCorrectedModel(ptr);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Failed to get model for " << state.mIdMagic.at(0)
                                    << " while reading projectile record: " << e.what();
                return true;
            }

            osg::Vec4 lightDiffuseColor = getMagicBoltLightDiffuseColor(state.mEffects);
            createModel(state, model, osg::Vec3f(esm.mPosition), osg::Quat(esm.mOrientation), true, true,
                lightDiffuseColor, texture);
            state.mProjectileId = mPhysics->addProjectile(state.getCaster(), osg::Vec3f(esm.mPosition), model, true);

            MWBase::SoundManager* sndMgr = MWBase::Environment::get().getSoundManager();
            for (const auto& soundid : state.mSoundIds)
            {
                MWBase::Sound* sound = sndMgr->playSound3D(
                    esm.mPosition, soundid, 1.0f, 1.0f, MWSound::Type::Sfx, MWSound::PlayMode::Loop);
                if (sound)
                    state.mSounds.push_back(sound);
            }

            mMagicBolts.push_back(std::move(state));
            return true;
        }

        return false;
    }

    size_t ProjectileManager::countSavedGameRecords() const
    {
        // OT3-517: cosmetic shots are never written (write()), so never counted.
        const auto real = [](const State& state) { return !state.mCosmetic; };
        return static_cast<size_t>(std::count_if(mMagicBolts.begin(), mMagicBolts.end(), real))
            + static_cast<size_t>(std::count_if(mProjectiles.begin(), mProjectiles.end(), real));
    }

    void ProjectileManager::saveLoaded(const ESM::ESMReader& reader)
    {
        // Can't do this in readRecord because the vectors might get reallocated as they grow
        if (reader.mActorIdConverter)
        {
            for (ProjectileState& projectile : mProjectiles)
                reader.mActorIdConverter->convert(projectile.mCaster, projectile.mCaster.mIndex);
            for (MagicBoltState& bolt : mMagicBolts)
                reader.mActorIdConverter->convert(bolt.mCaster, bolt.mCaster.mIndex);
        }
    }

    MWWorld::Ptr ProjectileManager::State::getCaster()
    {
        if (!mCasterHandle.isEmpty())
            return mCasterHandle;

        return MWBase::Environment::get().getWorldModel()->getPtr(mCaster);
    }

}
