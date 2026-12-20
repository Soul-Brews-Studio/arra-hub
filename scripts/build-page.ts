// Builds the Hub page into hub.page.mjs and hub.page.css (both committed: an install clones the repo and runs no build).
//   ARRA_DIR=<arra checkout with node_modules> bun scripts/build-page.ts
// React, the router and the shared UI stay the Studio's (its import map lends them, docs/design/plugin-sdk.md), so the page runs on
// the Studio's one React. The CSS is Tailwind's utilities for the classes under page/ only, with no preflight, and every utility
// carries the `hub:` prefix (`hub:flex`, `hub:sm:flex-row`): an unprefixed `.flex` here, linked after the Studio's CSS, would beat
// the Studio's own `lg:hidden` (see arra-ask). The colours are `var(--color-*)` of the Studio, read live, so a theme switch carries over.
// The colours the hub added to the classic Studio (page/hub-theme.css, from core's frontend/src/hub) are defined under `.hub-module`.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export const root = join(import.meta.dir, '..');
export const ARRA_DIR = process.env.ARRA_DIR ?? join(root, '..', 'arra-oracle-v3');
/** The utility prefix: every class this page's CSS defines starts with it. */
export const PREFIX = 'hub';
export const EXTERNAL = ['react', 'react-dom/client', 'react/jsx-runtime', 'react-router-dom', '@arra/ui'];
/** Colours the Studio itself defines (frontend/src/index.css): the utilities read them live. */
const STUDIO = ['bg-primary', 'bg-secondary', 'bg-card', 'border', 'border-subtle', 'border-hover', 'accent', 'accent-hover', 'success', 'warning', 'danger-ink', 'text-primary', 'text-secondary', 'text-muted'];
/** Colours the hub added (hub-theme.css `@theme`): defined under `.hub-module` in the sheet, so the page needs nothing from core's CSS. */
const HUB = ['text', 'bg', 'surface', 'surface-muted', 'field', 'accent2', 'accent-soft', 'accent-border', 'accent-solid', 'on-accent', 'ok-bg', 'ok-text', 'ok-border', 'warn-bg', 'warn-text', 'warn-border', 'err-bg', 'err-text', 'err-border'];

export async function buildJs(): Promise<string> {
  const built = await Bun.build({ entrypoints: [join(root, 'page', 'entry.tsx')], target: 'browser', format: 'esm', external: EXTERNAL, minify: true, jsx: { runtime: 'automatic', development: false } });
  if (!built.success) throw new Error(built.logs.map(String).join('\n'));
  return built.outputs[0].text();
}

/** The `@theme` block of hub-theme.css as `.hub-module { --color-x: ... }`, plus its plain rules (already scoped to .hub-module). */
function hubTheme(): string {
  const css = readFileSync(join(root, 'page', 'hub-theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = css.match(/@theme\s*\{([\s\S]*?)\}/)![1]!.trim().replace(/\n\s*/g, '\n  ');
  return `.hub-module {\n  ${vars}\n}\n${css.replace(/@theme\s*\{[\s\S]*?\}/, '').trim()}\n`;
}

export async function buildCss(): Promise<string> {
  const arraRequire = createRequire(join(ARRA_DIR, 'package.json'));
  const { compile } = arraRequire('@tailwindcss/node');
  const { Scanner } = arraRequire('@tailwindcss/oxide');
  const tokens = [...STUDIO, ...HUB].map((n) => `  --color-${n}: var(--color-${n});`).join('\n');
  const input = `@import "tailwindcss/theme.css" layer(theme) prefix(${PREFIX});\n@theme inline {\n${tokens}\n}\n@import "tailwindcss/utilities.css" layer(utilities) prefix(${PREFIX});\n`;
  const compiler = await compile(input, { base: ARRA_DIR, onDependency: () => {} });
  const candidates = new Scanner({ sources: [{ base: join(root, 'page'), pattern: '**/*.tsx', negated: false }] }).scan();
  return `${compiler.build(candidates)}\n${hubTheme()}`;
}

if (import.meta.main) {
  writeFileSync(join(root, 'hub.page.mjs'), await buildJs());
  writeFileSync(join(root, 'hub.page.css'), await buildCss());
  console.log('built hub.page.mjs and hub.page.css');
}
