/**
 * Draws the picture shown when someone shares a link to the site. It writes a page to take a
 * 1200 x 630 screenshot of, with any browser:
 *   npx tsx scripts/buildPreview.ts card.html
 *   msedge --headless --window-size=1200,630 --screenshot=public/preview.png card.html
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Windscreen } from "../src/Windscreen";

const AT = "2026-12-21T02:30:00.000Z";
const font = readFileSync("node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2").toString("base64");
const styles = readFileSync("src/styles.css", "utf8");
const view = (visibilityM: number) =>
  renderToStaticMarkup(createElement(Windscreen, { visibilityM, at: AT, kmLeft: 387, label: "" }), { identifierPrefix: `see${visibilityM}` });

writeFileSync(
  process.argv[2]!,
  `<!doctype html>
<html lang="en-IN">
<meta charset="utf-8">
<style>
@font-face { font-family: "Overpass Variable"; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 100 900; }
${styles}
body { width: 1200px; height: 630px; overflow: hidden; display: grid; grid-template-columns: 500px 1fr; background: var(--tarmac); color: var(--stone); }
.views { position: relative; overflow: hidden; border-left: 12px solid var(--nh); }
.views div, .views svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.views .clear { clip-path: inset(0 0 0 50%); }
.views::after { content: ""; position: absolute; inset: 0 auto 0 calc(50% - 4px); width: 8px; background: var(--tarmac); }
.words { display: grid; align-content: center; gap: 22px; padding: 0 36px 0 52px; }
.words b { color: var(--nh); font-size: 46px; font-weight: 800; line-height: 1; }
.words h1 { max-width: none; font-size: 78px; letter-spacing: -0.02em; line-height: 1.04; }
.words p { max-width: none; font-size: 33px; color: #d3dbdf; line-height: 1.35; }
</style>
<div class="words">
<b>Kohra</b>
<h1>Will you drive into fog?</h1>
<p>Check your road and leaving time in north India.</p>
<p lang="hi">निकलने से पहले कोहरा जाँचें।</p>
</div>
<div class="views"><div>${view(45)}</div><div class="clear">${view(4000)}</div></div>
</html>`,
);
