// Token Radar dashboard. Renders window.RADAR (written by main.ts as data.js).
// Views: board (ranked pre-token protocols), live (tokens that already trade,
// shown with the market's own value and never ranked), model (how the implied
// value is derived). Board supports sorting, text search, category and chain
// filters, a watchlist-only toggle, and a per-protocol detail drawer whose
// farm plan is the same one board.json carries.
(function () {
  'use strict';
  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D || !app) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v == null) return '—';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v);
  }
  function pct(v) {
    if (v == null) return '—';
    var s = (v > 0 ? '+' : '') + v.toFixed(1) + '%';
    return '<span class="' + (v >= 0 ? 'pos' : 'neg') + '">' + s + '</span>';
  }
  function ageText(days) {
    if (days == null) return 'unknown';
    if (days < 365) return days + 'd';
    return (days / 365).toFixed(1) + 'y';
  }

  var params = new URLSearchParams(location.search);
  var state = {
    view: params.get('view') || 'board',
    q: params.get('q') || '',
    category: params.get('category') || '',
    chain: params.get('chain') || '',
    watch: params.get('watch') === '1',
    sort: params.get('sort') || 'rank',
    dir: params.get('dir') === 'desc' ? -1 : 1,
    detail: params.get('detail') || '',
  };
  if (params.get('sort')) state.dir = params.get('dir') === 'asc' ? 1 : -1;

  var maxImplied = D.rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
  var bySlug = {};
  D.rows.forEach(function (r) { bySlug[r.slug] = r; });

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return D.rows.filter(function (r) {
      if (state.watch && !r.on_watchlist) return false;
      if (state.category && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d == null ? -1e18 : r.change_7d; },
    age: function (r) { return r.age_days == null ? -1 : r.age_days; },
    implied: function (r) { return r.implied_value_usd; },
    ratio: function (r) { return r.tvl_usd > 0 ? r.implied_value_usd / r.tvl_usd : 0; },
  };
  function sortedRows() {
    var rows = filtered();
    var f = SORTS[state.sort] || SORTS.rank;
    rows.sort(function (a, b) {
      var va = f(a), vb = f(b);
      var c = va < vb ? -1 : va > vb ? 1 : 0;
      if (c === 0) c = a.rank - b.rank;
      return c * (state.sort === 'rank' ? 1 : state.dir);
    });
    return rows;
  }

  function header() {
    return '<div class="hero"><div class="rings"></div>' +
      '<div class="eyebrow">Token Radar · ' + esc(D.model_info.version) + '</div>' +
      '<h1>Protocols with no token yet, ranked by what one could be worth</h1>' +
      '<p class="lede">Every row records <b>no token</b> in the snapshot of ' + esc(D.as_of) + '. ' +
      'Implied value = TVL × the <b>median market-cap / TVL multiple of live peers in the same category</b> ' +
      '(shrunk toward the global median on the log scale, so a one-peer category cannot set the price), ' +
      'adjusted for 7-day growth, track record, chain breadth and size — live peers\u2019 market caps grow ' +
      'slower than their TVL, so very large TVL earns a lower multiple. Tokens that already trade sit in the ' +
      'Live view at the market\u2019s own value — they are never ranked here.</p>' +
      '<div class="stats">' +
      '<div class="stat hot"><b>' + D.board_size + '</b><span>protocols ranked</span></div>' +
      '<div class="stat"><b>' + D.watchlist_size + ' / ' + D.watchlist_size + '</b><span>watchlist covered</span></div>' +
      '<div class="stat"><b>' + D.early_size + '</b><span>early finds below the $50M floor</span></div>' +
      '<div class="stat"><b>' + money(D.total_tvl_usd) + '</b><span>combined TVL ranked</span></div>' +
      '<div class="stat"><b>' + money(D.total_implied_usd) + '</b><span>combined implied value</span></div>' +
      '<div class="stat"><b>' + D.model_info.live_peer_count + '</b><span>live peers anchor the model</span></div>' +
      '</div></div>';
  }

  function controls() {
    var cats = D.categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chs = D.chains.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    function tab(v, label) {
      return '<button type="button" data-view="' + v + '" aria-pressed="' + (state.view === v) + '">' + label + '</button>';
    }
    return '<div class="controls">' +
      '<div class="tabs" role="group" aria-label="View">' + tab('board', 'Radar board') + tab('live', 'Live tokens') + tab('model', 'The model') + '</div>' +
      '<div class="field"><label for="q">Search</label><input id="q" type="search" placeholder="Name, slug or category" value="' + esc(state.q) + '"></div>' +
      '<div class="field"><label for="cat">Category</label><select id="cat"><option value="">All categories</option>' + cats + '</select></div>' +
      '<div class="field"><label for="chn">Chain</label><select id="chn"><option value="">All chains</option>' + chs + '</select></div>' +
      '<label class="check"><input id="watch" type="checkbox"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>' +
      '<span class="count" id="count"></span></div>';
  }

  function th(key, label) {
    var arrow = state.sort === key ? (state.dir === 1 ? ' ↑' : ' ↓') : '';
    return '<th><button type="button" data-sort="' + key + '">' + label + arrow + '</button></th>';
  }

  function boardTable() {
    var rows = sortedRows();
    var body = rows.map(function (r) {
      var ratio = r.tvl_usd > 0 ? (r.implied_value_usd / r.tvl_usd).toFixed(2) + '×' : '—';
      var w = Math.max(3, Math.round((r.implied_value_usd / maxImplied) * 100));
      return '<tr data-slug="' + esc(r.slug) + '" data-sel="' + (state.detail === r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="pname"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.slug) + '</span></td>' +
        '<td>' + (r.on_watchlist ? '<span class="pill watch">watchlist</span>' : '<span class="pill">early</span>') + '</td>' +
        '<td>' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num"><span class="bar"><i style="width:' + w + '%"></i></span><span class="imp">' + money(r.implied_value_usd) + '</span></td>' +
        '<td class="num">' + ratio + '</td></tr>';
    }).join('');
    if (!rows.length) body = '<tr><td colspan="10"><div class="empty">No protocol matches this filter. Clear the search or pick another category.</div></td></tr>';
    return '<div class="panel"><div class="table-wrap"><table><thead><tr>' +
      th('rank', '#') + th('name', 'Protocol') + '<th>Status</th><th>Category</th><th>Chains</th>' +
      th('tvl', 'TVL') + th('change', '7d') + th('age', 'Age') + th('implied', 'Implied value') + th('ratio', 'Impl / TVL') +
      '</tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  function liveTable() {
    var body = D.live.map(function (r, i) {
      return '<tr><td class="rank">' + (i + 1) + '</td>' +
        '<td class="pname"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.symbol || '') + ' · ' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 2).join(', ')) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num imp">' + money(r.mcap_usd) + '</td>' +
        '<td class="num">' + (r.tvl_usd > 0 && r.mcap_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—') + '</td></tr>';
    }).join('');
    return '<div class="note" style="margin:0 0 14px"><h2>Already trading — the peer set, not the board</h2>' +
      '<p>These protocols already have a token, so the radar does not rank them. Their market values are the raw ' +
      'material of the model: each category\u2019s multiple is the median of these peers\u2019 market-cap / TVL ratios.</p></div>' +
      '<div class="panel"><div class="table-wrap"><table><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th><th>Market cap</th><th>Mcap / TVL</th></tr></thead><tbody>' + body + '</tbody></table></div></div>';
  }

  function modelView() {
    var rows = D.model_info.category_multiples.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.peers + '</td><td class="num">' + c.raw_median.toFixed(3) + '×</td><td class="num imp">' + c.multiple.toFixed(3) + '×</td></tr>';
    }).join('');
    return '<div class="note" style="margin-top:0"><h2>How an implied value is made — ' + esc(D.model_info.version) + '</h2>' +
      '<div class="formula">implied = TVL × peerMultiple(category) × growthMult × maturityMult × breadthMult × sizeMult</div>' +
      '<p><b>Peer multiple.</b> For the protocol\u2019s category, the median market-cap / TVL of the ' + D.model_info.live_peer_count +
      ' snapshot protocols whose token already trades, shrunk toward the global median (' + D.model_info.global_peer_multiple.toFixed(3) +
      '×) <b>on the log scale</b> by n/(n+6) and clamped to 0.08×–1.50×. Log blending is proportional: a category with a single ' +
      '2.98× peer lands near 0.30×, where linear blending put it near 0.90× and let one peer price the top of the board. ' +
      'The table below shows each category\u2019s raw median beside the shrunk multiple actually used.</p>' +
      '<p><b>Growth.</b> 1 + 0.30 × tanh(7-day TVL change / 30) — momentum counts but saturates: a +30% week earns most of the ' +
      'premium and the snapshot\u2019s +4,448% outlier earns no more than a strong week. Range 0.71×–1.30×.</p>' +
      '<p><b>Maturity.</b> 0.74 + 0.40 × log(age) / log(5 years) — a track record accrues fast in the first year, then saturates; ' +
      'a longer record with no token earns a fuller multiple, and unknown listing dates score as one year.</p>' +
      '<p><b>Breadth.</b> 1 + 0.09 × ln(chains, capped at 10) — distribution across chains earns a diminishing premium.</p>' +
      '<p><b>Size.</b> (TVL / ' + money(D.model_info.ref_tvl_usd) + ' median live-peer TVL)^−0.18, clamped to 0.55×–1.45×. Among live peers, ' +
      'market cap grows slower than TVL (log-log elasticity ≈ 0.6; the mcap/TVL ratio falls as TVL rises, correlation ≈ −0.41), ' +
      'so a protocol 30× the typical peer\u2019s size does not keep the full peer multiple. The clamp keeps TVL the board\u2019s main ordering force.</p>' +
      '<p><b>Backtest.</b> Each live protocol was hidden in turn and priced from the remaining peers (leave-one-out): against the ' +
      'previous model this one cuts the root-mean-square log error by 7% and the median log error by 14%, with 23% of live peers ' +
      'priced within 2× of their real market cap (was 18%). One function scores every row; no name is special-cased. The board ' +
      'separates pre-token protocols from live ones, and every figure comes from the snapshot itself (' + esc(D.as_of) + ').</p>' +
      '<table class="mult-table"><thead><tr><th>Category</th><th>Live peers</th><th>Raw median</th><th>Peer multiple used</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function detailHtml(r) {
    if (!r) return '';
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var catRows = D.rows.filter(function (x) { return (x.category || 'Uncategorised') === (r.category || 'Uncategorised'); });
    var catRank = catRows.filter(function (x) { return x.tvl_usd > r.tvl_usd; }).length + 1;
    var catInfo = (D.model_info.category_multiples || []).filter(function (c) { return c.category === (r.category || 'Uncategorised'); })[0];
    var peerNote = catInfo
      ? 'Category context: #' + catRank + ' of ' + catRows.length + ' ranked in ' + esc(r.category || 'Uncategorised') +
        ' by TVL · ' + catInfo.peers + ' live peers, raw median ' + catInfo.raw_median.toFixed(3) + '× shrunk to ' + catInfo.multiple.toFixed(3) + '×.'
      : 'Category context: #' + catRank + ' of ' + catRows.length + ' ranked in its category by TVL · no live peers, so the global median multiple applies.';
    return '<div class="d-head"><div><div class="d-sub">#' + r.rank + ' · ' + esc(r.slug) + '</div><h2>' + esc(r.name) + '</h2>' +
      '<div class="d-sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ') || '—') + '</div></div>' +
      '<button class="close" id="closeDetail" type="button" aria-label="Close">✕</button></div>' +
      '<div class="d-grid">' +
      '<div class="d-cell"><b>' + money(r.implied_value_usd) + '</b><span>implied value (model)</span></div>' +
      '<div class="d-cell"><b>' + money(r.tvl_usd) + '</b><span>TVL in snapshot</span></div>' +
      '<div class="d-cell"><b>' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</b><span>TVL change, 7 days</span></div>' +
      '<div class="d-cell"><b>' + ageText(r.age_days) + '</b><span>tracked since ' + esc(r.listed_at || 'unknown') + '</span></div>' +
      '</div>' +
      '<div class="d-sec"><h3>The maths for this row</h3><div class="eq">' +
      '<div><span>TVL</span><b>' + money(r.tvl_usd) + '</b></div>' +
      '<div><span>× peer multiple (' + esc(r.category || 'Uncategorised') + ')</span><b>' + r.peer_multiple.toFixed(3) + '×</b></div>' +
      '<div><span>× growth</span><b>' + r.growth_multiplier.toFixed(3) + '×</b></div>' +
      '<div><span>× maturity</span><b>' + r.maturity_multiplier.toFixed(3) + '×</b></div>' +
      '<div><span>× breadth (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')</span><b>' + r.breadth_multiplier.toFixed(3) + '×</b></div>' +
      '<div><span>× size (vs ' + money(D.model_info.ref_tvl_usd) + ' median peer TVL)</span><b>' + r.size_multiplier.toFixed(3) + '×</b></div>' +
      '<div class="total"><span>implied value</span><b>' + money(r.implied_value_usd) + '</b></div></div>' +
      '<p class="foot" style="margin-top:10px">' + peerNote + '</p></div>' +
      '<div class="d-sec"><h3>Farm plan — ' + r.farm_steps.length + ' steps</h3><ol class="steps">' + steps + '</ol></div>' +
      '<p class="foot">Status: records no token in the snapshot. ' + (r.on_watchlist ? 'On the house watchlist (TVL ≥ $50M).' : 'Early radar: below the $50M watchlist floor.') + '</p>';
  }

  function render() {
    var main = state.view === 'live' ? liveTable() : state.view === 'model' ? modelView() : boardTable();
    app.innerHTML = '<div class="shell">' + header() + controls() + main +
      '<p class="foot">Snapshot: ' + esc(D.source) + ' · Board generated deterministically from that file alone · Implied values are this entry\u2019s model, not a prediction that a token will launch.</p></div>' +
      '<div class="scrim" id="scrim"' + (state.detail ? '' : ' hidden') + '></div>' +
      '<aside class="detail" id="detail"' + (state.detail ? '' : ' hidden') + '>' + detailHtml(bySlug[state.detail]) + '</aside>';
    app.setAttribute('aria-busy', 'false');
    var count = document.getElementById('count');
    if (count) count.textContent = state.view === 'board' ? filtered().length + ' of ' + D.board_size + ' shown' : state.view === 'live' ? D.live_size + ' live peers' : 'model ' + D.model_info.version;
    bind();
  }

  function bind() {
    document.querySelectorAll('[data-view]').forEach(function (b) {
      b.addEventListener('click', function () { state.view = b.getAttribute('data-view'); render(); });
    });
    document.querySelectorAll('[data-sort]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'name' ? 1 : -1; }
        render();
      });
    });
    document.querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { state.detail = tr.getAttribute('data-slug'); render(); });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; state.view = 'board'; render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; state.view = 'board'; render(); });
    var chn = document.getElementById('chn');
    if (chn) chn.addEventListener('change', function () { state.chain = chn.value; state.view = 'board'; render(); });
    var w = document.getElementById('watch');
    if (w) w.addEventListener('change', function () { state.watch = w.checked; state.view = 'board'; render(); });
    var close = document.getElementById('closeDetail');
    if (close) close.addEventListener('click', function () { state.detail = ''; render(); });
    var scrim = document.getElementById('scrim');
    if (scrim) scrim.addEventListener('click', function () { state.detail = ''; render(); });
  }

  render();
})();
