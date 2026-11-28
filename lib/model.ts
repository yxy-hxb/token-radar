// Token Radar model — peer-anchored implied value for pre-token protocols.
//
// Idea: we never invent a multiple. For every category we look at the protocols
// in the SAME snapshot whose token already trades, take the median of their
// market-cap / TVL ratios, and use that as the category's value multiple.
// Categories with few or no live peers are shrunk toward the snapshot-wide
// median multiple, so a thin category cannot produce a wild number.
//
//   peerMult(category) = clamp(shrunk median mcap/TVL of live peers, 0.08, 1.50)
//   growthMult         = 1 + clamp(change_7d, -50, +100) / 100 * 0.60
//   maturityMult       = 0.70 + 0.45 * min(age_days, 1825) / 1825   (unknown age: 365d)
//   breadthMult        = 1 + 0.04 * min(chains - 1, 8)
//   implied_value_usd  = round(tvl_usd * peerMult * growthMult * maturityMult * breadthMult)
//
// The board ranks every watchlist protocol plus every other rankable pre-token
// protocol in the snapshot (the early radar). Live-token protocols are kept in
// a separate list with the market's own values and are never ranked here.
// No protocol name is ever special-cased; one function scores every row.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelInfo {
  version: string;
  formula: string;
  global_peer_multiple: number;
  live_peer_count: number;
  category_multiples: { category: string; multiple: number; peers: number }[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  peer_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_tvl_usd: number;
  total_implied_usd: number;
  model_info: ModelInfo;
  categories: string[];
  chains: string[];
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export const MODEL_VERSION = 'peer-radar-2';
const DAY_MS = 86_400_000;
const MULT_MIN = 0.08;
const MULT_MAX = 1.5;
const LIVE_ROWS = 36;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A launch candidate: records no token and is not a wrapped/staked/bridged product of one that trades. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.some((x) => p.name === x || p.name.startsWith(`${x} `))) return false;
  return true;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Peer multiples derived from the snapshot itself: median live mcap/TVL per category, shrunk to the global median. */
export function peerMultiples(snapshot: Snapshot): { global: number; liveCount: number; byCategory: Map<string, { multiple: number; peers: number }> } {
  const ratios: number[] = [];
  const perCat = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(r) || r <= 0) continue;
    ratios.push(r);
    const key = p.category ?? 'Uncategorised';
    const arr = perCat.get(key) ?? [];
    arr.push(r);
    perCat.set(key, arr);
  }
  const global = ratios.length > 0 ? clamp(median(ratios), MULT_MIN, MULT_MAX) : 0.25;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [cat, arr] of perCat) {
    // Shrinkage: weight = n / (n + 3). A category with 1 peer leans 75% on the global median.
    const w = arr.length / (arr.length + 3);
    const shrunk = w * median(arr) + (1 - w) * global;
    byCategory.set(cat, { multiple: clamp(shrunk, MULT_MIN, MULT_MAX), peers: arr.length });
  }
  return { global, liveCount: ratios.length, byCategory };
}

export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  peers: ReturnType<typeof peerMultiples>,
): { implied: number; age: number | null; peerMult: number; growthMult: number; maturityMult: number; breadthMult: number } {
  const age = ageDays(asOf, p.listed_at);
  const peer = peers.byCategory.get(p.category ?? 'Uncategorised');
  const peerMult = peer ? peer.multiple : peers.global;
  const growthPct = clamp(typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0, -50, 100);
  const growthMult = 1 + (growthPct / 100) * 0.6;
  const ageForModel = age ?? 365;
  const maturityMult = 0.7 + 0.45 * (clamp(ageForModel, 0, 1825) / 1825);
  const breadthMult = 1 + 0.04 * Math.min(Math.max(p.chains.length - 1, 0), 8);
  const implied = Math.max(1, Math.min(100_000_000_000_000, Math.round(p.tvl_usd * peerMult * growthMult * maturityMult * breadthMult)));
  return { implied, age, peerMult, growthMult, maturityMult, breadthMult };
}

// ---------------------------------------------------------------- farm plans

function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 500;
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 540) return 45;
  return 30;
}

function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${n} on ${chain}, then borrow $${Math.round(capital / 2)} against it and re-supply the borrow once to register both sides of the market`;
  if (c.includes('dex') || c.includes('swap')) return `Swap $${Math.round(capital / 2)} of USDC for the pool's paired asset on ${n} (${chain}), then add $${capital} of two-sided liquidity to its main pool`;
  if (c.includes('basis') || c.includes('perp') || c.includes('derivat')) return `Deposit $${capital} of USDC margin on ${n} (${chain}) and open one small hedged position, half long and half short, so the account shows real trading volume`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('capital')) return `Deposit $${capital} of USDC into a ${n} vault on ${chain}, keep the vault shares in the same wallet, and do not route them through a second aggregator`;
  if (c.includes('rwa')) return `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} with USDC and hold the minted asset in the farming wallet for the full holding window`;
  if (c.includes('restak') || c.includes('staking') || c.includes('pool')) return `Stake $${capital} worth of the native staking asset through ${n} on ${chain} and keep the staking receipt token unspent in the wallet`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} for a position you actually hold elsewhere, and keep the policy active past its first renewal date`;
  if (c.includes('payment') || c.includes('chain')) return `Route one real payment of about $${Math.min(capital, 100)} through ${n} on ${chain}, then keep a $${capital} balance on the network for the holding window`;
  if (c.includes('yield') || c.includes('farm') || c.includes('leverag')) return `Deposit $${capital} of USDC into ${n}'s main vault on ${chain} at a conservative leverage setting and keep the position shares in the wallet`;
  if (c.includes('stable') || c.includes('wrapper')) return `Mint $${capital} of the stable asset through ${n} on ${chain} and hold it, or supply it to the protocol's own stability pool, for the holding window`;
  if (c.includes('governance') || c.includes('incentive')) return `Deposit $${capital} of USDC into ${n} on ${chain}, then take part in one governance or incentive action the app offers during the first week`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} through its main app flow and keep the resulting position open in the same wallet`;
}

/** Six concrete steps per protocol, derived from its category, chains, TVL and age — never a name list. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const gas = chain === 'Ethereum' ? 12 : chain === 'Bitcoin' ? 6 : 3;
  const steps: string[] = [
    `Set up one fresh wallet for ${p.name} only, fund it with $${capital + 25} of USDC plus about $${gas} of ${chain} gas, and store the seed phrase offline. Cost: about $${gas} in gas. Time: 10 minutes.`,
    `${coreAction(p, capital, chain)}. Cost: $${capital} of capital plus about $${gas} of gas. Time: 15 minutes to set up.`,
  ];
  if (p.chains.length > 1) {
    steps.push(`Repeat a smaller $${Math.round(capital / 2)} position on ${p.chains[1]} so the wallet shows activity on two of ${p.name}'s ${p.chains.length} chains. Cost: about $${Math.max(2, Math.round(gas / 2))} of gas. Time: 10 minutes.`);
  } else {
    steps.push(`Make one extra qualifying action in the first week — a second deposit, a partial borrow or a claim of accrued rewards inside ${p.name}. Cost: about $${Math.max(1, Math.round(gas / 2))} of gas. Time: 5 minutes.`);
  }
  steps.push(
    `Return once a week and make one small action (deposit, repay, swap or vote) so the wallet looks like a real user, not a one-day snapshot. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days without emptying the wallet, so the activity spans more than one weekly snapshot. Cost: the $${capital} stays deployed. Time: ${hold} days.`,
    `Each Sunday, record the wallet address, balances and transaction hashes in a farm log, and check ${p.name}'s own announcements page for points or rewards news — claim only from links the protocol itself publishes, never pay a fee to claim. Cost: nothing. Time: 5 minutes a week.`,
  );
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

// ---------------------------------------------------------------- board build

export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; peers: ReturnType<typeof peerMultiples> } {
  const peers = peerMultiples(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const watch = new Set(snapshot.watchlist);
  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, peers) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board = scored.map((x, i) => ({
    rank: i + 1,
    slug: x.p.slug,
    name: x.p.name,
    category: x.p.category,
    chains: x.p.chains,
    tvl_usd: x.p.tvl_usd,
    change_7d: x.p.change_7d,
    listed_at: x.p.listed_at,
    age_days: x.s.age,
    on_watchlist: watch.has(x.p.slug),
    implied_value_usd: x.s.implied,
    model: {
      peer_multiple: round4(x.s.peerMult),
      growth_multiplier: round4(x.s.growthMult),
      maturity_multiplier: round4(x.s.maturityMult),
      breadth_multiplier: round4(x.s.breadthMult),
    },
    farm_steps: farmSteps(x.p, x.s.age),
  }));
  return { board, peers };
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, symbol: p.symbol }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, peers } = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const catMult = [...peers.byCategory.entries()]
    .map(([category, v]) => ({ category, multiple: round4(v.multiple), peers: v.peers }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    live_size: live.length,
    total_tvl_usd: board.reduce((s, r) => s + r.tvl_usd, 0),
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    model_info: {
      version: MODEL_VERSION,
      formula: 'implied = TVL x peer multiple (median live mcap/TVL in category, shrunk to global) x growth x maturity x breadth',
      global_peer_multiple: round4(peers.global),
      live_peer_count: peers.liveCount,
      category_multiples: catMult,
    },
    categories: [...new Set(board.map((r) => r.category ?? 'Uncategorised'))].sort(),
    chains: [...new Set(board.flatMap((r) => r.chains))].sort(),
    rows: board.map((r) => ({
      rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
      tvl_usd: r.tvl_usd, change_7d: r.change_7d, listed_at: r.listed_at, age_days: r.age_days,
      on_watchlist: r.on_watchlist, implied_value_usd: r.implied_value_usd,
      peer_multiple: r.model.peer_multiple, growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier, breadth_multiplier: r.model.breadth_multiplier,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug, name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Gate self-check: null when the board is valid, else the first problem found. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows (need 100..4000)`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'duplicate slugs on the board';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `invented slug ${r.slug}`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `ranks are not exactly 1..N (at ${i + 1})`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `implied value rises at rank ${i + 1}`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'all rows share one implied value';
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} implied value out of range`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} chars`;
    }
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
