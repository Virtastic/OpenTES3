#ifndef OPENMW_COMPONENTS_NIF_MESHFIXES_HPP
#define OPENMW_COMPONENTS_NIF_MESHFIXES_HPP

#include <cstddef>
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
    /// by name, and either one vertex to correct or one triangle to drop.
    struct MeshFix
    {
        std::string mShape; ///< NiTriShape name, case-insensitive; first match in record order
        std::optional<unsigned> mVertex;
        std::optional<osg::Vec3f> mPosition;
        std::optional<osg::Vec3f> mNormal;
        std::optional<osg::Vec2f> mUV;
        unsigned mUVSet = 0;
        std::optional<unsigned> mDropTriangle;
    };

    struct MeshFixEntry
    {
        std::string mHash; ///< lowercase hex of NIFFile::mHash; empty = any version of the file
        std::vector<MeshFix> mFixes;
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

    /// Applies the matching entries to a freshly parsed file. Runs before Nif::cleanupFile so
    /// vertex and triangle indices are the file's own.
    MeshFixStats applyMeshFixes(NIFFile& file, const std::vector<MeshFixEntry>& entries);
}

#endif
