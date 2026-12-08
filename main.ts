// main.ts — entry program for the Sunday Derby make.fun bounty.
// Node 22, erasable TypeScript only (no enums, no parameter properties,
// no other TS-only syntax). Node built-ins plus the kit module only.
//
// Reads the output directory from MAKEFUN_OUTPUT_DIR (default /output),
// refuses to write inside the repository, clears the output directory's
// entries (never the directory itself), copies game/ and screenshots/
// into it, builds the dossier via the kit, and writes dossier.json.

import { mkdir, readdir, rm, cp, writeFile } from 'node:fs/promises';
import { join, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const outRaw = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const outDir = resolve(outRaw);
  if (outDir === repoRoot || outDir.startsWith(repoRoot + sep)) {
    throw new Error(
      'Refusing: output directory ' + outDir +
      ' is inside the repository directory ' + repoRoot,
    );
  }
  await mkdir(outDir, { recursive: true });
  const entries = await readdir(outDir);
  for (const entry of entries) {
    await rm(join(outDir, entry), { recursive: true, force: true });
  }
  await cp(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });
  await cp(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
  const caps = {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
  };
  const bytes = await buildDossier(outDir, caps);
  await writeFile(join(outDir, 'dossier.json'), bytes);
  console.log('Sunday Derby dossier written to ' + join(outDir, 'dossier.json') +
    ' (' + bytes.length + ' bytes)');
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err: unknown) => {
    console.error('ERROR: ' + (err instanceof Error ? err.message : String(err)));
    process.exit(1);
  });
