// Records what arra's core answers (its own door, src/routes/hub) into tests/golden/door.json. Run it ONCE against a core
// checkout that still has the door (the commit before the removal), never against one without it:
//   RECORD_GOLDEN=1 ARRA_CORE=<core checkout> bun test scripts/record-golden.test.ts
// It is a test file only so that bun:test's runner is there; without RECORD_GOLDEN it does nothing.
import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { play } from '../tests/scenario.ts';
import { buildWorld, type World } from '../tests/world.ts';
import { CORE, root } from '../tests/helpers.ts';

const on = process.env.RECORD_GOLDEN === '1';
let w: World | undefined;
afterAll(() => w?.cleanup());

describe.skipIf(!on)('record golden', () => {
  test('core\'s door, the whole story', async () => {
    w = await buildWorld('core');
    expect(await Bun.file(join(CORE, 'src/routes/hub/index.ts')).exists()).toBe(true);   // a core that still has the door
    const rows = await play(w);
    const commit = execFileSync('git', ['-C', CORE, 'rev-parse', 'HEAD']).toString().trim();
    mkdirSync(join(root, 'tests', 'golden'), { recursive: true });
    writeFileSync(join(root, 'tests', 'golden', 'door.json'), JSON.stringify({ recordedFrom: commit, rows }, null, 2) + '\n');
    console.log(`recorded ${rows.length} rows from core ${commit.slice(0, 8)}`);
  }, 60_000);
});
