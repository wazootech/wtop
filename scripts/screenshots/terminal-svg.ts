// Draws lines of the live view as an SVG terminal window, for the README. It follows the tones in src/tui/draw.ts,
// with the terminal's gray and red shown as the Wazoo dark theme's muted and error colors.
import { width } from "@/output/width.ts";
import type { Line, Tone } from "@/tui/lines.ts";

const CELL = { width: 8.4, height: 18 };
const PAD = 16;
const BAR = 28;
const COLORS = { bg: "#040404", bar: "#0f0f0f", line: "#262626", text: "#b0b0b1" };

interface Style {
  fill: string;
  bold?: boolean;
  underline?: boolean;
}

const TONES: Record<Tone, Style> = {
  plain: { fill: COLORS.text },
  muted: { fill: "#7c7c7c" },
  strong: { fill: "#ffffff", bold: true },
  heading: { fill: "#ffffff", bold: true },
  needs: { fill: "#ff8c00", bold: true },
  working: { fill: "#ffffff", bold: true },
  error: { fill: "#ff8a80", bold: true },
  link: { fill: "#ff8c00", underline: true },
};

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function row(line: Line, y: number): string {
  let column = 0;
  const parts: string[] = [];
  for (const span of line) {
    const cells = width(span.text);
    if (span.text.trim()) {
      const style = TONES[span.tone ?? "plain"];
      const attrs = [
        `x="${(PAD + column * CELL.width).toFixed(1)}"`,
        `textLength="${(cells * CELL.width).toFixed(1)}"`,
        `fill="${style.fill}"`,
        style.bold ? `font-weight="700"` : "",
        style.underline ? `text-decoration="underline"` : "",
      ];
      parts.push(`<tspan ${attrs.filter(Boolean).join(" ")}>${escape(span.text)}</tspan>`);
    }
    column += cells;
  }
  return `<text y="${y}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${parts.join("")}</text>`;
}

/** terminalSvg draws `lines` in a window `columns` cells wide, titled `title`. */
export function terminalSvg(lines: Line[], columns: number, title: string): string {
  const w = Math.ceil(PAD * 2 + columns * CELL.width);
  const h = Math.ceil(BAR + PAD * 2 + lines.length * CELL.height);
  const rows = lines.map((line, i) => row(line, BAR + PAD + (i + 0.75) * CELL.height));
  const dots = ["#ff5f57", "#febc2e", "#28c840"].map(
    (fill, i) => `<circle cx="${18 + i * 18}" cy="14" r="5" fill="${fill}"/>`,
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="${w}" height="${h}" rx="8" fill="${COLORS.bg}" stroke="${COLORS.line}"/>`,
    `<path d="M8 0.5h${w - 16}a7.5 7.5 0 0 1 7.5 7.5v${BAR - 8}h-${w - 1}v-${BAR - 8}a7.5 7.5 0 0 1 7.5-7.5z" fill="${COLORS.bar}"/>`,
    ...dots,
    `<text x="${w / 2}" y="18" text-anchor="middle" fill="#7c7c7c" font-family="Inter, system-ui, sans-serif" font-size="12">${escape(title)}</text>`,
    `<g font-family="'IBM Plex Mono', 'Cascadia Mono', Consolas, Menlo, monospace" font-size="14">`,
    ...rows,
    "</g>",
    "</svg>",
    "",
  ].join("\n");
}
