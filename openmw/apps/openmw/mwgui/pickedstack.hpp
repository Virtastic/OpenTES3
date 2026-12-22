#ifndef MWGUI_PICKEDSTACK_H
#define MWGUI_PICKEDSTACK_H

#include <algorithm>
#include <cstddef>

namespace MWGui
{
    /// The stack a count dialog asks about. A row number is only good until the model's next update, and in a
    /// world that does not stop the pack changes while the dialog is up: a torch burns out, a friend's quest
    /// step gives an item. So the item is kept, and its row looked up again at the answer.
    template <class Base>
    class PickedStack
    {
    public:
        void set(const Base& base) { mBase = base; }

        /// The row the stack is on now, -1 when it is gone. count is cut to what is left of it.
        template <class Model>
        int find(Model& model, std::size_t& count) const
        {
            for (std::size_t i = 0; i < model.getItemCount(); ++i)
            {
                const auto item = model.getItem(static_cast<int>(i));
                if (!(item.mBase == mBase))
                    continue;
                count = std::min(count, static_cast<std::size_t>(item.mCount));
                return count == 0 ? -1 : static_cast<int>(i);
            }
            return -1;
        }

    private:
        Base mBase{};
    };
}

#endif
