/**
 * The skyboxes that ship with the app. One of them turns behind the home page until you have marked
 * skyboxes of your own for it, so a first launch opens onto a world instead of an empty page, and
 * each comes with the prompt that made it as something to try.
 *
 * They also have a page each (Showcase, in the header) where they can be looked around and exported.
 *
 * Images are in public/showcase (4096x2048 WebP, plus a 720x360 .thumb.webp). To change the set,
 * replace the files and this list.
 * The order here is the order they are shown in: the first is what a first launch opens onto.
 */
export interface ShowcaseSky {
  id: string;
  image: string;
  /** a small copy for tiles */
  thumb: string;
  /** the model that painted it */
  model: string;
  prompt: string;
}

export const SHOWCASE: ShowcaseSky[] = [
  {
    "id": "87bb97b2",
    "image": "/showcase/87bb97b2.webp",
    "thumb": "/showcase/87bb97b2.thumb.webp",
    "model": "gpt-image-2.6-sunburst",
    "prompt": "A boundless field of blood-red roses at sunset, rolling in gentle hills to every horizon, standing among the roses on a faint path. Directly ahead, about a mile away, rises the Dark Tower: an immense, impossibly tall tower of soot-black stone, narrow windows spiralling up its flanks, a few glowing faintly, its top lost in the clouds. Massive clouds stream across the sky from behind the viewer toward the tower along a single invisible line, as if drawn to it. Low golden-red sun, long shadows, a feeling of awe and dread. Epic dark fantasy painting, rich detail, no people."
  },
  {
    "id": "63ecbc19",
    "image": "/showcase/63ecbc19.webp",
    "thumb": "/showcase/63ecbc19.thumb.webp",
    "model": "gemini-nano-banana-3",
    "prompt": "floating in deep space, brightly colored galaxies, supernovas, and deep space starlight twinkles all around."
  },
  {
    "id": "e8bb7246",
    "image": "/showcase/e8bb7246.webp",
    "thumb": "/showcase/e8bb7246.thumb.webp",
    "model": "gpt-image-2.5-sunburst",
    "prompt": "Positive Text: a frozen lake ice field under a green aurora and stars, empty ice, no people\n\nNegative Text: lens flare, illustration, low quality, blurry, grainy, high contrast, over saturated, car, truck"
  },
  {
    "id": "a688f451",
    "image": "/showcase/a688f451.webp",
    "thumb": "/showcase/a688f451.thumb.webp",
    "model": "gemini-nano-banana-3",
    "prompt": "layered red-rock canyon cliffs at noon, deep blue sky, empty canyon floor, no people"
  },
  {
    "id": "5b24d4ba",
    "image": "/showcase/5b24d4ba.webp",
    "thumb": "/showcase/5b24d4ba.thumb.webp",
    "model": "gemini-nano-banana-3",
    "prompt": "Deep underwater at the heart of a sunken 1950s Art Deco metropolis, viewpoint suspended in open blue-green water between the buildings. Towering streamlined skyscrapers of riveted brass, steel and glass rise from the sea floor all around, with stepped Art Deco crowns, glowing porthole windows and huge neon signs in cursive and block lettering casting pink, gold and teal light into the water. Glass tube walkways and pipes link the towers; a pod of whales glides past high above, where faint shafts of surface light filter down. Far below, the city's foundations, kelp, barnacle-crusted pipework and a brass bathysphere on its cable. Drifting particles in the water, cinematic, photorealistic, no people."
  },
  {
    "id": "de2f53cd",
    "image": "/showcase/de2f53cd.webp",
    "thumb": "/showcase/de2f53cd.thumb.webp",
    "model": "gemini-nano-banana-3",
    "prompt": "Ant's-eye view of a backyard garden at dawn: the viewer is the size of an ant standing on a smooth pebble among towering blades of grass and clover like a jungle, every blade beaded with huge glistening dewdrops that refract the sunrise, a giant dandelion seed head and a curled fallen leaf nearby, a dew-covered spider web strung between stalks, a ladybug resting on a leaf in the distance, pale morning sky framed by the grass canopy overhead. Macro photography look with deep focus, golden warm light, no people."
  }
];
