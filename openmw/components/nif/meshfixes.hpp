#ifndef OPENMW_COMPONENTS_NIF_MESHFIXES_HPP
#define OPENMW_COMPONENTS_NIF_MESHFIXES_HPP

#include <array>
#include <cstddef>
#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include <osg/Vec2f>
#include <osg/Vec3f>

namespace Nif
{
    struct NIFFile;

    /// OT3-214: hand fixes for individual meshes (seams, broken UVs, bad normals), kept as DATA
    /// and applied to the player's own file when it loads -- never shipped as replacement NIFs.
    ///
    /// The list is YAML (openmw/files/data/meshfixes/meshfixes.yaml, VFS path
    /// meshfixes/meshfixes.yaml); see that file for the format. Each fix names a mesh path, an
    /// optional content hash (so a mod's replacement with the same path is left alone), a shape
    /// by name, and either one vertex to correct, one triangle to drop, (OT3-964) an alpha fix
    /// that turns sorted alpha blending into an alpha test, or (OT3-1075) a texture name to remap.
    /// OT3-2480: one step of a `patch`, run in the order written (see MeshFix::mPatch).
    struct MeshPatchStep
    {
        enum class Kind : std::uint8_t
        {
            Uv, ///< `uv <vertex> <u> <v>`: the vertex' texture coordinate (set 0)
            Copy, ///< `copy <vertex> [<u> <v>]`: a copy of the vertex, all it carries, at the end of the list
            Back, ///< `back <vertex>`: the same with the normal the other way, for the back of a face
            Triangle, ///< `tri <triangle> <a> <b> <c>`: the triangle runs over these vertices
            Add, ///< `add <a> <b> <c>`: one more triangle at the end of the list
            Drop, ///< `drop <triangle>`
        };
        Kind mKind = Kind::Uv;
        bool mHasUV = false;
        std::array<std::uint16_t, 4> mIndex{};
        osg::Vec2f mUV;
    };

    struct MeshFix
    {
        /// NiTriShape name, case-insensitive; first match in record order. For an alpha fix:
        /// every shape of that name, and empty = every shape drawn with sorted blending.
        std::string mShape;
        std::optional<unsigned> mVertex;
        std::optional<osg::Vec3f> mPosition;
        std::optional<osg::Vec3f> mNormal;
        std::optional<osg::Vec2f> mUV;
        unsigned mUVSet = 0;
        std::optional<unsigned> mDropTriangle;
        /// OT3-964 (`alpha: test`): the shapes' effective NiAlphaProperty becomes blend off, test
        /// on, GREATER this threshold (0-255). Sorted blended shapes sit in the transparent bin,
        /// which the optimizer never merges; on binary alpha (DXT1 leaves) a test draws the same
        /// pixels, unsorted, and lets the shapes merge.
        std::optional<std::uint8_t> mAlphaTest;
        /// OT3-1190 (`blend: keep`, with `alpha: test`): the blending stays on, so the edge stays soft; the test only stops
        /// texels as clear as that from writing depth and hiding what is drawn after them.
        bool mKeepBlend = false;
        /// OT3-1190 (`switch: hair`): applied only when the caller passes hairFixes.
        bool mHairSwitch = false;
        /// OT3-1075 (`texture: {from: <name>, to: <name>}`): every external NiSourceTexture of the
        /// file whose name is `from` (case-insensitive, either slash) names `to` instead. The
        /// loader then resolves `to` as it resolves any texture name (textures/ prefix, the .dds
        /// sibling). For a texture the file names but no archive holds (the checker texture).
        /// Render only: collision never reads a texture, so the sim peer is unaffected.
        std::optional<std::string> mTextureFrom;
        std::string mTextureTo;
        /// OT3-1131 (`collision: none`, with `shape`): every NiGeometry of that name (case-insensitive)
        /// is left out of the collision shape (NiGeometry::mNoCollision); it still draws. For the leaf
        /// cards of a flora mesh with no RootCollisionNode, whose whole render geometry otherwise
        /// collides: the fronds of a fern stop the player (and an NPC's path) a hand's width before
        /// anything visible. Applied only when the caller passes collisionFixes (the server's
        /// [engine] meshCollisionFixes, the same value on the browsers and the sim peer).
        bool mNoCollision = false;
        /// OT3-1400 (`hide: <shape name>`): every NiGeometry of that name gets the hidden flag
        /// (NiAVObject::Flag_Hidden). The node stays in the tree (an emitter may hang from its
        /// parent), it just draws nothing. For the untextured marker boxes the retail meshes
        /// leave visible (the magenta Box01 of the grotto bubbles, the blue one of the Sotha Sil
        /// steam jets). Render only, always applied: collision does not read the flag.
        bool mHide = false;
        /// OT3-2480 (`patch: "uv 3 0.5 0.25; copy 7 0 1; tri 12 3 4 40; add 1 2 3"`, with `shape`): many
        /// small steps on one shape in one string, because a repair of a face's texture or of a missing
        /// back takes a handful of them and a YAML map for each costs boot time. All but `uv` need the
        /// entry's `drawn_only: true`. A step that does not match the file ends the patch there.
        std::vector<MeshPatchStep> mPatch;
    };

    struct MeshFixEntry
    {
        std::string mHash; ///< lowercase hex of NIFFile::mHash; empty = any version of the file
        std::vector<MeshFix> mFixes;
        /// OT3-2480 (`drawn_only: true`): the vertex and triangle fixes change what is drawn; the
        /// collision keeps the shapes as they were before this entry (NiTriShape::mCollisionData), so
        /// what people walk on, the sim peer and the navigation mesh stay as they were.
        bool mDrawnOnly = false;
    };

    class MeshFixList
    {
    public:
        /// Throws std::runtime_error on malformed input (the message names the entry).
        static MeshFixList parse(std::string_view yaml);

        /// Entries for a mesh path (VFS-normalised: lowercase, forward slashes), or nullptr.
        const std::vector<MeshFixEntry>* find(std::string_view normalizedPath) const;

        std::size_t size() const { return mEntries.size(); }

    private:
        std::map<std::string, std::vector<MeshFixEntry>, std::less<>> mEntries;
    };

    /// Lowercase hex of a NIFFile hash, the form the fix list uses.
    std::string hashToHex(std::string_view hash);

    struct MeshFixStats
    {
        std::size_t mApplied = 0;
        std::size_t mSkipped = 0; ///< shape/vertex/triangle not found: the file is not the one the fix was written for
        bool mHashMismatch = false;
    };

    struct NiAlphaProperty;

    /// OT3-964: blending off, testing on with GREATER `threshold`; the other bits (blend modes,
    /// NoSorter) are kept, so the change is exactly the one the fix names. `keepBlend`: blending stays on.
    void makeAlphaTested(NiAlphaProperty& property, std::uint8_t threshold, bool keepBlend = false);

    /// Applies the matching entries to a freshly parsed file. Runs before Nif::cleanupFile so
    /// vertex and triangle indices are the file's own. `alphaFixes` false ([Models] mesh fix
    /// alpha off, the page's ?meshalpha=0) leaves every alpha fix out -- neither applied nor
    /// counted -- so the leaves draw as the file has them (the OT3-964 before/after).
    /// OT3-1131: `collisionFixes` false (the default, [Models] mesh fix collision off) leaves every
    /// `collision: none` fix out, neither applied nor counted. It changes what collides, so it must
    /// be the same on every process of one world: the server decides it.
    /// OT3-1190: `hairFixes` false (the default, [Models] mesh fix hair off) leaves every fix with `switch: hair` out, the same way. Visual only.
    MeshFixStats applyMeshFixes(
        NIFFile& file, const std::vector<MeshFixEntry>& entries, bool alphaFixes = true, bool collisionFixes = false,
        bool hairFixes = false);
}

#endif
