[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yxy-hxb/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yxy-hxb/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar — pre-token protocols ranked by implied value

A token launch radar built for make.fun's `token-radar-01` bounty. It reads the
sealed DefiLlama snapshot, ranks every protocol that records no token yet by an
implied value derived only from the snapshot's own figures, gives each one a
concrete farm plan, and renders it all as a static, offline dashboard.

## The model (peer-radar-2)

No multiple is invented. For each category, the model looks at the protocols in
the same snapshot whose token **already trades**, and takes the median of their
market-cap / TVL ratios as that category's peer multiple:

```
implied = TVL × peerMultiple(category) × growthMult × maturityMult × breadthMult
```

- **Peer multiple** — median live mcap/TVL in the category, shrunk toward the
  snapshot-wide median by `n/(n+3)` (thin categories lean on the global figure),
  clamped to 0.08×–1.50×.
- **Growth** — `1 + clamp(change_7d, −50%, +100%) × 0.60`.
- **Maturity** — `0.70 + 0.45 × min(age_days, 1825) / 1825`; a longer record with
  no token earns a fuller multiple. Unknown listing dates score as one year.
- **Breadth** — `1 + 0.04` per extra chain, up to 8.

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
- Every row carries a 6-step farm plan derived from its category, chains, TVL
  and age, with capital, gas cost and time for each step.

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
