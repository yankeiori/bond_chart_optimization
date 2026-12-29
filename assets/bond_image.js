/**
 * 絆ランク管理: 現在の絆ランクの一覧を画像（PNG）にしてページ上（bm-image-modal）に表示する。
 * ダウンロードはスマホで使えないことがあるため、表示した画像を長押し（PC は右クリック）で保存してもらう。
 *
 * 絆ランクを設定済みの衣装を、絆ランク10刻み（100, 99〜90, 89〜80, …, 19〜10, 9〜1）の
 * グループに分けて高い順に並べ、生徒画像の右下に絆ランクを重ねて canvas に描く。
 * 見出しには衣装数・合計絆ランク・日付を書く。
 * グループは左端に範囲とその人数を書き、1行 _BOND_IMAGE_COLS 人を超えたら折り返す。
 * Dash の clientside_callback として登録される（main.py）。
 */

var _BOND_IMAGE_COLS = 10;
var _BOND_IMAGE_SCALE = 2;  // 高解像度で描く倍率
// canvas の画素数の上限。iOS Safari は約1,670万画素を超える canvas を描けない
// （真っ白になる）ため、超えるときは倍率を下げる
var _BOND_IMAGE_MAX_PIXELS = 16000000;
var _BOND_IMAGE_CELL_W = 92;
var _BOND_IMAGE_CELL_H = 100;
var _BOND_IMAGE_ICON_W = 64;  // assets/student の画像の大きさ
var _BOND_IMAGE_ICON_H = 72;
var _BOND_IMAGE_PAD = 16;
var _BOND_IMAGE_TITLE_H = 40;
var _BOND_IMAGE_LABEL_W = 72;  // グループの範囲を書く左端の列
var _BOND_IMAGE_GROUP_GAP = 12;  // グループの間（区切り線を引く）
var _BOND_IMAGE_FONT = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", Meiryo, sans-serif';

/** 生徒画像（src は bm-ocr-refs の URL）。読み込めなければ null。 */
function _bondImage_loadIcon(src) {
    return new Promise(function (resolve) {
        var im = new Image();
        im.onload = function () { resolve(im); };
        im.onerror = function () { resolve(null); };
        im.src = src;
    });
}

function _bondImage_roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/** 幅 maxW に収まるよう、はみ出す文字を「…」にした text。 */
function _bondImage_fit(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var s = text;
    while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
    return s + "…";
}

/**
 * 絆ランクの高い順の entries を10刻みのグループ [{top, bottom, entries}, ...] に分ける。
 * ぴったりの値（50 など）は上のグループに含める: 100, 99〜90, 89〜80, …, 19〜10, 9〜1。
 */
function _bondImage_groups(entries) {
    var groups = [];
    entries.forEach(function (e) {
        // 最高の100は単独のグループにする
        var bottom = Math.floor(e.rank / 10) * 10;
        var g = groups[groups.length - 1];
        if (!g || g.bottom !== bottom) {
            groups.push(g = {
                top: bottom === 100 ? 100 : bottom + 9,
                bottom: bottom,
                entries: [],
            });
        }
        g.entries.push(e);
    });
    return groups;
}

/**
 * 絆ランクの高い順の entries [{label, rank, icon}, ...]（icon は Image か null）を
 * 描いた canvas。
 */
function _bondImage_draw(entries) {
    var groups = _bondImage_groups(entries);
    var cols = Math.min(_BOND_IMAGE_COLS, Math.max.apply(null, groups.map(function (g) {
        return g.entries.length;
    })));
    var rows = 0;
    groups.forEach(function (g) { rows += Math.ceil(g.entries.length / _BOND_IMAGE_COLS); });
    // 見出し: 「絆ランク」・衣装数・合計絆ランク・日付
    var d = new Date();
    var title = "絆ランク";
    var titleFont = "bold 18px " + _BOND_IMAGE_FONT;
    var total = entries.reduce(function (sum, e) { return sum + e.rank; }, 0);
    var info = entries.length + " 衣装・合計 " + total + "・" + d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate();
    var infoFont = "12px " + _BOND_IMAGE_FONT;
    // 衣装が少なく幅が狭いと見出しと衣装数・日付が重なるため、両方が収まる幅は確保する
    var mctx = document.createElement("canvas").getContext("2d");
    mctx.font = titleFont;
    var headerW = mctx.measureText(title).width + 24;
    mctx.font = infoFont;
    headerW += mctx.measureText(info).width;
    var w = Math.ceil(Math.max(
        _BOND_IMAGE_PAD * 2 + _BOND_IMAGE_LABEL_W + cols * _BOND_IMAGE_CELL_W,
        _BOND_IMAGE_PAD * 2 + headerW
    ));
    var h = _BOND_IMAGE_PAD * 2 + _BOND_IMAGE_TITLE_H + rows * _BOND_IMAGE_CELL_H
        + (groups.length - 1) * _BOND_IMAGE_GROUP_GAP;
    var canvas = document.createElement("canvas");
    var scale = Math.min(_BOND_IMAGE_SCALE, Math.sqrt(_BOND_IMAGE_MAX_PIXELS / (w * h)));
    canvas.width = Math.floor(w * scale);
    canvas.height = Math.floor(h * scale);
    var ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#333";
    ctx.font = titleFont;
    ctx.fillText(title, _BOND_IMAGE_PAD, _BOND_IMAGE_PAD + 14);
    ctx.textAlign = "right";
    ctx.fillStyle = "#888";
    ctx.font = infoFont;
    ctx.fillText(info, w - _BOND_IMAGE_PAD, _BOND_IMAGE_PAD + 14);

    var gy = _BOND_IMAGE_PAD + _BOND_IMAGE_TITLE_H;
    groups.forEach(function (g, gi) {
        if (gi > 0) {
            // 前のグループとの区切り線
            var ly = gy - _BOND_IMAGE_GROUP_GAP / 2 - 2;
            ctx.strokeStyle = "#dde2e8";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(_BOND_IMAGE_PAD, ly);
            ctx.lineTo(w - _BOND_IMAGE_PAD, ly);
            ctx.stroke();
        }
        // グループの範囲（例: 99〜90。100 は単独）と、その下に人数
        ctx.textAlign = "left";
        ctx.fillStyle = "#555";
        ctx.font = "bold 14px " + _BOND_IMAGE_FONT;
        ctx.fillText(g.top === g.bottom ? String(g.top) : g.top + "〜" + Math.max(g.bottom, 1), _BOND_IMAGE_PAD, gy + _BOND_IMAGE_ICON_H / 2 - 9);
        ctx.fillStyle = "#888";
        ctx.font = "12px " + _BOND_IMAGE_FONT;
        ctx.fillText("（" + g.entries.length + "人）", _BOND_IMAGE_PAD, gy + _BOND_IMAGE_ICON_H / 2 + 9);
        g.entries.forEach(function (e, i) {
            _bondImage_drawCell(
                ctx, e,
                _BOND_IMAGE_PAD + _BOND_IMAGE_LABEL_W + (i % _BOND_IMAGE_COLS) * _BOND_IMAGE_CELL_W,
                gy + Math.floor(i / _BOND_IMAGE_COLS) * _BOND_IMAGE_CELL_H
            );
        });
        gy += Math.ceil(g.entries.length / _BOND_IMAGE_COLS) * _BOND_IMAGE_CELL_H + _BOND_IMAGE_GROUP_GAP;
    });
    return canvas;
}

/** 左上 (x0, y0) のセルに衣装 e の生徒画像・絆ランク・衣装名を描く。 */
function _bondImage_drawCell(ctx, e, x0, y0) {
    var ix = x0 + (_BOND_IMAGE_CELL_W - _BOND_IMAGE_ICON_W) / 2;
    var iy = y0;

    // 生徒画像（無い衣装は灰色の枠）
    ctx.save();
    _bondImage_roundRect(ctx, ix, iy, _BOND_IMAGE_ICON_W, _BOND_IMAGE_ICON_H, 6);
    ctx.clip();
    ctx.fillStyle = "#eef1f5";
    ctx.fillRect(ix, iy, _BOND_IMAGE_ICON_W, _BOND_IMAGE_ICON_H);
    if (e.icon) ctx.drawImage(e.icon, ix, iy, _BOND_IMAGE_ICON_W, _BOND_IMAGE_ICON_H);
    ctx.restore();

    // 絆ランク（画像の右下に重ねる）
    var text = String(e.rank);
    ctx.font = "bold 15px " + _BOND_IMAGE_FONT;
    var bw = Math.max(26, ctx.measureText(text).width + 10);
    var bh = 20;
    var bx = ix + _BOND_IMAGE_ICON_W - bw + 4;
    var by = iy + _BOND_IMAGE_ICON_H - bh + 4;
    _bondImage_roundRect(ctx, bx, by, bw, bh, 10);
    ctx.fillStyle = "#e8618c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText(text, bx + bw / 2, by + bh / 2 + 1);

    // 衣装名
    ctx.font = "10px " + _BOND_IMAGE_FONT;
    ctx.fillStyle = "#333";
    ctx.fillText(
        _bondImage_fit(ctx, e.label, _BOND_IMAGE_CELL_W - 4),
        x0 + _BOND_IMAGE_CELL_W / 2, iy + _BOND_IMAGE_ICON_H + 14
    );
}

// 表示中の画像の blob URL（次に表示するときに解放する）
var _bondImage_url = null;

function _bondImage_toUrl(canvas) {
    return new Promise(function (resolve) {
        canvas.toBlob(function (blob) {
            if (_bondImage_url) URL.revokeObjectURL(_bondImage_url);
            _bondImage_url = URL.createObjectURL(blob);
            resolve(_bondImage_url);
        }, "image/png");
    });
}

window.dash_clientside = window.dash_clientside || {};
window.dash_clientside.bond_image = {
    /**
     * 絆ランク管理の保存データ（bond-ranks）を画像にしてモーダルに表示する。
     * refs は bm-ocr-refs（[[衣装ID, 表示名, 生徒画像の URL（無ければ null）], ...]、
     * 衣装の表示順）。sortKeys は bm-sort-keys（bond_sort.js）。Returns [画像の URL（bm-image の src）,
     * モーダルの style（bm-image-modal）, 結果のメッセージ（bm-image-feedback）]。
     */
    save: async function (nClicks, bondRanks, refs, sortKeys) {
        var no = window.dash_clientside.no_update;
        if (!nClicks) return [no, no, no];
        var rankByCostume = {};
        ((bondRanks && bondRanks.costumes) || []).forEach(function (e) {
            if (e && Number.isInteger(e.rank) && !(e.costume_id in rankByCostume)) {
                rankByCostume[e.costume_id] = e.rank;
            }
        });
        var entries = [];
        (refs || []).forEach(function (r) {
            var rank = rankByCostume[r[0]];
            if (rank !== undefined) {
                entries.push({ id: r[0], label: r[1], rank: rank, src: r[2] });
            }
        });
        if (!entries.length) return [no, no, "絆ランクを設定した衣装がありません。"];
        // 一覧の「絆ランク」の降順と同じ並び
        var compare = window.dash_clientside.bond_sort.comparator("rank", "desc", rankByCostume, sortKeys);
        entries.sort(function (a, b) { return compare(a.id, b.id); });
        await Promise.all(entries.map(function (e) {
            return (e.src ? _bondImage_loadIcon(e.src) : Promise.resolve(null))
                .then(function (im) { e.icon = im; });
        }));
        var url = await _bondImage_toUrl(_bondImage_draw(entries));
        return [url, { display: "flex" }, ""];
    },
};
