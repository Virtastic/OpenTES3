#ifndef OPENMW_COMPONENTS_SDLUTIL_WEBRELATIVEMOTION_H
#define OPENMW_COMPONENTS_SDLUTIL_WEBRELATIVEMOTION_H

namespace SDLUtil
{
    /// Mouse deltas on the web, back in the screen's own pixels. SDL's emscripten backend multiplies each
    /// one by canvas pixels per CSS pixel. The canvas is sized by the pixel budget and the antialiasing
    /// factor, so the speed of the camera followed graphics options and the window's size. A desktop
    /// window's deltas know nothing of either.
    class WebRelativeMotion
    {
    public:
        /// The mouse id (SDL_MouseMotionEvent::which) a motion gets that came in while no pointer lock was held.
        static constexpr unsigned sFreeCursor = 0x46524545;

        /// Device pixels of the window per canvas pixel.
        static double scale(double canvasWidth, double cssWidth, double devicePixelRatio)
        {
            if (!(canvasWidth > 0 && cssWidth > 0 && devicePixelRatio > 0))
                return 1;
            return cssWidth * devicePixelRatio / canvasWidth;
        }

        int x(int rel, double scale) { return take(mRestX, rel, scale); }
        int y(int rel, double scale) { return take(mRestY, rel, scale); }

        /// Whether motion in play is the camera's. When the browser ends the pointer lock (Esc, Alt+Tab) SDL
        /// goes on reporting the free cursor, its first step counted from wherever SDL's own cursor had
        /// drifted during the lock: up to the window's width at once. Where a lock was never given the free
        /// cursor is all there is, and it does turn the view.
        bool isLook(bool locked)
        {
            mEverLocked |= locked;
            return locked || !mEverLocked;
        }

    private:
        /// The part below one pixel waits for the next event: a slow hand must not be rounded away.
        static int take(double& rest, int rel, double scale)
        {
            rest += rel * scale;
            const int whole = static_cast<int>(rest);
            rest -= whole;
            return whole;
        }

        double mRestX = 0;
        double mRestY = 0;
        bool mEverLocked = false;
    };
}

#endif
