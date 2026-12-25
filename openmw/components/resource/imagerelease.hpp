#ifndef OPENMW_COMPONENTS_RESOURCE_IMAGERELEASE_H
#define OPENMW_COMPONENTS_RESOURCE_IMAGERELEASE_H

// OT3-1653: freeing the CPU copy of a texture the WebGPU renderer has uploaded. The engine keeps every
// decoded image (setUnRefImageDataAfterApply(false)), and OSG's own release would free it before the
// WebGPU bridge has read it, so the bridge asks once its own upload is done.
namespace Resource
{
    enum class ImageRelease
    {
        Released,
        Later, // somebody else holds the image: a loading thread, a texture not uploaded yet
        Never, // not the cache's file image, written by the CPU, or already freed
    };

    // `cached`: what the image cache holds under the image's name, with the cache locked, so no thread can
    // take a reference meanwhile. `uploads`: the live textures of this image that have uploaded it. The
    // bytes go only when those and the cache are its only holders. Size, formats, mip offsets
    // and modified count stay: osg::Image::compare reads them, and SharedStateManager could no longer merge
    // a texture decoded again from this file with the one on the GPU.
    template <class Image>
    ImageRelease releaseUploadedImage(Image& image, const Image* cached, int uploads)
    {
        if (&image != cached || image.data() == nullptr || image.getDataVariance() == Image::DYNAMIC)
            return ImageRelease::Never;
        if (image.referenceCount() != uploads + 1)
            return ImageRelease::Later;
        const auto mips = image.getMipmapLevels();
        const unsigned modified = image.getModifiedCount();
        image.setImage(image.s(), image.t(), image.r(), image.getInternalTextureFormat(), image.getPixelFormat(),
            image.getDataType(), nullptr, Image::NO_DELETE, image.getPacking(), image.getRowLength());
        image.setMipmapLevels(mips);
        image.setModifiedCount(modified);
        return ImageRelease::Released;
    }
}

#endif
