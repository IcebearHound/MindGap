import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tool = join(root, 'tests', 'classroom', 'placement.mjs');
for (const name of ['blind-switch', 'blind-tempo']) {
  test(name + '：只给出课件和原字幕，记录预测后再复核每一条偏差', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-lesson-'));
    t.after(() => rmSync(dir, { force: true, recursive: true }));
    const files = join(root, 'tests', 'classroom', name);
    const supply = (name: string) => copyFileSync(join(files, name), join(dir, name));
    const output = join(dir, 'actual');
    const run = (action: string) =>
      execFileSync(process.execPath, [tool, action, dir, output, root], {
        cwd: dir,
        encoding: 'utf8',
        windowsHide: true,
      });
    for (const name of ['A.md', 'A.srt', 'B.md', 'B.srt']) supply(name);
    run('predict');
    supply('truth.json');
    const report = run('score');
    if (process.env.ALIGNMENT_REPORT === '1') console.log(name, report);
    const recorded = JSON.parse(readFileSync(join(files, 'measurements.json'), 'utf8'))['0.9.8'];
    assert.deepEqual(JSON.parse(readFileSync(output + '.scores.json', 'utf8')), recorded);
  });
}
