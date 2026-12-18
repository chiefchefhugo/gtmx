import localFont from "next/font/local";

/**
 * Fonts (quality stream). The Latin subsets of Inter and Inter Tight are served through next/font:
 * preloaded in <head> and paired with a metric-matched Arial fallback, so the swap from fallback
 * to webfont no longer shifts layout (CLS on phone Today 0.037 -> 0). font-display: swap.
 * Latin Extended (e.g. Polish, Croatian names) still comes from the @fontsource faces next in the
 * stack, downloaded only when such a character appears (unicode-range).
 */
export const inter = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter-latin",
  adjustFontFallback: "Arial",
});

export const interTight = localFont({
  src: "../../node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter-tight-latin",
  adjustFontFallback: "Arial",
});
