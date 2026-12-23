/**
 * Single source of truth for which icon files GUIDON ships, and at what
 * size/treatment. Both tools/make-icons.mjs (which renders them) and
 * tools/build.mjs (which needs their filenames — to link them from the
 * platform <link> tags/manifest.webmanifest AND to precache them in sw.js)
 * import this array instead of each hand-typing its own copy of the file
 * list.
 *
 * That "each hand-typing its own copy" shape is exactly the bug this file
 * exists to close (GUIDON roadmap Tier 2, "single-source the service
 * worker's PRECACHE list"): icon-48.png shipped and was linked from
 * build.mjs's own <link rel="icon" sizes="48x48"> tag, but src/sw.js's
 * separately hand-typed PRECACHE array had never been updated to include
 * it, so it loaded over the network on first boot instead of being
 * available offline immediately. Add or rename an icon here, once, and
 * every consumer (rendering, linking, precaching) picks it up on the next
 * `npm run icons` / `npm run build`.
 *
 * `kind` only matters to make-icons.mjs (selects which of its three SVG
 * treatments to render — see that file's header comment: any/maskable/
 * apple). build.mjs only reads `file`.
 */
export const ICON_TARGETS = [
  { file: "icon-192.png", size: 192, kind: "any" },
  { file: "icon-512.png", size: 512, kind: "any" },
  { file: "icon-maskable-192.png", size: 192, kind: "maskable" },
  { file: "icon-maskable-512.png", size: 512, kind: "maskable" },
  { file: "apple-touch-icon.png", size: 180, kind: "apple" },
  { file: "icon-48.png", size: 48, kind: "any" },
];

/**
 * iPhone launch images: what iOS shows between tapping the Home Screen icon and
 * the app's first paint. Without a match for the exact screen, that gap is a
 * blank screen. iOS wants one PNG per screen size, at full pixel size, chosen by
 * media query; [width, height, pixel ratio] in CSS points, portrait. Rendered by
 * make-icons.mjs, linked by build.mjs. Not precached: iOS fetches and keeps its
 * own copy when the app is added to the Home Screen.
 */
export const LAUNCH_TARGETS = [
  [440, 956, 3], // iPhone 17 Pro Max, 16 Pro Max
  [420, 912, 3], // iPhone Air
  [402, 874, 3], // iPhone 17, 17 Pro, 16 Pro
  [430, 932, 3], // iPhone 16 Plus, 15 Plus, 15 Pro Max, 14 Pro Max
  [393, 852, 3], // iPhone 16, 15, 15 Pro, 14 Pro
  [428, 926, 3], // iPhone 14 Plus, 13 Pro Max, 12 Pro Max
  [390, 844, 3], // iPhone 16e, 14, 13, 12
  [375, 812, 3], // iPhone 13 mini, 12 mini, 11 Pro, XS, X
  [414, 896, 3], // iPhone 11 Pro Max, XS Max
  [414, 896, 2], // iPhone 11, XR
  [375, 667, 2], // iPhone SE (2nd and 3rd generation), 8
].map(([w, h, ratio]) => ({ w, h, ratio, file: `launch-${w * ratio}x${h * ratio}.png` }));
