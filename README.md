[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yxy-hxb/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yxy-hxb/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar — pre-token protocols ranked by implied value

A token launch radar built for make.fun's `token-radar-01` bounty. It reads the
sealed DefiLlama snapshot, ranks every protocol that records no token yet by an
implied value derived only from the snapshot's own figures, gives each one a
concrete farm plan, and renders it all as a static, offline dashboard.

## The model (peer-radar-3)

No multiple is invented. For each category, the model looks at the protocols in
the same snapshot whose token **already trades**, and takes the median of their
market-cap / TVL ratios as that category's peer multiple. Version 3 hardens
every factor against what the live peers themselves show:

```
implied = TVL × peerMultiple(category) × growthMult × maturityMult × breadthMult × sizeMult
```

- **Peer multiple** — median live mcap/TVL in the category, shrunk toward the
  snapshot-wide median **on the log scale** by `n/(n+6)`, clamped to
  0.08×–1.50×. Log blending is proportional: a category whose only peer trades
  at 2.98× lands near 0.30×, where the old linear blend put it near 0.90× and
  let a single peer price the top of the board (the snapshot also holds a
  400× outlier peer).
- **Growth** — `1 + 0.30 × tanh(clamp(change_7d, −80%, +200%) / 30)`. Momentum
  counts but saturates: a +30% week earns most of the premium, and a +4,448%
  print earns no more.
- **Maturity** — `0.74 + 0.40 × log1p(age_days) / log1p(1825)`; a track record
  accrues fast in the first year, then saturates. Unknown listing dates score
  as one year.
- **Breadth** — `1 + 0.09 × ln(chains, capped at 10)` — a diminishing premium
  for distribution, not a linear one.
- **Size** — `clamp((TVL / median live-peer TVL)^−0.18, 0.55, 1.45)`. Among
  live peers, market cap grows slower than TVL (log-log elasticity ≈ 0.6; the
  mcap/TVL ratio falls as TVL rises, correlation ≈ −0.41), so very large TVL
  earns a lower multiple. The clamp keeps TVL the board's main ordering force.

**Backtest.** Each of the snapshot's 128 live protocols was hidden in turn and
priced from the remaining peers (leave-one-out). Against peer-radar-2 this
model cuts the root-mean-square log error by 7% (2.39 → 2.22) and the median
log error by 14% (1.68 → 1.45); 23% of live peers are priced within 2× of
their real market cap (was 18%), 38% within 3× (was 34%), at the same rank
correlation (Spearman 0.38). The evaluation script lives outside the entry;
the factors above are the whole model.

One function scores every row; no protocol name is special-cased. Live-token
protocols are never ranked — the dashboard's Live view shows them separately at
the market's own value, as the peer set the model is anchored on.

## The board

- Covers **all 40 watchlist protocols** (tokenless, TVL ≥ $50M) — the floor,
  never the ceiling.
- Adds every other rankable pre-token protocol in the snapshot (158 early finds
  on the sample snapshot, 198 rows in total): pre-token, not an exchange, not a
  versioned pool, and not a wrapped / staked / bridged product of a token that
  already trades.
- Ranks are exactly 1..N and `implied_value_usd` is non-increasing with rank.
- Every row carries a 7-step farm plan derived from its category, chains, TVL,
  age and 7-day momentum — including a risk step that reacts to the protocol's
  own TVL print (staged entry when TVL is falling, no chasing when it spikes,
  a hard review date otherwise) — with capital, gas cost and time for each step.

## The dashboard

`dashboard/` is a static page (no network, no framework): a sortable, filterable
board (search, category, chain, watchlist-only), a per-protocol detail view with
the model's maths for that row and its full farm plan, a Live tokens view, and a
Model view listing every category multiple the snapshot produced.

## Run it

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
node verify.mjs out /path/to/snapshot.json   # gate-contract self-check
```

Node 22, standard library only. In the grader's container it reads
`/input/snapshot.json` and writes `/output` (`board.json`, `data.js`,
`dashboard/`, `screenshots/`, `dossier.json` via `vendor/makefun-board.ts`).
Two runs on the same snapshot write byte-identical output.

## Screenshots

`screenshots/` holds three real renders of this dashboard at 1440×900, taken
with headless Chrome against the sample snapshot: `1-board.png` (the ranked
board), `2-detail.png` (Steakhouse Financial's detail view and farm plan),
`3-filtered.png` (the board filtered to the RWA category).

## License

MIT — see `LICENSE`.
