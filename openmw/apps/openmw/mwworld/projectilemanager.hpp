#ifndef OPENMW_MWWORLD_PROJECTILEMANAGER_H
#define OPENMW_MWWORLD_PROJECTILEMANAGER_H

#include <string>

#include <osg/PositionAttitudeTransform>
#include <osg/ref_ptr>

#include <components/esm3/effectlist.hpp>
#include <components/vfs/pathutil.hpp>

#include "../mwbase/soundmanager.hpp"

#include "ptr.hpp"

namespace MWPhysics
{
    class PhysicsSystem;
}

namespace Loading
{
    class Listener;
}

namespace osg
{
    class Group;
    class Quat;
}

namespace Resource
{
    class ResourceSystem;
}

namespace MWRender
{
    class EffectAnimationTime;
    class RenderingManager;
}

namespace MWWorld
{

    class ProjectileManager
    {
    public:
        ProjectileManager(osg::Group* parent, Resource::ResourceSystem* resourceSystem,
            MWRender::RenderingManager* rendering, MWPhysics::PhysicsSystem* physics);

        /// If caster is an actor, the actor's facing orientation is used. Otherwise fallbackDirection is used.
        void launchMagicBolt(const ESM::RefId& spellId, const MWWorld::Ptr& caster, const osg::Vec3f& fallbackDirection,
            ESM::RefNum item);

        void launchProjectile(const MWWorld::Ptr& actor, const MWWorld::ConstPtr& projectile, const osg::Vec3f& pos,
            const osg::Quat& orient, const MWWorld::Ptr& bow, float speed, float attackStrength);

        // OT3-517 (multiplayer): ANOTHER PLAYER'S SHOT, FOR THE EYE ONLY. Flies an arrow/bolt/thrown
        // weapon (a Weapon record) or a spell bolt (a spell, or an item whose enchantment it is)
        // from that player's puppet, as their engine launched it. A cosmetic projectile can NEVER
        // hit: processHits drops it on contact without projectileHit or CastSpell::inflict (no
        // damage, no effect, no OnPCHitMe, no arrow left in anyone), it is never saved, and it is
        // removed after sCosmeticLifetime seconds whatever happens. The real hit travels on its own
        // path (the peer's avatar / CombatSpellHit). Unknown records are ignored.
        void launchCosmeticProjectile(const MWWorld::Ptr& caster, const ESM::RefId& projectileId,
            const osg::Vec3f& pos, const osg::Vec3f& direction, float speed);
        void launchCosmeticMagicBolt(
            const ESM::RefId& spellId, const MWWorld::Ptr& caster, const osg::Vec3f& pos, const osg::Vec3f& direction);

        void updateCasters();

        void update(float dt);

        void processHits();

        /// Removes all current projectiles. Should be called when switching to a new worldspace.
        void clear();

        void write(ESM::ESMWriter& writer, Loading::Listener& progress) const;
        bool readRecord(ESM::ESMReader& reader, uint32_t type);
        size_t countSavedGameRecords() const;
        void saveLoaded(const ESM::ESMReader& reader);

    private:
        osg::ref_ptr<osg::Group> mParent;
        Resource::ResourceSystem* mResourceSystem;
        MWRender::RenderingManager* mRendering;
        MWPhysics::PhysicsSystem* mPhysics;
        float mCleanupTimer;

        struct State
        {
            osg::ref_ptr<osg::PositionAttitudeTransform> mNode;
            std::shared_ptr<MWRender::EffectAnimationTime> mEffectAnimationTime;

            ESM::RefNum mCaster;
            MWWorld::Ptr mCasterHandle;

            MWWorld::Ptr getCaster();

            // MW-ids of a magic projectile
            std::vector<ESM::RefId> mIdMagic;

            // MW-id of an arrow projectile
            ESM::RefId mIdArrow;

            int mProjectileId;
            bool mToDelete;

            // OT3-517: mirrored from another player's engine; never hits, never saved (see
            // launchCosmeticProjectile). mCosmeticTtl: seconds left before it is removed.
            bool mCosmetic = false;
            float mCosmeticTtl = 0.f;

            // Finding 2656: where it began and how long it flies, for the simulator (mwmp/shotlife.hpp).
            osg::Vec3f mStart;
            float mSeconds = 0.f;
        };

        struct MagicBoltState : public State
        {
            ESM::RefId mSpellId;

            // Name of item to display as effect source in magic menu (in case we casted an enchantment)
            std::string mSourceName;

            ESM::EffectList mEffects;

            float mSpeed;
            // Refnum of the casting item
            ESM::RefNum mItem;

            std::vector<MWBase::Sound*> mSounds;
            std::set<ESM::RefId> mSoundIds;
        };

        struct ProjectileState : public State
        {
            // RefID of the bow or crossbow the actor was using when this projectile was fired (may be empty)
            ESM::RefId mBowId;

            osg::Vec3f mVelocity;
            float mAttackStrength;
        };

        std::vector<MagicBoltState> mMagicBolts;
        std::vector<ProjectileState> mProjectiles;

        void cleanupProjectile(ProjectileState& state);
        void cleanupMagicBolt(MagicBoltState& state);
        /// OT3-1063 (finding 012): a mirrored bolt that touched something shows its hit, visual only.
        void showCosmeticBoltHit(const MagicBoltState& state, const Ptr& target, const osg::Vec3f& hitPosition);
        void periodicCleanup(float dt);

        void moveProjectiles(float dt);
        void moveMagicBolts(float dt);

        void createModel(State& state, VFS::Path::NormalizedView model, const osg::Vec3f& pos, const osg::Quat& orient,
            bool rotate, bool createLight, osg::Vec4 lightDiffuseColor, VFS::Path::NormalizedView texture = {});
        void update(State& state, float duration);

        void operator=(const ProjectileManager&);
        ProjectileManager(const ProjectileManager&);
    };

}

#endif
