// Rebuild ../site as a fresh copy of web/dist plus ../data (run after `vite build`).
import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(web, 'dist');
const data = resolve(web, '../data');
const site = resolve(web, '../site');

if (!existsSync(resolve(dist, 'index.html'))) throw new Error('web/dist is missing: run `npm run build` first');
if (!existsSync(data)) throw new Error('../data is missing');

rmSync(site, { recursive: true, force: true });
cpSync(dist, site, { recursive: true });
cpSync(data, resolve(site, 'data'), { recursive: true });
console.log(`site: ${site}  (dist + data)`);
