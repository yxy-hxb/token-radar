// Self-check for a Token Radar output directory against the gate's contract.
// Usage: node verify.mjs <outputDir> <snapshot.json>
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [out, snapPath] = process.argv.slice(2);
const snap = JSON.parse(readFileSync(snapPath, 'utf8'));
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
const rows = Array.isArray(board) ? board : board.rows;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

ok(Array.isArray(rows), 'rows is not an array');
ok(rows.length >= 100 && rows.length <= 4000, `row count ${rows.length} outside 100..4000`);
const known = new Set(snap.protocols.map((p) => p.slug));
const slugs = new Set();
for (const r of rows) {
  ok(known.has(r.slug), `invented slug ${r.slug}`);
  ok(!slugs.has(r.slug), `duplicate slug ${r.slug}`);
  slugs.add(r.slug);
  ok(typeof r.name === 'string' && r.name.length > 0, `${r.slug} empty name`);
  ok(Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14, `${r.slug} implied out of range`);
  ok(Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 && r.farm_steps.length <= 12, `${r.slug} farm_steps count`);
  for (const s of r.farm_steps ?? []) {
    const t = String(s).trim();
    ok(t.length >= 20 && t.length <= 600, `${r.slug} farm step ${t.length} chars`);
  }
}
const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
ok(ranks.every((v, i) => v === i + 1), 'ranks are not exactly 1..N');
const byRank = [...rows].sort((a, b) => a.rank - b.rank);
for (let i = 1; i < byRank.length; i++) ok(byRank[i].implied_value_usd <= byRank[i - 1].implied_value_usd, `implied rises at rank ${i + 1}`);
ok(byRank[0].implied_value_usd !== byRank[byRank.length - 1].implied_value_usd, 'all implied values identical');
const missing = snap.watchlist.filter((s) => !slugs.has(s));
ok(missing.length === 0, `watchlist missing: ${missing.join(',')}`);

// dashboard: files, no network strings in forbidden places (check whole files, stricter than gate)
const dashDir = join(out, 'dashboard');
const dashFiles = readdirSync(dashDir);
ok(dashFiles.includes('index.html'), 'dashboard missing index.html');
ok(dashFiles.some((f) => f.endsWith('.css')), 'dashboard missing css');
ok(dashFiles.some((f) => f.endsWith('.js')), 'dashboard missing js');
let dashBytes = 0;
for (const f of dashFiles) {
  dashBytes += statSync(join(dashDir, f)).size;
  const txt = readFileSync(join(dashDir, f), 'utf8');
  ok(!txt.includes('http://') && !txt.includes('https://'), `dashboard/${f} contains a network URL string`);
}
ok(dashBytes <= 4 * 1024 * 1024, 'dashboard over 4 MiB');

const shots = readdirSync(join(out, 'screenshots')).filter((f) => !f.startsWith('.'));
ok(shots.length === 3, `screenshots count ${shots.length} != 3`);
for (const f of shots) {
  const b = readFileSync(join(out, 'screenshots', f));
  ok(b.length <= 524288, `${f} over 512 KiB (${b.length})`);
  const isPng = b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  ok(isPng || isJpg, `${f} not PNG/JPEG`);
  if (isPng) {
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    ok(Math.max(w, h) <= 1440 && Math.min(w, h) >= 800, `${f} is ${w}x${h}`);
    console.log(`shot ${f}: ${b.length} bytes, ${w}x${h}`);
  }
}
const dossierBytes = statSync(join(out, 'dossier.json')).size;
ok(dossierBytes <= 1572864, `dossier ${dossierBytes} over gate max`);
console.log(`rows=${rows.length} watchlist=${snap.watchlist.length} covered=${snap.watchlist.length - missing.length} dashboardBytes=${dashBytes} dossierBytes=${dossierBytes}`);
console.log(`top5: ${byRank.slice(0, 5).map((r) => `#${r.rank} ${r.slug} $${r.implied_value_usd.toLocaleString('en-US')}`).join(' | ')}`);
if (fails.length) { console.error('FAIL:\n' + [...new Set(fails)].slice(0, 20).join('\n')); process.exit(1); }
console.log('VERIFY OK');
