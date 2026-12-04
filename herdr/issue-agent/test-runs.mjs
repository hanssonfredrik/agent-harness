// Prints the newest test logs in issue-agent/runs as JSON: name, last write and first write, in ms.
// Usage: node test-runs.mjs [count]. The Tests tab calls it because herdr's fs/promises has no stat.
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'runs');
const count = Number(process.argv[2]) || 8;
let names = [];
try {
  names = readdirSync(dir).filter((f) => f.endsWith('.log'));
} catch {}
const runs = [];
for (const name of names) {
  try {
    const st = statSync(join(dir, name));
    runs.push({ name, mtime: st.mtimeMs, started: st.birthtimeMs || st.ctimeMs || st.mtimeMs });
  } catch {}
}
runs.sort((a, b) => b.mtime - a.mtime);
process.stdout.write(JSON.stringify(runs.slice(0, count)));
