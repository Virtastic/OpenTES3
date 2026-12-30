// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "objects.hpp"

#include <osg/Group>
#include <osg/UserDataContainer>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <osgUtil/CullVisitor>

#include <components/misc/constants.hpp>
#include <components/sceneutil/nodecallback.hpp>
#endif

#include <components/debug/debuglog.hpp>
#include <components/misc/resourcehelpers.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/sceneutil/unrefqueue.hpp>
#include <components/sceneutil/wgen.hpp>

#include "../mwbase/environment.hpp"
#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/esmstore.hpp"
#include "../mwworld/ptr.hpp"

#include "animation.hpp"
#include "creatureanimation.hpp"
#include "esm4npcanimation.hpp"
#include "npcanimation.hpp"
#include "vismask.hpp"
#include "windowlights.hpp"

namespace MWRender
{
#ifdef __EMSCRIPTEN__
    namespace
    {
        // OT3-1108: how many draws the actors cost. Every drawable a cull visit keeps becomes one
        // render leaf, and CullVisitor numbers each new leaf (_traversalOrderNumber, protected; read
        // through a pointer to member named in a derived class, which the language allows). A cull
        // callback on each actor's base node takes the number before and after its subgraph is
        // visited: the difference is that actor's draws in the view being culled -- the main view
        // (Constants::SceneCamera), a shadow map ("ShadowCamera", mwshadowtechnique.cpp) or another
        // pass (water reflection, local map). Both renderers draw from these leaves. Running totals,
        // published by publishWebActorDraws for the page's [telemetry] actorDraws= (play/index.html)
        // and s990's actor A/B (look-ab.mjs). Web builds only; two integer reads per actor and pass.
        struct LeafNumber : osgUtil::CullVisitor
        {
            static unsigned int of(const osgUtil::CullVisitor& cv) { return cv.*(&LeafNumber::_traversalOrderNumber); }
        };

        struct WebActorDraws
        {
            double mMain = 0, mShadow = 0, mOther = 0, mActors = 0;
        };
        WebActorDraws sWebActorDraws;

        class ActorDrawCounter : public SceneUtil::NodeCallback<ActorDrawCounter, osg::Node*, osgUtil::CullVisitor*>
        {
        public:
            void operator()(osg::Node* node, osgUtil::CullVisitor* cv)
            {
                const unsigned int before = LeafNumber::of(*cv);
                traverse(node, cv);
                const unsigned int added = LeafNumber::of(*cv) - before;
                const osg::Camera* camera = cv->getCurrentCamera();
                const std::string& name = camera ? camera->getName() : std::string();
                if (name == Constants::SceneCamera)
                {
                    sWebActorDraws.mMain += added;
                    if (added > 0)
                        sWebActorDraws.mActors += 1;
                }
                else if (name == "ShadowCamera")
                    sWebActorDraws.mShadow += added;
                else
                    sWebActorDraws.mOther += added;
            }
        };

    }

    void countWebActorDraws(osg::Node* base)
    {
        static const osg::ref_ptr<ActorDrawCounter> sCounter = new ActorDrawCounter;
        if (base != nullptr)
            base->addCullCallback(sCounter);
    }

    void publishWebActorDraws(unsigned int frameNumber)
    {
        if (frameNumber % 4 != 0)
            return;
        EM_ASM(
            {
                var s = {};
                s.main = $0;
                s.shadow = $1;
                s.other = $2;
                s.actors = $3;
                s.frame = $4;
                globalThis.__omwActorDraws = s;
            },
            sWebActorDraws.mMain, sWebActorDraws.mShadow, sWebActorDraws.mOther, sWebActorDraws.mActors,
            static_cast<double>(frameNumber));
    }
#endif

    namespace
    {
        // OT3-1245: Mournhold's streets are an interior: not paged, every window an object of its own. Outside, ObjectPaging
        // lights them.
        void lightWindows(const MWWorld::Ptr& ptr, const std::string& mesh)
        {
            WindowLights* const lights = WindowLights::get();
            osg::Group* const node = ptr.getRefData().getBaseNode();
            if (lights == nullptr || !ptr.getCell()->isQuasiExterior() || !lights->hasPanes(mesh, *node))
                return;
            const auto& cells = MWBase::Environment::get().getESMStore()->get<ESM::Cell>();
            std::vector<SceneUtil::WindowGlow::Door> doors;
            for (const auto& door : ptr.getCell()->getReadOnlyDoors().mList)
            {
                const ESM::Cell* const room = door.mRef.getTeleport() ? cells.search(door.mRef.getDestCell()) : nullptr;
                if (room == nullptr || room->isExterior() || (room->mData.mFlags & ESM::Cell::QuasiEx) != 0)
                    continue;
                const ESM::Position& at = door.mRef.getPosition();
                doors.push_back({ at.pos[0], at.pos[1], at.pos[2], room->mName });
            }
            lights->light(*node, mesh, ptr.getRefData().getPosition().asVec3(), doors);
        }
    }

    Objects::Objects(Resource::ResourceSystem* resourceSystem, const osg::ref_ptr<osg::Group>& rootNode,
        SceneUtil::UnrefQueue& unrefQueue)
        : mRootNode(rootNode)
        , mResourceSystem(resourceSystem)
        , mUnrefQueue(unrefQueue)
    {
    }

    Objects::~Objects()
    {
        if (auto* wgen = SceneUtil::WGen::hooks())
            wgen->clear();
        mObjects.clear();

        for (CellMap::iterator iter = mCellSceneNodes.begin(); iter != mCellSceneNodes.end(); ++iter)
            iter->second->getParent(0)->removeChild(iter->second);
        mCellSceneNodes.clear();
    }

    void Objects::insertBegin(const MWWorld::Ptr& ptr)
    {
        assert(mObjects.find(ptr.mRef) == mObjects.end());

        osg::ref_ptr<osg::Group> cellnode;

        CellMap::iterator found = mCellSceneNodes.find(ptr.getCell());
        if (found == mCellSceneNodes.end())
        {
            cellnode = new osg::Group;
            cellnode->setName("Cell Root");
            mRootNode->addChild(cellnode);
            mCellSceneNodes[ptr.getCell()] = cellnode;
        }
        else
            cellnode = found->second;

        osg::ref_ptr<SceneUtil::PositionAttitudeTransform> insert(new SceneUtil::PositionAttitudeTransform);
        cellnode->addChild(insert);

        insert->getOrCreateUserDataContainer()->addUserObject(new PtrHolder(ptr));

        const float* f = ptr.getRefData().getPosition().pos;

        insert->setPosition(osg::Vec3(f[0], f[1], f[2]));

        const float scale = ptr.getCellRef().getScale();
        osg::Vec3f scaleVec(scale, scale, scale);
        ptr.getClass().adjustScale(ptr, scaleVec, true);
        insert->setScale(scaleVec);

        ptr.getRefData().setBaseNode(std::move(insert));
    }

    void Objects::insertModel(const MWWorld::Ptr& ptr, const std::string& mesh, bool allowLight)
    {
        insertBegin(ptr);
        ptr.getRefData().getBaseNode()->setNodeMask(Mask_Object);
        bool animated = ptr.getClass().useAnim();
        std::string animationMesh = mesh;
        if (animated && !mesh.empty())
        {
            animationMesh = Misc::ResourceHelpers::correctActorModelPath(
                VFS::Path::toNormalized(mesh), mResourceSystem->getVFS());
            if (animationMesh == mesh && Misc::StringUtils::ciEndsWith(animationMesh, ".nif"))
                animated = false;
        }

        osg::ref_ptr<ObjectAnimation> anim(
            new ObjectAnimation(ptr, animationMesh, mResourceSystem, animated, allowLight));
        lightWindows(ptr, mesh);

        mObjects.emplace(ptr.mRef, std::move(anim));
        if (auto* wgen = SceneUtil::WGen::hooks())
            wgen->offer(*ptr.getRefData().getBaseNode());
    }

    void Objects::insertCreature(const MWWorld::Ptr& ptr, const std::string& mesh, bool weaponsShields)
    {
        insertBegin(ptr);
        ptr.getRefData().getBaseNode()->setNodeMask(Mask_Actor);
        SceneUtil::capActorLight(*ptr.getRefData().getBaseNode()); // OT3-2871
#ifdef __EMSCRIPTEN__
        countWebActorDraws(ptr.getRefData().getBaseNode()); // OT3-1108
#endif

        bool animated = true;
        std::string animationMesh
            = Misc::ResourceHelpers::correctActorModelPath(VFS::Path::toNormalized(mesh), mResourceSystem->getVFS());
        if (animationMesh == mesh && Misc::StringUtils::ciEndsWith(animationMesh, ".nif"))
            animated = false;

        // CreatureAnimation
        osg::ref_ptr<Animation> anim;

        if (weaponsShields)
            anim = new CreatureWeaponAnimation(ptr, animationMesh, mResourceSystem, animated);
        else
            anim = new CreatureAnimation(ptr, animationMesh, mResourceSystem, animated);

        if (mObjects.emplace(ptr.mRef, anim).second)
            ptr.getClass().getContainerStore(ptr).setContListener(static_cast<ActorAnimation*>(anim.get()));
    }

    void Objects::insertNPC(const MWWorld::Ptr& ptr)
    {
        insertBegin(ptr);
        ptr.getRefData().getBaseNode()->setNodeMask(Mask_Actor);
        SceneUtil::capActorLight(*ptr.getRefData().getBaseNode()); // OT3-2871
#ifdef __EMSCRIPTEN__
        countWebActorDraws(ptr.getRefData().getBaseNode()); // OT3-1108
#endif

        if (ptr.getType() == ESM::REC_NPC_4)
        {
            osg::ref_ptr<ESM4NpcAnimation> anim(
                new ESM4NpcAnimation(ptr, osg::ref_ptr<osg::Group>(ptr.getRefData().getBaseNode()), mResourceSystem));
            mObjects.emplace(ptr.mRef, anim);
        }
        else
        {
            osg::ref_ptr<NpcAnimation> anim(
                new NpcAnimation(ptr, osg::ref_ptr<osg::Group>(ptr.getRefData().getBaseNode()), mResourceSystem));

            if (mObjects.emplace(ptr.mRef, anim).second)
            {
                ptr.getClass().getInventoryStore(ptr).setInvListener(anim.get());
                ptr.getClass().getInventoryStore(ptr).setContListener(anim.get());
            }
        }
    }

    bool Objects::removeObject(const MWWorld::Ptr& ptr)
    {
        if (!ptr.getRefData().getBaseNode())
            return true;

        const auto iter = mObjects.find(ptr.mRef);
        if (iter != mObjects.end())
        {
            if (auto* wgen = SceneUtil::WGen::hooks())
                wgen->drop(*ptr.getRefData().getBaseNode());
            iter->second->removeFromScene();
            mUnrefQueue.push(std::move(iter->second));
            mObjects.erase(iter);

            if (ptr.getClass().isActor())
            {
                if (ptr.getClass().hasInventoryStore(ptr))
                    ptr.getClass().getInventoryStore(ptr).setInvListener(nullptr);

                ptr.getClass().getContainerStore(ptr).setContListener(nullptr);
            }

            ptr.getRefData().getBaseNode()->getParent(0)->removeChild(ptr.getRefData().getBaseNode());

            ptr.getRefData().setBaseNode(nullptr);
            return true;
        }
        return false;
    }

    void Objects::removeCell(const MWWorld::CellStore* store)
    {
        for (PtrAnimationMap::iterator iter = mObjects.begin(); iter != mObjects.end();)
        {
            MWWorld::Ptr ptr = iter->second->getPtr();
            if (ptr.getCell() == store)
            {
                if (ptr.getClass().isActor() && ptr.getRefData().getCustomData())
                {
                    if (ptr.getClass().hasInventoryStore(ptr))
                        ptr.getClass().getInventoryStore(ptr).setInvListener(nullptr);
                    ptr.getClass().getContainerStore(ptr).setContListener(nullptr);
                }

                if (auto* wgen = SceneUtil::WGen::hooks(); wgen && ptr.getRefData().getBaseNode())
                    wgen->drop(*ptr.getRefData().getBaseNode());
                iter->second->removeFromScene();
                mUnrefQueue.push(std::move(iter->second));
                iter = mObjects.erase(iter);
            }
            else
                ++iter;
        }

        CellMap::iterator cell = mCellSceneNodes.find(store);
        if (cell != mCellSceneNodes.end())
        {
            cell->second->getParent(0)->removeChild(cell->second);
            mCellSceneNodes.erase(cell);
        }
    }

    void Objects::updatePtr(const MWWorld::Ptr& old, const MWWorld::Ptr& cur)
    {
        osg::ref_ptr<osg::Node> objectNode = cur.getRefData().getBaseNode();
        if (!objectNode)
            return;

        MWWorld::CellStore* newCell = cur.getCell();

        osg::Group* cellnode;
        if (mCellSceneNodes.find(newCell) == mCellSceneNodes.end())
        {
            cellnode = new osg::Group;
            mRootNode->addChild(cellnode);
            mCellSceneNodes[newCell] = cellnode;
        }
        else
        {
            cellnode = mCellSceneNodes[newCell];
        }

        osg::UserDataContainer* userDataContainer = objectNode->getUserDataContainer();
        if (userDataContainer)
            for (unsigned int i = 0; i < userDataContainer->getNumUserObjects(); ++i)
            {
                if (dynamic_cast<PtrHolder*>(userDataContainer->getUserObject(i)))
                    userDataContainer->setUserObject(i, new PtrHolder(cur));
            }

        if (objectNode->getNumParents())
            objectNode->getParent(0)->removeChild(objectNode);
        cellnode->addChild(objectNode);

        PtrAnimationMap::iterator iter = mObjects.find(old.mRef);
        if (iter != mObjects.end())
            iter->second->updatePtr(cur);
    }

    Animation* Objects::getAnimation(const MWWorld::Ptr& ptr)
    {
        PtrAnimationMap::const_iterator iter = mObjects.find(ptr.mRef);
        if (iter != mObjects.end())
            return iter->second;

        return nullptr;
    }

    const Animation* Objects::getAnimation(const MWWorld::ConstPtr& ptr) const
    {
        PtrAnimationMap::const_iterator iter = mObjects.find(ptr.mRef);
        if (iter != mObjects.end())
            return iter->second;

        return nullptr;
    }

}
