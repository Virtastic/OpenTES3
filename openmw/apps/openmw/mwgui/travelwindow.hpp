#ifndef MWGUI_TravelWINDOW_H
#define MWGUI_TravelWINDOW_H

#include "referenceinterface.hpp"
#include "windowbase.hpp"

#include <string>

#include <components/esm/position.hpp>

#include "tripdelay.hpp"

namespace MyGUI
{
    class Gui;
    class Widget;
}

namespace MWGui
{
    class TravelWindow : public ReferenceInterface, public WindowBase
    {
    public:
        TravelWindow();

        void setPtr(const MWWorld::Ptr& actor) override;

        std::string_view getWindowIdForLua() const override { return "Travel"; }

#ifdef __EMSCRIPTEN__
        /// OT3-3175: takes the trip that was bought two frames ago, when the page's loading screen is up. Engine::frame
        /// calls it after the input, where the click itself made the trip before.
        void updateWaitingTrip();
#endif

    protected:
        MyGUI::Button* mCancelButton;
        MyGUI::TextBox* mPlayerGold;

        std::vector<MyGUI::Button*> mDestinationButtons;

        MyGUI::ScrollView* mDestinationsView;

        void onCancelButtonClicked(MyGUI::Widget* sender);
        void onTravelButtonClick(MyGUI::Widget* sender);
        void onMouseWheel(MyGUI::Widget* sender, int rel);
        void addDestination(const ESM::RefId& name, const ESM::Position& pos, bool interior);
        void clearDestinations();
        int mCurrentY;

        void updateLabels();

        void onReferenceUnavailable() override;

    private:
        struct Trip
        {
            int mPrice = 0;
            ESM::Position mPosition;
            std::string mDestination;
            bool mInterior = false;
        };

        void travel(const Trip& trip);

#ifdef __EMSCRIPTEN__
        Trip mWaitingTrip;
        TripDelay mTripDelay;
#endif

        bool onControllerButtonEvent(const SDL_ControllerButtonEvent& arg) override;
        size_t mControllerFocus = 0;
    };
}

#endif
