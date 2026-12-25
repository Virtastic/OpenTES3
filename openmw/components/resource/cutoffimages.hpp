#ifndef OPENMW_COMPONENTS_RESOURCE_CUTOFFIMAGES_H
#define OPENMW_COMPONENTS_RESOURCE_CUTOFFIMAGES_H

#include <algorithm>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>
#include <vector>

// Finding 1350: the pictures whose file is there but could not be read (the connection was away longer than a read
// is retried). Each gets a stand-in of its own, which everything that asks for the file meanwhile shares, and which
// takes the real picture's bytes once they can be had: both renderers upload an image again when it changed, so
// whatever wears it is right without being loaded again.
namespace Resource
{
    // Ref: a strong pointer. Weak: made from a Ref, with `bool lock(Ref&) const`.
    template <class Image, class Ref, class Weak>
    class CutOffImages
    {
    public:
        // Any thread. `make`: a new stand-in.
        template <class Make>
        Ref standIn(const std::string& path, bool disableFlip, Make&& make)
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            for (const Entry& e : mEntries)
                if (Ref image; e.mPath == path && e.mDisableFlip == disableFlip && e.mImage.lock(image))
                    return image;
            Ref image = make();
            mEntries.push_back(Entry{ path, disableFlip, Weak(image) });
            return image;
        }

        // The thread that draws, between two frames. `ready(path)`: 1 when the file can be read without waiting.
        // `load(path, disableFlip)`: the image, or a stand-in when it failed again. One file a call; how many were
        // filled.
        template <class Ready, class Load>
        std::size_t refill(Ready&& ready, Load&& load)
        {
            std::vector<Entry> ask;
            {
                const std::lock_guard<std::mutex> lock(mMutex);
                Ref image;
                std::erase_if(mEntries, [&](const Entry& e) { return e.mTries >= sTries || !e.mImage.lock(image); });
                ask.assign(mEntries.begin(), mEntries.begin() + std::min<std::size_t>(mEntries.size(), sAsk));
            }
            for (const Entry& e : ask)
            {
                Ref image;
                if (ready(e.mPath) != 1 || !e.mImage.lock(image))
                    continue;
                const Ref real = load(e.mPath, e.mDisableFlip); // may come back to standIn()
                const bool filled = real && real != image && real->data() != nullptr;
                if (filled)
                    fill(*image, *real);
                const std::lock_guard<std::mutex> lock(mMutex);
                for (std::size_t i = 0; i < mEntries.size(); ++i)
                    if (mEntries[i].mPath == e.mPath && mEntries[i].mDisableFlip == e.mDisableFlip)
                    {
                        if (filled)
                            mEntries.erase(mEntries.begin() + i);
                        else
                            ++mEntries[i].mTries; // its bytes are here and still no picture: a broken file
                        break;
                    }
                return filled ? 1 : 0;
            }
            return 0;
        }

        // Any thread. Whether somebody wears a stand-in for this file.
        bool holds(std::string_view path) const
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            Ref image;
            return std::any_of(mEntries.begin(), mEntries.end(),
                [&](const Entry& e) { return e.mPath == path && e.mImage.lock(image); });
        }

        std::size_t size() const
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            return mEntries.size();
        }

    private:
        static constexpr std::size_t sAsk = 8; // files asked for at a time
        static constexpr int sTries = 3;

        struct Entry
        {
            std::string mPath;
            bool mDisableFlip = false;
            Weak mImage;
            int mTries = 0;
        };

        static void fill(Image& to, const Image& from)
        {
            const std::size_t size = from.getTotalSizeInBytesIncludingMipmaps();
            unsigned char* bytes = new unsigned char[size];
            std::memcpy(bytes, from.data(), size);
            to.setImage(from.s(), from.t(), from.r(), from.getInternalTextureFormat(), from.getPixelFormat(),
                from.getDataType(), bytes, Image::USE_NEW_DELETE, from.getPacking(), from.getRowLength());
            to.setMipmapLevels(from.getMipmapLevels());
            to.dirty();
        }

        mutable std::mutex mMutex;
        std::vector<Entry> mEntries;
    };
}

#endif
