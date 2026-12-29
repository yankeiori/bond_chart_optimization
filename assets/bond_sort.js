/**
 * 絆ランク管理: 衣装の並び替え。ゲームの生徒リストの並びに合わせる。
 *
 * 「絆ランク」は 絆ランク → 学校 → 名前 の順に比べる（ゲームはこの間に ☆の数・Lv も
 * 比べるが、このサイトでは扱っていないので無視する）。昇順・降順で反転するのは選んだ
 * 項目だけで、同点のときの学校・名前の順は変えない。未設定の衣装は常に末尾に置く。
 * 名前は ja ロケールの照合順（濁点は後回し、記号 < カナ < 漢字）で、ゲームの並びと合う。
 * Dash の clientside_callback として登録される（main.py）。
 */

var _bondSort_collator = new Intl.Collator("ja");

window.dash_clientside = window.dash_clientside || {};
window.dash_clientside.bond_sort = {
    /**
     * 衣装ID どうしの比較関数。sort は "rank" か "name"、dir は "asc" か "desc"、
     * ranks は {衣装ID: 絆ランク}（未設定は持たない）、
     * keys は bm-sort-keys（{衣装ID: [学校の並び順, 表示名]}）。
     */
    comparator: function (sort, dir, ranks, keys) {
        var sign = dir === "desc" ? -1 : 1;
        var key = function (id) { return (keys && keys[id]) || [Infinity, ""]; };
        var byName = function (a, b) {
            return _bondSort_collator.compare(key(a)[1], key(b)[1]);
        };
        if (sort === "name") return function (a, b) { return sign * byName(a, b); };
        return function (a, b) {
            var ra = ranks[a], rb = ranks[b];
            var ua = ra === undefined, ub = rb === undefined;
            if (ua !== ub) return ua ? 1 : -1;
            if (!ua && ra !== rb) return sign * (ra - rb);
            var sa = key(a)[0], sb = key(b)[0];
            return sa !== sb ? (sa < sb ? -1 : 1) : byName(a, b);
        };
    },

    /** 各行（bm-row）の style（グリッドの order）。 */
    styles: function (sort, dir, rankValues, keys, rankIds, rowIds) {
        var ranks = {};
        rankIds.forEach(function (id, i) {
            if (typeof rankValues[i] === "number") ranks[id.costume] = rankValues[i];
        });
        var compare = window.dash_clientside.bond_sort.comparator(sort, dir, ranks, keys);
        var pos = {};
        rowIds.map(function (id) { return id.costume; }).sort(compare)
            .forEach(function (cid, k) { pos[cid] = k; });
        return rowIds.map(function (id) { return { order: pos[id.costume] }; });
    },

    /** 昇順・降順の切り替え。Returns [向き, ボタンの data-dir, title, aria-label]。 */
    direction: function (nClicks, sort, dir) {
        var triggered = window.dash_clientside.callback_context.triggered;
        var bySort = triggered.some(function (t) { return t.prop_id === "bm-sort.value"; });
        var next = bySort ? (sort === "rank" ? "desc" : "asc") : (dir === "desc" ? "asc" : "desc");
        var label = next === "desc" ? "降順" : "昇順";
        var other = next === "desc" ? "昇順" : "降順";
        return [next, next, label + "（押すと" + other + "）", label];
    },
};
