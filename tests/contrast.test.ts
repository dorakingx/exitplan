import { describe, expect, it } from "vitest";
// WCAG 2.2 contrast for the colour pairs used for text (values from src/ui/styles.css).
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const L = (h: string) => { const [r, g, b] = hex(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const pairs: [string, string, string][] = [
  ["ink on surface", "#14202b", "#ffffff"], ["ink-2 on surface", "#44525f", "#ffffff"], ["ink-2 on bg", "#44525f", "#f5f7fa"],
  ["ink-2 on thead", "#44525f", "#eef2f6"], ["head-ink on head", "#eef3f8", "#10273a"], ["accent on white", "#0b6e8a", "#ffffff"],
  ["white on accent", "#ffffff", "#0b6e8a"], ["ok on ok-bg", "#0d6b43", "#e7f5ee"], ["bad on bad-bg", "#a3221b", "#fcebea"],
  ["warn on warn-bg", "#7a4a00", "#fff4dc"], ["syn on syn-bg", "#5b3b8c", "#f1ecfa"], ["badge", "#1b1300", "#f2a900"],
  ["ok on white", "#0d6b43", "#ffffff"], ["bad on white", "#a3221b", "#ffffff"], ["link on head", "#9fd4ea", "#10273a"],
];
describe("contrast ≥ 4.5:1 for body text", () => {
  for (const [n, a, b] of pairs) it(n, () => expect(ratio(a, b)).toBeGreaterThanOrEqual(4.5));
});
