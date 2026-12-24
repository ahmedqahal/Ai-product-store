/**
 * Sizes we serve our own photos in. Shared by the store (srcset) and the
 * /media route, which refuses any other width so nobody can fill the disk.
 */
export const IMAGE_WIDTHS = [160, 480, 750, 1080, 1600] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

const OURS = /^\/media\/[a-z0-9]{16}\.(jpg|png|webp)$/;

export const parseWidth = (raw: string | null): ImageWidth | null => IMAGE_WIDTHS.find((w) => String(w) === raw) ?? null;

/** src and srcset for one of our photos. A photo on another host is used as it is. */
export function photoProps(url: string, sizes: string): { src: string; srcSet?: string; sizes?: string } {
  if (!OURS.test(url)) return { src: url };
  return { src: `${url}?w=1080`, srcSet: IMAGE_WIDTHS.map((w) => `${url}?w=${w} ${w}w`).join(", "), sizes };
}

/**
 * The store's main photo: full width on a phone, half of a 72rem page on a
 * computer. Phones are told 3/4 of the real width on purpose: on a 2.6x or 3x
 * screen that still gives about 2 pixels per point, for half the download.
 */
export const HERO_SIZES = "(min-width: 48rem) 34rem, calc((100vw - 2rem) * 0.75)";
export const THUMB_SIZES = "4rem";
export const COMPARE_SIZES = "(min-width: 38rem) 36rem, calc(100vw - 2rem)";
