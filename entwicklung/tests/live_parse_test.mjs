import fs from 'node:fs';
import {parseLive} from '../../worker/src/live.js';
for (const f of process.argv.slice(2)) {
  const r = parseLive(fs.readFileSync(f, 'utf8'));
  console.log(JSON.stringify(r));
}
