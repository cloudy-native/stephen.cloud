// Draws "Type this in your agent": what to say from morning to evening, at the
// top of docs/guide.md and on the home page. The prompts are ones the skills in
// skills/ answer to. Run `bun scripts/day.ts` after a change here. A test fails
// when a picture in docs/images is older.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** The day, in order: when, and what to type. */
const DAY = [
  { when: "first thing", say: "run standup" },
  { when: "then", say: "plan my day" },
  { when: "at a break", say: "clear my queue" },
  { when: "before you stop", say: "wrap up" },
];
/** Less often, so drawn small: the day comes first. */
const LATER = [
  { name: "Week", say: "weekly review", colour: "#3b5bdb" },
  { name: "Milestone", say: "are we on track?", colour: "#2b8a3e" },
];
const INK = "#1b1d21", BLUE = "#3b5bdb", SKY = "#dfe5fb", GREY = "#8a93a3", MUTED = "#5e6673";

const text = (x: number, y: number, words: string, size: number, fill = INK, weight = 400, anchor = "middle") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${anchor}">${words}</text>`;
const circle = (x: number, y: number, r: number, fill: string, stroke = "none", width = 0) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const wide = (say: string, size: number) => Math.round((say.length + 2) * size * 0.545 + size * 1.5);

/** A speech bubble centred on x, y, with its tail pointing at tx, ty. */
function bubble(x: number, y: number, say: string, [tx, ty]: [number, number], size: number, quiet = false): string {
  const [fill, stroke, ink] = quiet ? ["#fff", GREY, INK] : [BLUE, "#fff", "#fff"];
  const w = wide(say, size), h = Math.round(size * 2.2);
  let tail: string;
  if (Math.abs(tx - x) < w / 2) {
    const from = Math.round(Math.max(x - w / 2 + 20, Math.min(x + w / 2 - 20, x + (tx - x) * 0.45)));
    const edge = y + Math.sign(ty - y) * (h / 2 - 2);
    tail = `M${from - 8} ${edge}L${tx} ${ty}L${from + 8} ${edge}z`;
  } else {
    const edge = x + Math.sign(tx - x) * (w / 2 - 2);
    tail = `M${edge} ${y - 7}L${tx} ${ty}L${edge} ${y + 7}z`;
  }
  // The tail again without its outline, so no line crosses where it meets the bubble.
  return `<path d="${tail}" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>`
    + `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${Math.round(size * 0.75)}" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`
    + `<path d="${tail}" fill="${fill}"/>${text(x, y + Math.round(size * 0.35), `“${say}”`, size, ink, 600)}`;
}

function desktop(): string[] {
  const [cx, ground, a, b] = [380, 318, 300, 150];
  /** Where each stands on the arc in degrees, then its bubble and its time. */
  const at = [[163, 102, 218, 150, 292], [124, 212, 126, 238, 226], [56, 548, 126, 522, 226], [17, 664, 218, 602, 292]];
  const arc = `M${cx - a} ${ground}A${a} ${b} 0 0 1 ${cx + a} ${ground}`;
  return [
    text(cx, 50, "Type this in your agent", 34, INK, 800),
    `<path d="${arc}z" fill="${SKY}"/><path d="${arc}" fill="none" stroke="${BLUE}" stroke-width="6"/>`,
    `<path d="M${cx - 104} ${ground}A104 104 0 0 1 ${cx + 104} ${ground}z" fill="${BLUE}"/>`,
    text(cx, ground - 28, "Day", 50, "#fff", 800),
    `<path d="M24 ${ground}H736" stroke="${INK}" stroke-width="2"/>`,
    ...DAY.map(({ when, say }, i) => {
      const [turn, x, y, tx, ty] = at[i];
      const px = Math.round(cx + a * Math.cos((turn * Math.PI) / 180)), py = Math.round(ground - b * Math.sin((turn * Math.PI) / 180));
      return circle(px, py, 9, "#fff", BLUE, 4) + bubble(x, y, say, [px, py - 14], 19) + text(tx, ty, when, 13);
    }),
    ...LATER.map(({ name, say, colour }, i) => {
      const x = [76, 440][i];
      return circle(x, 378, 40, "#fff", colour, 3) + text(x, 383, name, 14, colour, 700) + bubble(x + 62 + wide(say, 16) / 2, 378, say, [x + 46, 378], 16, true);
    }),
  ];
}

function phone(): string[] {
  return [
    text(180, 44, "Type this in", 30, INK, 800) + text(180, 80, "your agent", 30, INK, 800),
    `<path d="M62 160V414" stroke="${BLUE}" stroke-width="5"/>`,
    circle(62, 150, 46, BLUE) + text(62, 161, "Day", 30, "#fff", 800),
    ...DAY.map(({ when, say }, i) => {
      const y = 150 + i * 88;
      return (i ? circle(62, y, 9, "#fff", BLUE, 4) : "") + bubble(130 + wide(say, 17) / 2, y, say, [i ? 78 : 113, y], 17) + text(130, y + 37, when, 13, MUTED, 400, "start");
    }),
    ...LATER.map(({ name, say, colour }, i) => {
      const x = [92, 268][i];
      return circle(x, 512, 40, "#fff", colour, 3) + text(x, 517, name, 14, colour, 700) + bubble(x, 586, say, [x, 558], 14, true);
    }),
  ];
}

function draw(width: number, height: number, parts: string[]): string {
  const label = `Type this in your agent. Day: ${DAY.map((d) => `${d.when}, “${d.say}”`).join("; ")}. ${LATER.map((l) => `${l.name}: “${l.say}”`).join(". ")}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">
  <rect width="${width}" height="${height}" fill="#fff"/>
  ${parts.join("\n  ")}
</svg>
`;
}

export const file = (name: string) => join(import.meta.dir, "../../docs/images", `${name}.svg`);
export const pictures = (): [name: string, svg: string][] => [["day", draw(760, 436, desktop())], ["day-phone", draw(360, 628, phone())]];

if (import.meta.main) for (const [name, svg] of pictures()) writeFileSync(file(name), svg);
