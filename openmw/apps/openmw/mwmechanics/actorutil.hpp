#ifndef OPENMW_MWMECHANICS_ACTORUTIL_H
#define OPENMW_MWMECHANICS_ACTORUTIL_H

#include <set>
#include <vector>

#include <osg/Vec3f>

#include <components/esm/attr.hpp>

namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{
    MWWorld::Ptr getPlayer();
    bool isPlayerInCombat();
    bool canActorMoveByZAxis(const MWWorld::Ptr& actor);
    bool hasWaterWalking(const MWWorld::Ptr& actor);
    bool isTargetMagicallyHidden(const MWWorld::Ptr& actor);

    /** Squared distance from `actorPos` to the nearest simulation viewpoint: the player, or
     *  any sim anchor, whichever is closest. On a normal client there are no anchors, so this
     *  is exactly the vanilla player-distance check. Anchor comparisons are horizontal-plane
     *  only — anchors carry z=0, so height alone must never push an actor out of range.
     *
     *  THE ONE COPY. This reduction used to be pasted per call site, and the animation/
     *  movement gate was missed: NPCs in anchored cells got AI that decided to attack and a
     *  character controller that never moved anyone — frozen NPCs under a healthy holder.
     *  Every range gate calls this (or inSimProcessingRange below); never paste a third copy.
     *
     *  OT3-288: exact for any result up to `actors processing range` (the anchors are looked up
     *  in the cells around the actor, MWWorld::SimAnchorGrid); beyond that range the value is
     *  only guaranteed to be beyond it too. Every caller compares against that range. */
    float nearestSimDistanceSqr(const osg::Vec3f& actorPos);

    /** Should this actor be processed at all? True inside `actors processing range` of the
     *  nearest simulation viewpoint, and ALWAYS for an actor in an interior the server holds:
     *  distance across a door is meaningless (the room may be a mile away in world units), so
     *  a range check would cull exactly the NPCs the server asked to simulate. */
    bool inSimProcessingRange(const MWWorld::Ptr& actor);

    /** That range for this actor: `actors processing range`, but farther for a creature on a page with `web far
     *  creatures` (OT3-3717, mwmp/farbeasts.hpp). Never farther on the sim peer or offline. */
    float actorProcessingRange(const MWWorld::Ptr& actor);

    /** SIM PEER ONLY (OPENMW_MP_SYSTEM, with anchors set), OT3-288: should this object's local
     *  scripts (mwscript and Lua onUpdate) skip this frame? True when it is outside
     *  inSimProcessingRange: its cell is loaded only as the ring around a player (or held idle)
     *  and nobody is within the processing range. Never for the peer's own player, an avatar or
     *  a puppet. Always false on clients and in single player, which run every active cell's
     *  scripts as vanilla does, and on the peer when OPENMW_MP_SCRIPT_RANGE_GATE=0. */
    bool skipSimScripts(const MWWorld::Ptr& ptr);

    /** SIM PEER ONLY, OT3-656: N of [simPeer] farActorTick (OPENMW_MP_FAR_ACTOR_TICK, read once;
     *  unset on a peer = 4). An actor that isSimAsleep pays its remaining per-frame work (magic
     *  effects, fatigue, timers) every Nth frame with the skipped time added, the peer leaves
     *  out work nobody observes on it (head tracking, steering round actors nobody is near,
     *  animating objects nobody is near). 0 = off: ALWAYS 0 on clients and in single player
     *  (they run the vanilla path, untouched), and on a peer given 0 or 1. */
    int simFarActorTick();

    /** SIM PEER ONLY, OT3-656: is this actor asleep this frame? True when the tiering is on
     *  (simFarActorTick > 0, anchors set) and the actor is outside every player's processing
     *  range (`inProcessingRange` is the caller's inSimProcessingRange, so a held interior never
     *  sleeps), alive, not knocked down, not in combat or pursuit, not following or escorting,
     *  and idle (a Wander package or none: a script's AiTravel, AiActivate, AiCast keep it
     *  awake). Never the peer's own player, an avatar or a puppet. Nothing is stored: the answer
     *  is recomputed every frame, so an actor wakes the frame a player comes in range, a fight
     *  starts or a script gives it a package. Always false on clients and in single player. */
    bool isSimAsleep(const MWWorld::Ptr& actor, bool inProcessingRange);

    /** OT3-656: what the tiering did in the last mechanics frame, for the peer's stats
     *  (MechanicsManager::reportStats, the "[mp] sim tiers" log line). All zero off the peer. */
    struct SimTierCounts
    {
        unsigned mActors = 0; ///< actors in loaded cells
        unsigned mInRange = 0; ///< of those, inside a player's processing range (or a held interior)
        unsigned mAsleep = 0; ///< asleep this frame
        unsigned mAsleepTicked = 0; ///< asleep actors whose accumulated tick ran this frame
        unsigned mObjects = 0; ///< animated objects (activators, containers, doors, lights)
        unsigned mObjectsSkipped = 0; ///< of those, not updated: outside every player's range
    };
    SimTierCounts& simTierCounts();

    /** The player, or on the sim peer a PLAYER'S BODY (an avatar): every rule gated on
     *  "attacker == getPlayer()" -- the sneak-attack critical, weapon skill use, OnPCHitMe --
     *  ran on the owner's dead local copy and never on the avatar that actually lands the
     *  blow. This is the predicate those gates want. */
    bool isPlayerOrAvatar(const MWWorld::Ptr& actor);

    /** The player or avatar this actor sides with (follows, escorts): the target of the first
     *  side-with package in its AiSequence that passes isPlayerOrAvatar. Empty when none. A
     *  companion's crime is its leader's, and on the peer the leader is an avatar. */
    MWWorld::Ptr getPlayerLeader(const MWWorld::Ptr& actor);

    /** SIM PEER ONLY, finding 2430 (mwmp/donewith.hpp). noteFallen: `actor` was in a fight with the player's body `body`, or with
     *  what fights for them, and that player died. doneWithSide: does `actor` leave `other` alone for it, a player or whoever
     *  goes with them? tickFallen: whom they have left behind, every second. */
    void noteFallen(const MWWorld::Ptr& actor, const MWWorld::Ptr& body);
    bool doneWithSide(const MWWorld::Ptr& actor, const MWWorld::Ptr& other);
    void tickFallen(float duration);
    /** ...and the first blow of a creature that a living player summoned is that player's: `victim` is not done with them any more. */
    void noteSummonBlow(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker);

    /** OT3-1063 (finding 525), SIM PEER ONLY: the player whose side this body is on, 0 = nobody's (and
     *  everywhere else). An avatar is its player's; a summon is its summoner's; a follower, an escort
     *  and a commanded creature are their leader's, up the chain. When Command runs out the
     *  package goes, and the creature is the world's again. */
    int playerSide(const MWWorld::Ptr& actor);
    /** Finding 1146: the player this body is or serves, for who may walk past whom (mwmp/bodypass.hpp). On the sim
     *  peer playerSide; on a client the player this copy is or serves, MWMP::kOwnMaster for our own body, and 0 for
     *  whoever serves us (solid, as in the original). Always 0 in single player. */
    int bodyMaster(const MWWorld::Ptr& actor);
    /** OT3-3383, SIM PEER: is it on a player's side only because of a Command (playerSide)? Not a summon, nor a companion
     *  who was commanded on top of it. */
    bool servesByCommand(const MWWorld::Ptr& actor);
    // Finding 1233, SIM PEER: an NPC that is following or escorting a player right now (not while it fights).
    // Creatures are left out: the clients are not told whom one follows, and both engines must agree.
    bool walksWithPlayer(const MWWorld::Ptr& actor);
    /** May `actor` fight `target`, as far as the players they side with go (mwmp/playersides.hpp)?
     *  Two players' sides only while the server lets the one hurt the other (PvpPairs). */
    bool playerSidesMayFight(const MWWorld::Ptr& actor, const MWWorld::Ptr& target);
    /** Findings 1615 and 1862, SIM PEER: is \a target in a fight that makes a blow of \a attacker no assault
     *  (mwmp/playersides.hpp fightExcusesBlow)? Another player's fight does not. */
    bool foughtBySideOf(const MWWorld::Ptr& target, const MWWorld::Ptr& attacker);
    /** Finding 1866, SIM PEER: \a payer (a player's body) has paid the fine: does a witness stop fighting \a leader (another
     *  player's body) as well (mwmp/playersides.hpp fineEndsFight)? */
    bool finePaidFor(const MWWorld::Ptr& payer, const MWWorld::Ptr& leader);
    /** Finding 961, SIM PEER ONLY: does a swing or a shot of `attacker` go past `target` to whoever
     *  stands behind it (mwmp/playersides.hpp strikePassesBy)? A body on another player's side that
     *  the attacker's player may not harm, and of which there is no copy for him to fight. */
    bool strikePassesBy(const MWWorld::Ptr& attacker, const MWWorld::Ptr& target);
    /// Findings 022 and 1526: those of \a neighbors that follow another member of \a player's party (a companion, a summoned
    /// creature), added to \a out: no witnesses against the player, and no observers for the sneak sign.
    /// (mechanicsmanagerimp.cpp)
    void addPartyFollowersOf(
        const MWWorld::Ptr& player, const std::vector<MWWorld::Ptr>& neighbors, std::set<MWWorld::Ptr>& out);
    /** Findings 962 and 974: may this effect of `caster` not land on `target`, because their two players may not
     *  fight (mwmp/playersides.hpp magicRefused)? Always false off the sim peer. */
    bool magicRefused(const MWWorld::Ptr& caster, const MWWorld::Ptr& target, bool harmful, bool takesAway);
    /** Finding 972, SIM PEER ONLY: does harmful magic of `caster`, a summon or companion of some player,
     *  leave `target` alone, a peaceful actor everybody shares who fights nobody on that side
     *  (mwmp/playersides.hpp strayMagicSpares)? */
    bool strayMagicSpares(const MWWorld::Ptr& caster, const MWWorld::Ptr& target);

    /** Finding 1616 (sim peer): the player whose summon, companion or commanded creature `caster` is, when what it does
     *  to `target`, whom it fights, belongs in that player's own fight with a private copy; else 0
     *  (mwmp/playersides.hpp creatureForks). */
    int creatureForksFor(const MWWorld::Ptr& caster, const MWWorld::Ptr& target);
    /** Finding 1617 (sim peer): `attacker` struck or cast at `victim`, a player or a creature of theirs, whose elemental
     *  shield or Reflect sends harm back. True: `attacker` is a peaceful person everybody shares, so the harm is not
     *  done; that player's own fight with a private copy has been asked for, and the next ones land there. */
    bool backfireForks(const MWWorld::Ptr& attacker, const MWWorld::Ptr& victim);
    /** SIM PEER ONLY: would a player's first blow on this actor open a private fight with a copy of it, as
     *  far as the engine can tell (mwmp/strikehold.hpp holdsStrike; scripts/mp/forkrule.lua decides)? */
    bool forksForStriker(const MWWorld::Ptr& target);

    /** SIM PEER ONLY (OPENMW_MP_SYSTEM): the avatar nearest `ptr` -- same cell, or both outdoors
     *  -- for an mwscript that names "Player" (GetLOS, GetDetected). There the player is the
     *  peer's idle dummy, parked wherever, so a guard's "can I see the player" asked about
     *  nobody. Empty everywhere else (singleplayer, clients) and when no avatar qualifies:
     *  callers fall back to the vanilla lookup, unchanged. OT3-341: while a script runs for a
     *  known player (MWMP::currentCauser), that player's avatar wins when it qualifies. */
    MWWorld::Ptr nearestAvatarTo(const MWWorld::Ptr& ptr);

    /** OT3-341, SIM PEER ONLY: the body (avatar) of the player the running script serves
     *  (MWMP::currentCauser), wherever it stands. Empty off the peer, with no causer, or when
     *  that player has no avatar loaded. */
    MWWorld::Ptr causerAvatar();

    /** MP (Phase 2): the werewolf stat swap, actor-generic. These used to live on
     *  MWWorld::Player (saveStats/setWerewolfStats/restoreStats), so only the singleton
     *  player could ever transform correctly; the snapshot now lives in the actor's own
     *  NpcStats. */
    void saveWerewolfStats(const MWWorld::Ptr& actor);
    /** `scaleHealth` false (OT3-1028): the health maximum is left alone -- an AVATAR's is its
     *  owner's, and the owner's engine already scaled it (its base claim carries fWereWolfHealth). */
    void applyWerewolfStats(const MWWorld::Ptr& actor, bool scaleHealth = true);
    void restoreWerewolfStats(const MWWorld::Ptr& actor, bool scaleHealth = true);

    /** E5 (MP): apply a level-up to `actor` with the chosen attribute picks (typically 3).
     *  This is the APPLY half only — selection UI is the caller's problem — extracted from
     *  LevelupDialog::onOkButtonClicked so a headless peer can level a character at all:
     *  before this, the only code that could spend a level lived inside a MyGUI dialog. */
    void applyLevelup(const MWWorld::Ptr& actor, const std::vector<ESM::Attribute::AttributeID>& attributes);
}

#endif
