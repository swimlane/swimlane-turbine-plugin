# Card geometry

This file is the one place the annotation size numbers live. Other files in this skill link here
instead of repeating them.

## The numbers

| Setting | Value |
|---|---|
| Default width (when `width` is omitted) | 350 px |
| Width clamp | 200 to 500 px |
| Height clamp | 60 to 300 px |
| Chrome reserve (keep free inside the declared height) | 30 px |
| Declared height | content height + 30, rounded up |
| Maximum content height | 300 − 30 = 270 px |

A card is never larger than 500 x 300. The API stores far longer `content` without complaint, but
anything past the clamp is clipped or scrolls, so write several short cards instead of one essay.

## Why the declared height is an outer box

The card keeps part of its declared height for its own chrome (border, padding, the bottom strip),
about 25 px in practice. A card declared exactly as tall as its content clips the bottom of it, and
nothing reports the crop. Reserving 30 px covers the chrome with a little margin; over-reserving
costs a few pixels of empty card, under-reserving hides content.

Width has no matching reserve: content as wide as the declared width fits.

## Content taller than 270 px

No legal card can hold it, so shrink the content, not the card:

- Split the text across two cards with distinct offsets.
- Collapse the long part into `<details>` (see [authoring-patterns.md](authoring-patterns.md)).
- Scale a fixed-size image down so its height is at most 270 px (width scales by `270 / height`).

## Checking a card fits

A byte-exact read-back proves the stored HTML is right, not that it is visible. Check geometry
separately:

- For every card whose content has a known height (an image, a fixed-height block), assert
  `height − 30 >= content height` on the stored annotation.
- For text cards, open the canvas and confirm the last line is visible.
