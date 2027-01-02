# Connections Extreme

Connections Extreme is a game where the goal is to combine the 400 items into 20 categories of 20 items.

Each word starts in its own bubble. The bubbles have a bit of physics, repelling each other if they get too close but also having some attraction so as words are merged they naturally compress to maintain density as words are moved around and merged.

# Interaction

The main interaction is dragging words around. You can drag words over other words to combine them. If they are in the same category, they will merge, creating a bigger bubble containing both words. If not, they will vibrate and be pushed apart again. There is a mistakes counter, and this will update by 1.

You can double click a bubble to give it a label and choose a color for it. Bubbles get more saturated the more words are in it, starting grey and being fully saturated when they have the full 20 words.

When a bubble is full, the menu that allows configuring the name and color will show a button to reveal the name of the category.

If all 20 categories are filled, you win.

# Categories

I wrote some categories in [categories](./categories.md). There are currently more than 20 categories, and not all of them are complete. There should be a YAML config file that not only includes the categories and items in them, but also allows you to enable or disable different categories.

There should also be validation. It should validate the following things:
- At least 20 categories enabled
- Each enabled category has exactly 20 items
- No overlap between items in the enabled categories

# Styling, Interface

The HUD is pretty basic. Black and white, thick 2px black borders around everything.

The game interface is also basic. Words are in circled with thick borders, but grey or colored. The text is black.

Some options in the interface include:

- Center: Snaps the camera to the middle
- Shuffle: Moves the current words and categories around randomly
- Sort: Shuffles the current words and categories, keeping words that start with the same letter close together
- Hint: Highlight 2 pairs of 2 words currently visible on the screen. The user still has to figure out which are the two pairs but it should be fairly easy, there are only 3 combinations.
- Give up: Show the solution after a confirmation dialogue.
- Search: Search for a specific word
