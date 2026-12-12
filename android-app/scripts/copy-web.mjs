// Copies the Forge web app (repo root) into the Capacitor webDir (android-app/www).
// Same file set as the Pages site: everything at the repo root except dev/, android-app/,
// .github/, dotfiles, node_modules, *.md and the published forge.apk. If FORGE_BUILD is set
// (CI), window.FORGE_BUILD is injected into the copied index.html.
import { cpSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { injectBuild } from './inject-build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(here, '..', 'www');
const skipTop = new Set(['.git', '.github', 'dev', 'android-app', '_site', 'node_modules', 'forge.apk']);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of readdirSync(root)) {
  if (skipTop.has(name) || name.startsWith('.') || name.endsWith('.md')) continue;
  cpSync(join(root, name), join(out, name), {
    recursive: true,
    filter: (src) => basename(src) !== 'node_modules' && !src.endsWith('.md'),
  });
}
if (!existsSync(join(out, 'index.html'))) throw new Error('index.html missing from web copy');
injectBuild(join(out, 'index.html'));
console.log('Web app copied to', out, '->', readdirSync(out).join(' '));
