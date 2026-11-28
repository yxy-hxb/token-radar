// Token Radar entry point (Node 22, standard library only, no network).
//
// Reads the snapshot (--input <file|dir>, default /input/snapshot.json), builds the
// ranked board with lib/model.ts, then writes into the output dir:
//   board.json   the ranked board (rows with rank, implied_value_usd, farm_steps)
//   data.js      the same board in the compact form the dashboard renders
//   dashboard/   a copy of this repo's static dashboard
//   screenshots/ a copy of this repo's three dashboard screenshots
//   dossier.json written last, with buildDossier from vendor/makefun-board.ts
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
// The program is deterministic: two runs on the same snapshot write identical bytes.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const DOSSIER_GATE_MAX_BYTES = 1_572_864;
const SHOT_MAX_BYTES = 524_288;
const SHOT_MAX_LONG = 1440;
const SHOT_MIN_SHORT = 800;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board refused: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied.sort();
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length !== 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in exactly 3 (board, detail, filtered)\n`);
  process.exit(1);
}

function pictureSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (at: number): number => (b[at]! << 8) | b[at + 1]!;
  const u32 = (at: number): number => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 24 && png.every((v, i) => b[i] === v)) return { width: u32(16), height: u32(20) };
  if (b.length < 3 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let at = 2;
  while (at + 9 <= b.length && b[at] === 0xff) {
    const m = b[at + 1]!;
    if (m === 0xff) at += 1;
    else if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) at += 2;
    else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16(at + 7), height: u16(at + 5) };
    else if (m === 0xd9 || m === 0xda) return null;
    else at += 2 + u16(at + 2);
  }
  return null;
}

for (const name of shots) {
  const bytes = readFileSync(join(out, 'screenshots', name));
  if (bytes.length > SHOT_MAX_BYTES) {
    process.stderr.write(`token radar: screenshots/${name} is ${bytes.length} bytes (max ${SHOT_MAX_BYTES})\n`);
    process.exit(1);
  }
  const size = pictureSize(bytes);
  if (size === null || Math.max(size.width, size.height) > SHOT_MAX_LONG || Math.min(size.width, size.height) < SHOT_MIN_SHORT) {
    process.stderr.write(`token radar: screenshots/${name} has bad pixel size ${size ? `${size.width}x${size.height}` : 'unknown'}\n`);
    process.exit(1);
  }
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: 4, max_bytes: SHOT_MAX_BYTES },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }));
} catch (err) {
  process.stderr.write(`token radar: dossier refused: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
const dossierBytes = statSync(join(out, 'dossier.json')).size;
if (dossierBytes > DOSSIER_GATE_MAX_BYTES) {
  process.stderr.write(`token radar: dossier.json is ${dossierBytes} bytes (max ${DOSSIER_GATE_MAX_BYTES})\n`);
  process.exit(1);
}

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ${board.length} rows (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
  `token radar: wrote board.json, data.js, dashboard/, screenshots/ (${shots.length}) and dossier.json (${dossierBytes} bytes) to ${out}\n`,
);
