// Usage: FORGE_BUILD='<run> · <sha>' node inject-build.mjs <copied index.html>
// Inserts <script>window.FORGE_BUILD='...';</script> before the first <script> tag of a COPIED
// index.html (never run it on the repo file). No-op when FORGE_BUILD is unset.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function injectBuild(file, build = process.env.FORGE_BUILD) {
  if (!build) return false;
  const safe = String(build).replace(/[^0-9A-Za-z ·._-]/g, '');
  const html = readFileSync(file, 'utf8');
  const i = html.indexOf('<script');
  if (i < 0) throw new Error(`no <script> tag in ${file}`);
  const tag = `<script>window.FORGE_BUILD='${safe}';</script>`;
  writeFileSync(file, html.slice(0, i) + tag + html.slice(i));
  console.log(`Injected FORGE_BUILD='${safe}' into ${file}`);
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) throw new Error('usage: node inject-build.mjs <index.html>');
  injectBuild(file);
}
