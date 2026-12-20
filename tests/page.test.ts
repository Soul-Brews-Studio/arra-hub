// The Studio Hub page as a prebuilt bundle: what plugin.json declares, and that the committed files are what page/ builds to.
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARRA_DIR, buildCss, buildJs, EXTERNAL, PREFIX } from '../scripts/build-page.ts';
import { CORE, manifest, root } from './helpers.ts';

/** Core's HUB_TABS (src/catalog/builtin.ts at a3dcb19a): label and `?tab=` value; Status is plain /hub. */
const HUB_TABS: Array<[string, string]> = [['Status', ''], ['Topology', 'topology'], ['Nodes', 'nodes'], ['History', 'history'],
  ['Search', 'search'], ['Graph', 'graph'], ['Ontology', 'ontology'], ['Invite', 'invite']];
const expectedMenu = HUB_TABS.map(([label, tab], i) => ({ section: 'hub', label, path: tab ? `/hub?tab=${tab}` : '/hub', order: 10 * (i + 1) }));
const buildable = existsSync(join(ARRA_DIR, 'node_modules', '@tailwindcss'));
const mjs = readFileSync(join(root, 'hub.page.mjs'), 'utf8');
const css = readFileSync(join(root, 'hub.page.css'), 'utf8');

describe('plugin.json declares the page', () => {
  test('one React page at /hub, a bundle with its sheet', () => {
    expect(manifest.pages).toEqual([{ path: '/hub', bundle: 'hub.page.mjs', css: 'hub.page.css' }]);
    expect(existsSync(join(root, 'hub.page.mjs')) && existsSync(join(root, 'hub.page.css'))).toBe(true);
  });
  test('the menu is core\'s, entry for entry: section hub, labels, /hub?tab=<x> paths, order 10 * (i + 1)', () => {
    expect(manifest.menu).toEqual(expectedMenu);
  });
  test.skipIf(!existsSync(join(CORE, 'src/catalog/builtin.ts')))('and it is the menu core still builds from its own HUB_TABS, when that core is checked out', () => {
    const src = readFileSync(join(CORE, 'src/catalog/builtin.ts'), 'utf8');
    const tabs = [...(src.match(/const HUB_TABS[^=]*=\s*(\[[\s\S]*?\]\]);/)?.[1] ?? '').matchAll(/\['([^']+)',\s*'([^']*)'\]/g)].map((m) => [m[1], m[2]]);
    expect(tabs).toEqual(HUB_TABS);
  });
});

describe('hub.page.mjs', () => {
  test('imports react, the router and the shared UI from the Studio and bundles none of them', () => {
    const imported = [...mjs.matchAll(/from"([^"]+)"/g)].map((m) => m[1]!).filter((name) => EXTERNAL.includes(name) || /^[@a-z]/.test(name) && !name.includes('"'));
    expect([...new Set(imported)].filter((n) => EXTERNAL.includes(n)).sort()).toEqual(['@arra/ui', 'react', 'react-router-dom', 'react/jsx-runtime']);
    for (const marker of ['react.production', '__SECRET_INTERNALS', 'react-dom.production', 'react-router/dist']) expect(mjs).not.toContain(marker);
  });
  test('default export is { name: "hub", Page }, the shape the Studio mounts', () => {
    expect(mjs).toMatch(/name:"hub",Page:/);
  });
  test('talks to the backend through host.api, not through core\'s shared-ui apiUrl', () => {
    expect(mjs).not.toContain('@ui-oracle');
    for (const f of readdirSync(join(root, 'page'))) expect([f, /@ui-oracle|\.\.\/(api|pages)\//.test(readFileSync(join(root, 'page', f), 'utf8'))]).toEqual([f, false]);
  });
  test.skipIf(!buildable)('is what `bun scripts/build-page.ts` builds from page/ (run it after a change to page/)', async () => {
    expect(mjs).toBe(await buildJs());
  });
});

describe('hub.page.css', () => {
  test.skipIf(!buildable)('is what the build makes from page/', async () => {
    expect(css).toBe(await buildCss());
  });
  // An unprefixed `.flex` here, linked after the Studio's own CSS, beats the Studio's `lg:hidden` (arra-ask 2026-12-08).
  test('defines no utility that is not prefixed: only `.hub\\:...` classes and the rules scoped under .hub-module', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const classes = [...rules.matchAll(/\.((?:\\.|[\w-])+)(?=[\s,{:.>+~[)]|$)/gm)].map((m) => m[1]!).filter((name) => /^[a-z]/i.test(name));
    expect(classes.length).toBeGreaterThan(40);
    expect([...new Set(classes.filter((name) => !name.startsWith(`${PREFIX}\\:`) && !CUSTOM.has(name)))]).toEqual([]);
    expect(css).not.toContain('@layer base');
    expect(css).not.toMatch(/^\.(glass|focus-ring|status-ok|status-warn)\b/m);   // the plain classes appear only as `.hub-module .glass`
  });
  test('every utility in page/ carries the prefix (an unprefixed one would be silently unstyled)', () => {
    const bare: string[] = [];
    for (const file of readdirSync(join(root, 'page')).filter((f) => f.endsWith('.tsx'))) {
      const src = readFileSync(join(root, 'page', file), 'utf8');
      for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const text = (m[1] ?? m[2] ?? '').replace(/\$\{[^}]*\}/g, ' ');
        for (const token of text.split(/\s+/).filter(Boolean)) if (!token.startsWith(`${PREFIX}:`) && !CUSTOM.has(token)) bare.push(`${file}: ${token}`);
      }
    }
    expect(bare).toEqual([]);
  });
  test('the hub\'s own colours are defined under .hub-module, so the page needs nothing from core\'s CSS', () => {
    for (const v of ['--color-field', '--color-err-text', '--color-surface', '--color-ok-border']) expect(css).toMatch(new RegExp(`\\.hub-module \\{[^}]*${v}:`));
    expect(css).toContain('.hub-module .glass');
  });
});

/** Plain classes the sheet defines under .hub-module (hub-theme.css), not Tailwind utilities. */
const CUSTOM = new Set(['glass', 'glass-hover', 'focus-ring', 'status-ok', 'status-warn', 'hub-module']);
