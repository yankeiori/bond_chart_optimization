/**
 * 絆ランクのスクリーンショット読み取り（絆ランク管理ページ）
 *
 * ゲームの「生徒リスト」画面のスクリーンショットから、各カードの
 * 衣装と絆ランクを読み取る。処理はすべてブラウザ内で行い、画像は
 * サーバーへ送らない。
 *   1. ランク帯のハート（ピンク）を目印にカードを見つける
 *   2. カードの立ち絵を生徒画像 (assets/student) と比べて衣装を決める
 *   3. ハートの右の白い数字を数字テンプレートと比べて絆ランクを読む
 *   4. カードの下の名前を、各衣装の名前をブラウザで描いた画像と比べて 2 を確かめる
 * 位置・大きさはすべてハートの幅を基準にした比なので、画面の解像度に依らない。
 *
 * 画像処理の関数は {data, width, height}（RGBA の ImageData 相当）だけを
 * 扱い、DOM に依存しない（Node でも動かせる）。
 */

// Dash が先に読み込む Babel の polyfill (core-js) のせいで、このページでは Math.min などを
// 呼ぶたびに 10 倍ほど遅い（読み取りが 3 倍遅くなっていた）。読み取りの内側のループで
// 多く呼ぶので、関数を変数に取っておいて使う（Math.xxx と書かないこと）。
var _bondOcr_abs = Math.abs, _bondOcr_ceil = Math.ceil, _bondOcr_floor = Math.floor,
    _bondOcr_log = Math.log, _bondOcr_max = Math.max, _bondOcr_min = Math.min,
    _bondOcr_round = Math.round;

/* ------------------------------------------------------------------ */
/*  定数（ハートの幅 = 1 とした比。1749x984 のスクリーンショットで計測）     */
/* ------------------------------------------------------------------ */

// 立ち絵の左上（ハートの左上から）と幅。高さは生徒画像と同じ縦横比 (64:72)。
var _bondOcr_ART_LEFT = -2.353;
var _bondOcr_ART_TOP = -6.735;
var _bondOcr_ART_WIDTH = 7.059;

// 照合に使う縮小サイズ。
var _bondOcr_MATCH_W = 32;
var _bondOcr_MATCH_H = 36;

// 数字の正規化サイズ。
var _bondOcr_GLYPH_W = 16;
var _bondOcr_GLYPH_H = 20;

// 衣装の判定を「要確認」にする閾値（平均二乗誤差、2位との比）。
var _bondOcr_MAX_DIST = 4000;
var _bondOcr_MIN_RATIO = 1.25;

// 数字を「要確認」にする閾値（テンプレートとの差、_bondOcr_classifyGlyph の margin）。
// margin は見本に無い端末のスクリーンショットで誤読したとき最大 0.10 だった。
// 27 枚の見本の数字 (479 文字) では最小 0.21。
var _bondOcr_MAX_GLYPH_DIFF = 0.25;
var _bondOcr_MIN_GLYPH_MARGIN = 0.2;

// 名前の照合。全角かっこの高さ（ハートの幅比）を基準に、高さ NAME_H 画素へ縮める。
var _bondOcr_PAREN_H = 0.787;
var _bondOcr_NAME_H = 16;
// 名前の見えている高さがこれ未満（一覧の下端のフェードで消えている）なら名前は使わない。
var _bondOcr_MIN_NAME_H = 0.55;
// これより広い名前は、ゲームが横に縮めて表示する（幅の違いを罰しない）。
var _bondOcr_MAX_NAME_W = 6.5;
// 名前の距離に足す、幅の比 (log) の重み。
var _bondOcr_NAME_WIDTH_W = 0.1;
// 名前の距離が最小の衣装からこの差までの衣装は「名前が合う」とみなす。
// 27 枚 310 カードで、正しい衣装の差は最大 0.0022（別のフォントで描いたとき）。
var _bondOcr_NAME_TOL = 0.008;

// 数字テンプレート（スマホ・MuMu・PC 版のスクリーンショット 27 枚の数字を _bondOcr_glyph で
// 正規化し、端末の種類ごとに平均してから平均したもの）。1 文字 16x20、"#" が白い画素。
var _bondOcr_DIGITS = {
    "0": [
        "......####......",
        "....#######.....",
        "...#########....",
        "..####...####...",
        "..####....###...",
        "..###......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        "..###.....###...",
        "..####....###...",
        "...####..####...",
        "...#########....",
        ".....######.....",
    ],
    "1": [
        "..........#.....",
        ".........###....",
        "........####....",
        ".......#####....",
        "....########....",
        "....########....",
        ".....#######....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........##.....",
    ],
    "2": [
        ".....#####......",
        "....########....",
        "...##########...",
        "..####....####..",
        "..###......###..",
        ".####......###..",
        ".####......###..",
        "..##.......###..",
        "...........###..",
        "..........####..",
        "........#####...",
        ".......#####....",
        ".....######.....",
        "....#####.......",
        "...#####........",
        "..#####.........",
        "..####..........",
        ".#####..........",
        ".#############..",
        ".#############..",
    ],
    "3": [
        "......####......",
        "....########....",
        "...##########...",
        "..#####..####...",
        "..###.....###...",
        "..###.....###...",
        "..##......###...",
        "..........###...",
        ".........####...",
        "......######....",
        "......######....",
        "........#####...",
        "..........####..",
        "...........###..",
        ".###.......###..",
        ".####......###..",
        ".####......###..",
        "..####...####...",
        "...##########...",
        "....#######.....",
    ],
    "4": [
        ".........##.....",
        "........####....",
        ".......#####....",
        ".......#####....",
        "......######....",
        "......##.###....",
        ".....##..###....",
        "....###..###....",
        "....###..###....",
        "...###...###....",
        "..###....###....",
        "..###....###....",
        ".###.....###....",
        ".#############..",
        ".#############..",
        "...##########...",
        ".........###....",
        ".........###....",
        ".........###....",
        ".........###....",
    ],
    "5": [
        "....##########..",
        "...###########..",
        "...###########..",
        "...###..........",
        "..###...........",
        "..###...........",
        "..###...........",
        "..########......",
        "..###########...",
        "..############..",
        "..###.....####..",
        "...#.......###..",
        "...........###..",
        "............##..",
        ".###.......###..",
        ".####......###..",
        ".####.....####..",
        "..#####..#####..",
        "...##########...",
        "....########....",
    ],
    "6": [
        ".......###......",
        ".....#######....",
        "....#########...",
        "...####...###...",
        "..####.....###..",
        "..###......###..",
        "..###...........",
        ".####..###......",
        ".###########....",
        ".############...",
        ".#####....####..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        "..###......###..",
        "..###.....####..",
        "...####..####...",
        "...##########...",
        ".....######.....",
    ],
    "7": [
        "..############..",
        ".##############.",
        ".##############.",
        "...........###..",
        "..........####..",
        "..........###...",
        ".........###....",
        "........####....",
        "........###.....",
        ".......###......",
        ".......###......",
        "......####......",
        "......###.......",
        ".....####.......",
        ".....####.......",
        ".....###........",
        ".....###........",
        "....####........",
        "....####........",
        "....###.........",
    ],
    "8": [
        "......####......",
        "....########....",
        "...##########...",
        "..####...####...",
        "..###.....###...",
        "..###.....###...",
        "..###.....###...",
        "...###....###...",
        "...##########...",
        "....########....",
        "...##########...",
        "..####....####..",
        "..###......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        "..###.....####..",
        "..###########...",
        "...##########...",
        ".....######.....",
    ],
    "9": [
        ".....#####......",
        "...#########....",
        "...##########...",
        "..####....###...",
        "..###.....###...",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        ".####......###..",
        "..###.....####..",
        "..#####..#####..",
        "...###########..",
        "....######.###..",
        "...........###..",
        "...........###..",
        "..###.....###...",
        "..###.....###...",
        "..####..#####...",
        "...#########....",
        "....######......",
    ],
};

/* ------------------------------------------------------------------ */
/*  画像処理                                                           */
/* ------------------------------------------------------------------ */

/** mask (Uint8Array) の 4 近傍連結成分の外接矩形と画素数。 */
function _bondOcr_components(mask, w, h, minSize) {
    var label = new Uint8Array(w * h);
    var stack = new Int32Array(w * h);
    var out = [];
    for (var i = 0; i < w * h; i++) {
        if (!mask[i] || label[i]) continue;
        var sp = 0;
        stack[sp++] = i;
        label[i] = 1;
        var size = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
        while (sp) {
            var p = stack[--sp];
            var x = p % w, y = (p - x) / w;
            size++;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
            if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = 1; stack[sp++] = p - 1; }
            if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = 1; stack[sp++] = p + 1; }
            if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = 1; stack[sp++] = p - w; }
            if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = 1; stack[sp++] = p + w; }
        }
        if (size >= minSize) {
            out.push({ size: size, x0: x0, x1: x1, y0: y0, y1: y1 });
        }
    }
    return out;
}

/** (x0..x1, y0..y1) の平均輝度。 */
function _bondOcr_meanLuma(img, x0, y0, x1, y1) {
    var d = img.data, sum = 0, n = 0;
    x0 = _bondOcr_max(0, _bondOcr_round(x0)); x1 = _bondOcr_min(img.width - 1, _bondOcr_round(x1));
    y0 = _bondOcr_max(0, _bondOcr_round(y0)); y1 = _bondOcr_min(img.height - 1, _bondOcr_round(y1));
    for (var y = y0; y <= y1; y++) {
        for (var x = x0; x <= x1; x++) {
            var o = (y * img.width + x) * 4;
            sum += 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
            n++;
        }
    }
    return n ? sum / n : 255;
}

/**
 * ランク帯のハートを探す。Returns {hearts: [{x0, x1, y0, y1}], unit: ハートの幅}。
 *
 * ピンクの連結成分のうち、ハートの形（縦横比・充填率）で左側が暗い
 * （ランク帯の上にある）ものを候補とし、幅が中央値に近いものだけ残す。
 */
function _bondOcr_findHearts(img) {
    var w = img.width, h = img.height, d = img.data;
    var mask = new Uint8Array(w * h);
    for (var i = 0; i < w * h; i++) {
        var r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
        mask[i] = r >= 225 && g >= 155 && g <= 215 && b >= 185 && b <= 240
            && r - g >= 35 ? 1 : 0;
    }
    var cands = _bondOcr_components(mask, w, h, 30).filter(function (c) {
        var cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
        var aspect = cw / ch, fill = c.size / (cw * ch);
        if (aspect < 1.1 || aspect > 1.4 || fill < 0.6 || fill > 0.8) return false;
        var cy = (c.y0 + c.y1) / 2;
        return _bondOcr_meanLuma(img, c.x0 - 0.4 * cw, cy - 0.1 * cw,
            c.x0 - 0.2 * cw, cy + 0.1 * cw) < 130;
    });
    if (!cands.length) return { hearts: [], unit: 0 };
    var widths = cands.map(function (c) { return c.x1 - c.x0 + 1; })
        .sort(function (a, b) { return a - b; });
    var unit = widths[(widths.length - 1) >> 1];
    var hearts = cands.filter(function (c) {
        return _bondOcr_abs(c.x1 - c.x0 + 1 - unit) <= 0.15 * unit;
    });
    hearts.sort(function (a, b) {
        return _bondOcr_abs(a.y0 - b.y0) > unit ? a.y0 - b.y0 : a.x0 - b.x0;
    });
    return { hearts: hearts, unit: unit };
}

/**
 * img の矩形 (left, top, width, height)（小数可）を ow x oh に縮小した
 * RGB（Float32Array, 長さ ow*oh*3）。各出力画素は対応する範囲の画素の平均。
 * 透過画素は白と合成する。
 */
function _bondOcr_resample(img, left, top, width, height, ow, oh) {
    var d = img.data, out = new Float32Array(ow * oh * 3);
    for (var oy = 0; oy < oh; oy++) {
        var sy0 = _bondOcr_max(0, _bondOcr_floor(top + oy * height / oh));
        var sy1 = _bondOcr_min(img.height, _bondOcr_max(sy0 + 1, _bondOcr_floor(top + (oy + 1) * height / oh)));
        for (var ox = 0; ox < ow; ox++) {
            var sx0 = _bondOcr_max(0, _bondOcr_floor(left + ox * width / ow));
            var sx1 = _bondOcr_min(img.width, _bondOcr_max(sx0 + 1, _bondOcr_floor(left + (ox + 1) * width / ow)));
            var r = 0, g = 0, b = 0, n = 0;
            for (var y = sy0; y < sy1; y++) {
                for (var x = sx0; x < sx1; x++) {
                    var o = (y * img.width + x) * 4, a = d[o + 3] / 255;
                    r += d[o] * a + 255 * (1 - a);
                    g += d[o + 1] * a + 255 * (1 - a);
                    b += d[o + 2] * a + 255 * (1 - a);
                    n++;
                }
            }
            var k = (oy * ow + ox) * 3;
            n = n || 1;
            out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n;
        }
    }
    return out;
}

// 照合に使う画素（左上のピン・右下の武器アイコン・ランク帯を除く）。
var _bondOcr_MATCH_MASK = (function () {
    var idx = [];
    for (var y = 0; y < _bondOcr_MATCH_H; y++) {
        var fy = (y + 0.5) / _bondOcr_MATCH_H;
        if (fy >= 0.8) continue;
        for (var x = 0; x < _bondOcr_MATCH_W; x++) {
            var fx = (x + 0.5) / _bondOcr_MATCH_W;
            if (fx < 0.2 && fy < 0.2) continue;
            if (fx >= 0.78 && fy >= 0.64) continue;
            idx.push(y * _bondOcr_MATCH_W + x);
        }
    }
    return idx;
})();

/** 生徒画像（RGBA）を照合用に縮小する。 */
function _bondOcr_iconFeature(img) {
    return _bondOcr_resample(img, 0, 0, img.width, img.height,
        _bondOcr_MATCH_W, _bondOcr_MATCH_H);
}

/**
 * 照合用に縮めた画像どうしの平均二乗誤差。limit を渡すと、limit を超えるときは
 * Infinity を返す（足していく値は負にならないので、超えると分かった時点で打ち切る）。
 */
function _bondOcr_distance(a, b, limit) {
    var mask = _bondOcr_MATCH_MASK, sum = 0, norm = mask.length * 3;
    if (limit === undefined) limit = Infinity;
    for (var i = 0; i < mask.length; i++) {
        var k = mask[i] * 3;
        var dr = a[k] - b[k], dg = a[k + 1] - b[k + 1], db = a[k + 2] - b[k + 2];
        sum += dr * dr + dg * dg + db * db;
        if ((i & 31) === 31 && sum / norm > limit) return Infinity;
    }
    return sum / norm > limit ? Infinity : sum / norm;
}

/** カードの立ち絵の矩形。画像からはみ出すカードは null。 */
function _bondOcr_artRect(img, heart, unit) {
    var width = _bondOcr_ART_WIDTH * unit;
    var rect = {
        left: heart.x0 + _bondOcr_ART_LEFT * unit,
        top: heart.y0 + _bondOcr_ART_TOP * unit,
        width: width,
        height: width * _bondOcr_MATCH_H / _bondOcr_MATCH_W,
    };
    var tol = 0.02 * width;
    if (rect.left < -tol || rect.top < -tol
        || rect.left + rect.width > img.width + tol
        || rect.top + rect.height > img.height + tol) {
        return null;
    }
    return rect;
}

/**
 * 立ち絵に最も近い生徒画像。refs は [{id, label, feature}]。
 * 位置ずれに備えて少しずらした切り出しも試し、最小の距離を使う。
 * Returns {ref, second: 2 位の生徒画像, dist, ratio}（ratio は 2 位の距離 / 1 位の距離）。
 */
function _bondOcr_matchArt(img, rect, refs) {
    var step = 0.025 * rect.width, crops = [];
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            crops.push(_bondOcr_resample(img, rect.left + dx * step, rect.top + dy * step,
                rect.width, rect.height, _bondOcr_MATCH_W, _bondOcr_MATCH_H));
        }
    }
    var best = null, bestDist = Infinity, second = null, secondDist = Infinity;
    refs.forEach(function (ref) {
        // 2 位より遠いと分かった時点で打ち切る（1 位・2 位とその距離は打ち切らないときと同じ）
        var dist = Infinity;
        crops.forEach(function (c) {
            dist = _bondOcr_min(dist, _bondOcr_distance(c, ref.feature, _bondOcr_min(dist, secondDist)));
        });
        if (dist < bestDist) {
            second = best;
            secondDist = bestDist;
            bestDist = dist;
            best = ref;
        } else if (dist < secondDist) {
            second = ref;
            secondDist = dist;
        }
    });
    return { ref: best, second: second, dist: bestDist, ratio: secondDist / _bondOcr_max(bestDist, 1) };
}

/** 画素の白さ (0〜1)。ランク帯の暗い色が 0、数字の白が 1。 */
function _bondOcr_whiteness(d, o) {
    var v = (_bondOcr_min(d[o], d[o + 1], d[o + 2]) - 80) / 140;
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 数字の矩形 box を GLYPH_W x GLYPH_H にする（高さを揃え、横は中央寄せ）。
 * 各画素は対応する範囲の白さの平均 (0〜1)。
 */
function _bondOcr_glyph(img, box) {
    var gw = _bondOcr_GLYPH_W, gh = _bondOcr_GLYPH_H;
    var cw = box.x1 - box.x0 + 1, ch = box.y1 - box.y0 + 1;
    var w = _bondOcr_max(1, _bondOcr_min(gw, _bondOcr_round(cw * gh / ch)));
    var off = (gw - w) >> 1;
    var out = new Float32Array(gw * gh);
    for (var gy = 0; gy < gh; gy++) {
        var sy0 = box.y0 + _bondOcr_floor(gy * ch / gh);
        var sy1 = _bondOcr_max(sy0 + 1, box.y0 + _bondOcr_floor((gy + 1) * ch / gh));
        for (var gx = 0; gx < w; gx++) {
            var sx0 = box.x0 + _bondOcr_floor(gx * cw / w);
            var sx1 = _bondOcr_max(sx0 + 1, box.x0 + _bondOcr_floor((gx + 1) * cw / w));
            var sum = 0, n = 0;
            for (var y = sy0; y < sy1; y++) {
                for (var x = sx0; x < sx1; x++) {
                    sum += _bondOcr_whiteness(img.data, (y * img.width + x) * 4);
                    n++;
                }
            }
            out[gy * gw + off + gx] = sum / n;
        }
    }
    return out;
}

/** テンプレート rows を (dx, dy) ずらした 0/1（範囲外は 0）。 */
function _bondOcr_shifted(rows, dx, dy) {
    var gw = _bondOcr_GLYPH_W, gh = _bondOcr_GLYPH_H, out = new Uint8Array(gw * gh);
    for (var y = 0; y < gh; y++) {
        for (var x = 0; x < gw; x++) {
            var ty = y + dy, tx = x + dx;
            out[y * gw + x] = ty >= 0 && ty < gh && tx >= 0 && tx < gw && rows[ty][tx] === "#" ? 1 : 0;
        }
    }
    return out;
}

/** 数字ごとの、テンプレートを ±1 画素ずらした 0/1 の一覧（初回に作る）。 */
var _bondOcr_shiftedDigits = null;
function _bondOcr_digitVariants() {
    if (!_bondOcr_shiftedDigits) {
        _bondOcr_shiftedDigits = Object.keys(_bondOcr_DIGITS).map(function (digit) {
            var variants = [];
            for (var dy = -1; dy <= 1; dy++) {
                for (var dx = -1; dx <= 1; dx++) {
                    variants.push(_bondOcr_shifted(_bondOcr_DIGITS[digit], dx, dy));
                }
            }
            return { digit: digit, variants: variants };
        });
    }
    return _bondOcr_shiftedDigits;
}

/**
 * 数字をテンプレートと比べる。Returns {digit, diff, margin}。
 *
 * 1. 各数字のテンプレートを ±1 画素ずらした中で最も近いものとの差で上位 2 つを選ぶ
 *    （diff はその差の画素平均, 0〜1）。
 * 2. 上位 2 つのテンプレートが食い違う画素だけで比べ直して決める。5 と 6 の
 *    ように共通部分が多い数字は、全体の差だと切り出しのずれに埋もれるため。
 *    margin はその画素で白さがどちらに寄っているか (0〜1、0 は五分五分)。
 */
function _bondOcr_classifyGlyph(glyph) {
    var n = _bondOcr_GLYPH_W * _bondOcr_GLYPH_H;
    var ranked = _bondOcr_digitVariants().map(function (d) {
        var best = null, bestDiff = Infinity;
        d.variants.forEach(function (t) {
            var diff = 0;
            for (var i = 0; i < n; i++) diff += _bondOcr_abs(t[i] - glyph[i]);
            if (diff < bestDiff) { bestDiff = diff; best = t; }
        });
        return { digit: d.digit, diff: bestDiff, template: best };
    }).sort(function (a, b) { return a.diff - b.diff; });
    var a = ranked[0], b = ranked[1];
    var dA = 0, dB = 0, size = 0;
    for (var i = 0; i < n; i++) {
        if (a.template[i] === b.template[i]) continue;
        dA += _bondOcr_abs(a.template[i] - glyph[i]);
        dB += _bondOcr_abs(b.template[i] - glyph[i]);
        size++;
    }
    var win = dB < dA ? b : a;
    return {
        digit: win.digit,
        diff: win.diff / n,
        margin: size ? _bondOcr_abs(dA - dB) / size : 0,
    };
}

/**
 * 横に広すぎる（数字がつながった）矩形を、白い画素が最も少ない列で分ける。
 * mask は (mx, my) を左上とする幅 mw の白い画素の mask。
 */
function _bondOcr_splitWide(box, mask, mw, mx, my) {
    var cw = box.x1 - box.x0 + 1, ch = box.y1 - box.y0 + 1;
    if (cw <= 0.85 * ch) return [box];
    var cut = -1, least = Infinity;
    for (var x = box.x0 + _bondOcr_round(0.3 * cw); x <= box.x0 + _bondOcr_round(0.7 * cw); x++) {
        var on = 0;
        for (var y = box.y0; y <= box.y1; y++) on += mask[(y - my) * mw + x - mx];
        if (on < least) { least = on; cut = x; }
    }
    var left = { x0: box.x0, x1: cut - 1, y0: box.y0, y1: box.y1 };
    var right = { x0: cut + 1, x1: box.x1, y0: box.y0, y1: box.y1 };
    return _bondOcr_splitWide(left, mask, mw, mx, my)
        .concat(_bondOcr_splitWide(right, mask, mw, mx, my));
}

/** ハートの右にある数字の矩形（画像の座標、左から順）。 */
function _bondOcr_digitBoxes(img, heart, unit) {
    var x0 = heart.x1 + 1;
    var x1 = _bondOcr_min(img.width, _bondOcr_round(heart.x0 + 3.2 * unit));
    var y0 = _bondOcr_max(0, _bondOcr_round(heart.y0 - 0.4 * unit));
    var y1 = _bondOcr_min(img.height, _bondOcr_round(heart.y1 + 0.4 * unit));
    var mw = _bondOcr_max(0, x1 - x0), mh = _bondOcr_max(0, y1 - y0);
    var mask = new Uint8Array(mw * mh);
    for (var y = 0; y < mh; y++) {
        for (var x = 0; x < mw; x++) {
            mask[y * mw + x] = _bondOcr_whiteness(img.data, ((y + y0) * img.width + x + x0) * 4) > 0.5 ? 1 : 0;
        }
    }
    var hcy = (heart.y0 + heart.y1) / 2 - y0;
    var comps = _bondOcr_components(mask, mw, mh, _bondOcr_round(0.03 * unit * unit))
        .filter(function (c) {
            var ch = c.y1 - c.y0 + 1;
            return ch >= 0.55 * unit && ch <= 0.9 * unit
                && _bondOcr_abs((c.y0 + c.y1) / 2 - hcy) < 0.25 * unit;
        })
        .sort(function (a, b) { return a.x0 - b.x0; });
    // ハートの直後から続く数字だけ（間が空いたら終わり）。1 桁目がハートから
    // 離れているときは手前の数字を読み落としているので、読めなかったことにする。
    var boxes = [], prevRight = 0;
    for (var i = 0; i < comps.length; i++) {
        if (comps[i].x0 - prevRight > 0.6 * unit) break;
        boxes = boxes.concat(_bondOcr_splitWide(comps[i], mask, mw, 0, 0));
        prevRight = comps[i].x1;
    }
    return boxes.slice(0, 3).map(function (b) {
        return { x0: b.x0 + x0, x1: b.x1 + x0, y0: b.y0 + y0, y1: b.y1 + y0 };
    });
}

/**
 * 絆ランクの数字を読む。Returns {rank, uncertain}。読めなければ null。
 * どれかの数字がテンプレートと離れている、または 2 位の数字と紛らわしい
 * ときは uncertain。
 */
function _bondOcr_readRank(img, heart, unit) {
    var boxes = _bondOcr_digitBoxes(img, heart, unit);
    if (!boxes.length) return null;
    var text = "", uncertain = false;
    boxes.forEach(function (box) {
        var res = _bondOcr_classifyGlyph(_bondOcr_glyph(img, box));
        text += res.digit;
        if (res.diff > _bondOcr_MAX_GLYPH_DIFF || res.margin < _bondOcr_MIN_GLYPH_MARGIN) {
            uncertain = true;
        }
    });
    return { rank: parseInt(text, 10), uncertain: uncertain };
}

/* ------------------------------------------------------------------ */
/*  名前                                                               */
/* ------------------------------------------------------------------ */

/**
 * カードの下の名前の濃さ (0〜1) の mask {m, w, h}。名前が無ければ null。
 *
 * 一覧の下端ではフェードで文字が下ほど薄くなるので、行ごとに背景と最も濃い
 * 画素の差で正規化する。文字の上端（最初に濃さの差が大きい行）から全角
 * かっこの高さぶんだけを名前とみなし、その下の区切りの点線は含めない。
 * 黄色い下線を拾わないよう、明るさは RGB の最大値で測る。
 */
function _bondOcr_nameMask(img, heart, unit, art) {
    var x0 = _bondOcr_max(0, _bondOcr_round(art.left - 0.6 * unit));
    var x1 = _bondOcr_min(img.width, _bondOcr_round(art.left + art.width + 0.6 * unit));
    var y0 = _bondOcr_round(heart.y1 + 0.6 * unit);
    var y1 = _bondOcr_min(img.height, _bondOcr_round(heart.y1 + 2.4 * unit));
    var w = x1 - x0, h = y1 - y0, d = img.data;
    if (w <= 0 || h <= 0) return null;
    var rows = [], top = -1;
    for (var y = 0; y < h; y++) {
        var row = new Float32Array(w);
        for (var x = 0; x < w; x++) {
            var o = ((y + y0) * img.width + x + x0) * 4;
            row[x] = _bondOcr_max(d[o], d[o + 1], d[o + 2]);
        }
        var sorted = Array.prototype.slice.call(row).sort(function (a, b) { return a - b; });
        var bg = sorted[_bondOcr_floor(0.7 * w)];
        rows.push({ v: row, bg: bg, c: bg - sorted[_bondOcr_floor(0.01 * w)] });
        if (top < 0 && rows[y].c >= 40) top = y;
    }
    if (top < 0) return null;
    var m = new Float32Array(w * h);
    var bottom = _bondOcr_min(h, top + _bondOcr_round(1.08 * _bondOcr_PAREN_H * unit));
    for (var y = top; y < bottom; y++) {
        var r = rows[y];
        if (r.c < 8) continue;
        for (var x = 0; x < w; x++) {
            var v = ((r.bg - r.v[x]) / r.c - 0.25) / 0.5;
            m[y * w + x] = v < 0 ? 0 : v > 1 ? 1 : v;
        }
    }
    _bondOcr_eraseDashes(m, w, h, unit);
    return { m: m, w: w, h: h };
}

/** 区切りの点線（小さな横長の点が同じ高さに 6 個以上並んだもの）を mask から消す。 */
function _bondOcr_eraseDashes(m, w, h, unit) {
    var bin = new Uint8Array(w * h);
    for (var i = 0; i < w * h; i++) bin[i] = m[i] > 0.5 ? 1 : 0;
    var dots = _bondOcr_components(bin, w, h, 1).filter(function (c) {
        var cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
        return ch <= 0.08 * unit && cw <= 0.3 * unit && cw >= ch;
    });
    dots.forEach(function (a) {
        var cy = (a.y0 + a.y1) / 2;
        var same = dots.filter(function (b) { return _bondOcr_abs((b.y0 + b.y1) / 2 - cy) <= 0.04 * unit; });
        if (same.length < 6) return;
        for (var y = a.y0; y <= a.y1; y++) {
            for (var x = a.x0; x <= a.x1; x++) m[y * w + x] = 0;
        }
    });
}

/**
 * mask の中央の文字のまとまりの矩形。隣のカードの名前のはみ出しは除く
 * （全角かっこの前後の空きより広い間隔で区切る）。文字が無ければ null。
 */
function _bondOcr_textBox(g, gap) {
    var ink = new Uint8Array(g.w), runs = [], start = -1, last = -Infinity;
    for (var x = 0; x < g.w; x++) {
        for (var y = 0; y < g.h; y++) {
            if (g.m[y * g.w + x] > 0.5) { ink[x] = 1; break; }
        }
        if (!ink[x]) continue;
        if (start < 0 || x - last > gap) {
            if (start >= 0) runs.push([start, last]);
            start = x;
        }
        last = x;
    }
    if (start >= 0) runs.push([start, last]);
    if (!runs.length) return null;
    var c = g.w / 2, run = null, best = Infinity;
    runs.forEach(function (r) {
        var dist = r[0] <= c && c <= r[1] ? 0 : _bondOcr_min(_bondOcr_abs(r[0] - c), _bondOcr_abs(r[1] - c));
        if (dist < best) { best = dist; run = r; }
    });
    var y0 = g.h, y1 = -1;
    for (var y = 0; y < g.h; y++) {
        for (var x = run[0]; x <= run[1]; x++) {
            if (g.m[y * g.w + x] > 0.5) { y0 = _bondOcr_min(y0, y); y1 = _bondOcr_max(y1, y); }
        }
    }
    return { x0: run[0], x1: run[1], y0: y0, y1: y1 };
}

/** mask の (left, top, width, height) を ow x oh に縮め、3x3 でぼかした Float32Array。 */
function _bondOcr_nameFeature(g, left, top, width, height, ow, oh) {
    var a = new Float32Array(ow * oh), out = new Float32Array(ow * oh);
    for (var y = 0; y < oh; y++) {
        var sy0 = top + _bondOcr_floor(y * height / oh);
        var sy1 = _bondOcr_max(sy0 + 1, top + _bondOcr_floor((y + 1) * height / oh));
        for (var x = 0; x < ow; x++) {
            var sx0 = left + _bondOcr_floor(x * width / ow);
            var sx1 = _bondOcr_max(sx0 + 1, left + _bondOcr_floor((x + 1) * width / ow));
            var sum = 0, n = 0;
            for (var yy = sy0; yy < sy1; yy++) {
                for (var xx = sx0; xx < sx1; xx++) {
                    if (yy < g.h && xx < g.w) sum += g.m[yy * g.w + xx];
                    n++;
                }
            }
            a[y * ow + x] = sum / n;
        }
    }
    for (var y = 0; y < oh; y++) {
        for (var x = 0; x < ow; x++) {
            var sum = 0, n = 0;
            for (var dy = -1; dy <= 1; dy++) {
                for (var dx = -1; dx <= 1; dx++) {
                    var yy = y + dy, xx = x + dx;
                    if (yy >= 0 && yy < oh && xx >= 0 && xx < ow) { sum += a[yy * ow + xx]; n++; }
                }
            }
            out[y * ow + x] = sum / n;
        }
    }
    return { a: out, w: ow, h: oh };
}

/**
 * カードの名前の特徴 {a, w, h, maxed: ゲームが横に縮めた幅か}。
 * 名前が無い・フェードで見えない・切り出し範囲からはみ出しているときは null。
 */
function _bondOcr_readName(img, heart, unit, art) {
    var g = _bondOcr_nameMask(img, heart, unit, art);
    var box = g && _bondOcr_textBox(g, 0.9 * unit);
    if (!box || box.y1 - box.y0 + 1 < _bondOcr_MIN_NAME_H * unit
        || box.x0 <= 1 || box.x1 >= g.w - 2) {
        return null;
    }
    var k = _bondOcr_NAME_H / (_bondOcr_PAREN_H * unit);
    var bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
    var f = _bondOcr_nameFeature(g, box.x0, box.y0, bw, bh,
        _bondOcr_max(4, _bondOcr_round(bw * k)), _bondOcr_max(4, _bondOcr_round(bh * k)));
    f.maxed = bw >= _bondOcr_MAX_NAME_W * unit;
    return f;
}

/**
 * 描いた名前 {g: mask, box, parenH: 全角かっこの高さ} の、上端から oh 行ぶん
 * （カードの名前の見えている高さに合わせる）の特徴。
 */
function _bondOcr_renderedFeature(r, oh) {
    var k = _bondOcr_NAME_H / r.parenH, bw = r.box.x1 - r.box.x0 + 1;
    return _bondOcr_nameFeature(r.g, r.box.x0, r.box.y0, bw, oh / k,
        _bondOcr_max(4, _bondOcr_round(bw * k)), oh);
}

/**
 * 名前の特徴どうしの距離（列を伸縮して揃える DTW。フォントによる文字幅・
 * かっこの間隔の違いを吸収する）に、幅の比の罰を足したもの。
 * limit を渡すと、距離が limit を超えるときは Infinity を返す（超えると分かった時点で
 * 打ち切る。DTW の値は行を進めても減らないので、行の最小値に幅の罰を足したものは距離の下限）。
 */
function _bondOcr_nameDistance(p, q, limit) {
    var n = p.w, m = q.w, h = p.h;
    var ratio = _bondOcr_log(n / m);
    if (ratio < 0 && p.maxed) ratio = 0;
    var penalty = _bondOcr_NAME_WIDTH_W * _bondOcr_abs(ratio), norm = (n + m) * h;
    if (limit === undefined) limit = Infinity;
    if (penalty > limit) return Infinity;
    var prev = new Float64Array(m + 1).fill(Infinity), cur = new Float64Array(m + 1);
    var band = _bondOcr_max(3, _bondOcr_round(0.3 * _bondOcr_max(n, m)));
    prev[0] = 0;
    for (var i = 1; i <= n; i++) {
        cur.fill(Infinity);
        var jc = _bondOcr_round(i * m / n), low = Infinity;
        for (var j = _bondOcr_max(1, jc - band); j <= _bondOcr_min(m, jc + band); j++) {
            var d = 0;
            for (var y = 0; y < h; y++) d += _bondOcr_abs(p.a[y * n + i - 1] - q.a[y * m + j - 1]);
            cur[j] = d + _bondOcr_min(prev[j - 1], prev[j], cur[j - 1]);
            if (cur[j] < low) low = cur[j];
        }
        if (low / norm + penalty > limit) return Infinity;
        var t = prev; prev = cur; cur = t;
    }
    var dist = prev[m] / norm + penalty;
    return dist > limit ? Infinity : dist;
}

/**
 * 名前の距離 {衣装ID: 距離} と最小の衣装。names は [{id, label, rendered}]。
 * must（衣装 ID の配列）を渡すと、距離を求めるのは must と最小の衣装だけにして、
 * ほかの衣装は最小にならないと分かった時点で打ち切る（dist に入れない。
 * 1 コマの読み取りの大半がここなので）。最小の衣装は打ち切らないときと同じ。
 * 同じ高さの描いた名前の特徴は cache に作り置きする。
 */
function _bondOcr_nameDistances(name, names, cache, must) {
    var feats = cache[name.h];
    if (!feats) {
        feats = cache[name.h] = names.map(function (n) {
            return _bondOcr_renderedFeature(n.rendered, name.h);
        });
    }
    var dist = {}, best = -1, bestDist = Infinity;
    var measure = function (i, limit) {
        var d = _bondOcr_nameDistance(name, feats[i], limit);
        if (d === Infinity && limit !== Infinity) return;  // 打ち切った（最小ではない）
        dist[names[i].id] = d;
        // 同じ距離なら names の前の衣装（打ち切らないときと同じ）
        if (best < 0 || d < bestDist || (d === bestDist && i < best)) {
            best = i;
            bestDist = d;
        }
    };
    var first = must ? must.filter(function (id) { return id !== undefined && id !== null; }) : [];
    names.forEach(function (n, i) { if (first.indexOf(n.id) >= 0) measure(i, Infinity); });
    names.forEach(function (n, i) {
        if (first.indexOf(n.id) < 0) measure(i, must ? bestDist : Infinity);
    });
    return { dist: dist, best: names[best] || null };
}

/**
 * 立ち絵の照合結果 m と名前の距離 nd から衣装を決める。
 * Returns {id, label, uncertain, name: 食い違ったときの読み取った名前}。
 *   - 名前が立ち絵の 1 位と合う: 1 位。立ち絵で迷っても、名前が 2 位と
 *     区別できれば確実とする
 *   - 立ち絵で迷い、名前が 2 位と合う: 2 位
 *   - 名前が生徒画像の無い衣装と合う: その衣装（要確認）
 *   - それ以外: 立ち絵の 1 位のまま要確認（候補に無い衣装の取り違えなど）
 */
function _bondOcr_decide(m, artUncertain, nd) {
    var pick = { id: m.ref.id, label: m.ref.label, uncertain: artUncertain };
    if (!nd) return pick;
    var best = nd.dist[nd.best.id];
    var fits = function (ref) { return ref && nd.dist[ref.id] - best <= _bondOcr_NAME_TOL; };
    var apart = function (a, b) {
        return !b || nd.dist[b.id] - nd.dist[a.id] > _bondOcr_NAME_TOL;
    };
    if (fits(m.ref)) {
        pick.uncertain = artUncertain && !apart(m.ref, m.second);
    } else if (artUncertain && fits(m.second) && apart(m.second, m.ref)) {
        pick = { id: m.second.id, label: m.second.label, uncertain: false };
    } else if (!nd.best.hasIcon) {
        pick = { id: nd.best.id, label: nd.best.label, uncertain: true };
    } else {
        pick.uncertain = true;
        pick.name = nd.best.label;
    }
    return pick;
}

/**
 * スクリーンショット 1 枚を読む。refs は生徒画像 [{id, label, feature}]、
 * names は名前 [{id, label, hasIcon, rendered}]（空なら名前は使わない）。
 * Returns {cards: [{costume_id, label, rank, uncertain, name?, named?, rect: 立ち絵の矩形}],
 * partial: はみ出して読まなかったカード数}。name は名前が衣装と食い違ったときの最も近い名前、
 * named は名前まで読めて衣装と合ったカード（ランク帯も名前も画面に収まっている）。
 * cache は描いた名前の特徴の作り置き（_bondOcr_nameDistances。同じ大きさの画像を
 * 続けて読むときに渡すと速い）。
 */
function _bondOcr_readImage(img, refs, names, cache) {
    var steps = _bondOcr_readSteps(img, refs, names, cache), step;
    while (!(step = steps.next()).done) { /* カードを 1 枚ずつ読む */ }
    return step.value;
}

/**
 * _bondOcr_readImage と同じだが、カードを 1 枚読むごとにブラウザへ処理を返す
 * （1 枚の画像に数百 ms かかり、そのままだと読み取り中にページが固まる）。
 */
async function _bondOcr_readImageAsync(img, refs, names, cache) {
    var steps = _bondOcr_readSteps(img, refs, names, cache), step;
    while (!(step = steps.next()).done) await _bondOcr_yield();
    return step.value;
}

/** _bondOcr_readImage の本体。カードを 1 枚読むごとに yield し、結果を return する。 */
function* _bondOcr_readSteps(img, refs, names, cache) {
    var found = _bondOcr_findHearts(img), cards = [], partial = 0;
    cache = cache || {};
    for (var k = 0; k < found.hearts.length; k++) {
        yield;
        var heart = found.hearts[k];
        var rect = _bondOcr_artRect(img, heart, found.unit);
        if (!rect) { partial++; continue; }
        var m = _bondOcr_matchArt(img, rect, refs);
        var r = _bondOcr_readRank(img, heart, found.unit);
        if (!m.ref) continue;
        var name = names && names.length && _bondOcr_readName(img, heart, found.unit, rect);
        var pick = _bondOcr_decide(m,
            m.dist > _bondOcr_MAX_DIST || m.ratio < _bondOcr_MIN_RATIO,
            name ? _bondOcr_nameDistances(name, names, cache,
                [m.ref.id, m.second && m.second.id]) : null);
        var card = {
            costume_id: pick.id,
            label: pick.label,
            rank: r && r.rank >= 1 ? r.rank : null,
            uncertain: pick.uncertain || !r || r.uncertain,
            rect: rect,
        };
        if (pick.name) card.name = pick.name;
        else if (name) card.named = true;  // 名前まで写っていて衣装と合う
        cards.push(card);
    }
    return { cards: cards, partial: partial };
}

// _bondOcr_yield で使う MessageChannel（初めて使うときに作る）。
var _bondOcr_channel = null;

/**
 * ブラウザへ処理を返す（溜まった入力・描画を先に済ませてもらう）。setTimeout と
 * 違って待たされず、裏のタブでも遅くならない。DOM の無いところ（Node）では setTimeout。
 */
function _bondOcr_yield() {
    return new Promise(function (resolve) {
        if (typeof document === "undefined" || typeof MessageChannel === "undefined") {
            setTimeout(resolve, 0);
            return;
        }
        if (!_bondOcr_channel) {
            var channel = new MessageChannel(), queue = [];
            channel.port1.onmessage = function () { queue.shift()(); };
            _bondOcr_channel = { port: channel.port2, queue: queue };
        }
        _bondOcr_channel.queue.push(resolve);
        _bondOcr_channel.port.postMessage(null);
    });
}

/* ------------------------------------------------------------------ */
/*  画面録画（動画）                                                    */
/* ------------------------------------------------------------------ */

// 最初に読むコマの間隔（秒）。
var _bondOcr_VIDEO_STEP = 0.5;
// 読み漏れを埋めるとき、間隔がこれ未満になるまでは間のコマを読み足す（秒）。
var _bondOcr_VIDEO_MIN_DT = 1 / 30;
// 1 本の動画で読むコマ数の上限（これを超えたら読み足さない）。
var _bondOcr_VIDEO_MAX_FRAMES = 600;

/**
 * 動画のコマを選びながら、頭から順に読む。readAt(t) は時刻 t (秒) のコマを読み、
 * _bondOcr_readImage と同じ {cards} を返す。
 * VIDEO_STEP ごとに読み、そのたびに直前の区間を確かめる。名前まで写ったカード
 * (named) は全体が画面に収まっているので、隣り合うコマが named の衣装を 1 つでも
 * 共有していれば、その間のスクロール量は「カードの全体が写る範囲」以内で、間の
 * カードはどちらかのコマで全体が写っている。共有していなければ間のコマを読み足し、
 * 間隔を VIDEO_MIN_DT まで詰めても共有しない箇所（スクロールが速すぎる）は gaps に
 * 数える。onProgress(読んだコマ数, 読み終えた割合 0〜1) はコマを読むたびに呼ぶ
 * （割合は確かめ終えた時刻 / 動画の長さで、減らない）。
 * Returns {frames: 時刻順の [{t, cards}], gaps}。
 */
async function _bondOcr_scanVideo(duration, readAt, onProgress) {
    var frames = [], seen = {}, gaps = 0, done = 0;
    var add = async function (t) {
        var key = t.toFixed(4);
        if (seen[key]) return;
        seen[key] = true;
        var res = await readAt(t);
        var ids = {};
        res.cards.forEach(function (c) { if (c.named) ids[c.costume_id] = true; });
        frames.push({ t: t, cards: res.cards, ids: ids, named: Object.keys(ids).length > 0 });
        frames.sort(function (a, b) { return a.t - b.t; });
        if (onProgress) onProgress(frames.length, done);
    };
    // from 以降の、named の衣装を共有しない隣り合うコマの間を読み足す
    var fill = async function (from) {
        for (;;) {
            var todo = [], unresolved = 0, prev = -1;
            frames.forEach(function (f, i) {
                if (f.t < from || !f.named) return;
                var shared = prev >= 0 && Object.keys(f.ids).some(function (id) { return frames[prev].ids[id]; });
                if (prev >= 0 && !shared) {
                    // prev〜i の間で、読んだコマの間隔が最も広いところを読み足す
                    var at = prev;
                    for (var j = prev + 1; j < i; j++) {
                        if (frames[j + 1].t - frames[j].t > frames[at + 1].t - frames[at].t) at = j;
                    }
                    if (frames[at + 1].t - frames[at].t >= _bondOcr_VIDEO_MIN_DT) {
                        todo.push((frames[at].t + frames[at + 1].t) / 2);
                    } else {
                        unresolved++;
                    }
                }
                prev = i;
            });
            if (!todo.length) {
                gaps += unresolved;
                return;
            }
            if (frames.length + todo.length > _bondOcr_VIDEO_MAX_FRAMES) {
                gaps += unresolved + todo.length;
                return;
            }
            for (var k = 0; k < todo.length; k++) await add(todo[k]);
        }
    };
    var times = [];
    for (var t = 0; t < duration; t += _bondOcr_VIDEO_STEP) times.push(t);
    // 最後のコマ（一覧の最後まで送って止めたところ）
    var end = _bondOcr_max(0, duration - 0.05);
    if (end - times[times.length - 1] >= _bondOcr_VIDEO_MIN_DT) times.push(end);
    var from = 0;
    for (var k = 0; k < times.length; k++) {
        await add(times[k]);
        await fill(from);
        // 次は、ここまでで最後に named の衣装が写ったコマからの区間を確かめる
        for (var i = frames.length - 1; i >= 0; i--) {
            if (frames[i].named) {
                from = frames[i].t;
                break;
            }
        }
        done = k === times.length - 1 ? 1 : times[k] / duration;
    }
    if (onProgress) onProgress(frames.length, 1);
    return {
        frames: frames.map(function (f) { return { t: f.t, cards: f.cards }; }),
        gaps: gaps,
    };
}

// コマ間で同じカードとみなす位置のずれ（立ち絵の幅・高さ比）。
var _bondOcr_TRACK_TOL = 0.1;

/**
 * 隣り合うコマ a → b のスクロール量（立ち絵の上端の y の差）。両方のコマで
 * 名前まで写った衣装の位置の差の中央値。共通の衣装が無ければ null。
 */
function _bondOcr_videoShift(a, b) {
    var pos = {}, diffs = [];
    a.cards.forEach(function (c) { if (c.named) pos[c.costume_id] = c.rect; });
    b.cards.forEach(function (c) {
        var r = c.named && pos[c.costume_id];
        if (r && _bondOcr_abs(r.left - c.rect.left) <= _bondOcr_TRACK_TOL * r.width) {
            diffs.push(c.rect.top - r.top);
        }
    });
    if (!diffs.length) return null;
    diffs.sort(function (x, y) { return x - y; });
    return diffs[_bondOcr_floor(diffs.length / 2)];
}

/**
 * 各コマのカードを、隣のコマの同じカード（同じ列で、スクロール量だけ動いた位置）と
 * つなぎ、カードごとの読み取りの列にする。Returns [[card, ...], ...]。
 */
function _bondOcr_videoTracks(frames) {
    var tracks = [], prev = null;
    frames.forEach(function (f) {
        var shift = prev && _bondOcr_videoShift(prev.frame, f);
        var cur = f.cards.map(function (c) {
            var track = null;
            if (shift !== null && prev) {
                prev.items.forEach(function (p) {
                    if (_bondOcr_abs(p.card.rect.left - c.rect.left) <= _bondOcr_TRACK_TOL * c.rect.width
                        && _bondOcr_abs(p.card.rect.top + shift - c.rect.top) <= _bondOcr_TRACK_TOL * c.rect.height) {
                        track = p.track;
                    }
                });
            }
            if (!track) {
                track = [];
                tracks.push(track);
            }
            track.push(c);
            return { card: c, track: track };
        });
        prev = { frame: f, items: cur };
    });
    return tracks;
}

/**
 * 動画の各コマの読み取りをカードごと・衣装ごとにまとめ、サーバーへ送るカードにする
 * （merge_ocr_cards が衣装ごとに 1 つにまとめる）。スクロールの途中のコマでは
 * 一覧の端で切れたカードを読み誤る（上端: 立ち絵が隠れて別の衣装と取り違える。
 * 名前が似ていると名前でも見分けられない。下端: 数字が欠ける）ので、
 * カードごと (_bondOcr_videoTracks) に確かな読み取りだけを使う。
 *   1. 名前まで写って衣装と合った読み取り (named) があれば、そのうち最も下に
 *      写ったもの（名前まで写るので下端は切れておらず、下ほど立ち絵の上も切れて
 *      いない）の衣装とし、その衣装の named の読み取りを使う
 *   2. 無ければ、名前が食い違った読み取りが名前の読めなかった読み取りより多い
 *      カード（候補に無い衣装の取り違え）は、2 コマ以上で食い違い、食い違った名前の
 *      衣装が動画の中で named で読めていない（一覧の端で切れたカードの取り違え
 *      ではない）ときだけ、食い違った読み取りを使う
 *   3. それ以外（一覧の下端のフェードで名前が消える最後の行など）は、上下の
 *      位置の真ん中の半分の読み取り（一覧の上端・下端で切れていない）で最も
 *      多い衣装とし、その読み取りを使う
 * 衣装ごとに、確実に読めた値があれば要確認の値は使わない。同じ値は 1 枚にまとめ、
 * 多く読めた値から並べる（merge_ocr_cards は確実な値の先頭を使い、値が
 * 食い違えば要確認にする）。
 * Returns [{costume_id, label, rank, uncertain, name?, key}]。key は値ごとの印
 * （切り抜きを値ごとに 1 枚見せる。_bondOcr_videoKey）。
 */
function _bondOcr_mergeVideo(frames) {
    var namedLabels = {}, byId = {}, order = [];
    frames.forEach(function (f) {
        f.cards.forEach(function (c) { if (c.named) namedLabels[c.label] = true; });
    });
    _bondOcr_videoTracks(frames).forEach(function (track) {
        var pool = track.filter(function (c) { return c.named; });
        var mismatch = track.filter(function (c) { return c.name; });
        if (pool.length) {
            var best = pool.reduce(function (a, b) { return b.rect.top > a.rect.top ? b : a; });
            pool = pool.filter(function (c) { return c.costume_id === best.costume_id; });
        } else if (2 * mismatch.length > track.length) {
            pool = mismatch.filter(function (c) { return !namedLabels[c.name]; });
            if (pool.length < 2) return;
        } else {
            var sorted = track.filter(function (c) { return !c.name; })
                .sort(function (a, b) { return a.rect.top - b.rect.top; });
            var middle = sorted.slice(_bondOcr_floor(sorted.length / 4), _bondOcr_ceil(sorted.length * 3 / 4));
            var count = {}, top = null;
            middle.forEach(function (c) {
                count[c.costume_id] = (count[c.costume_id] || 0) + 1;
                if (top === null || count[c.costume_id] > count[top]) top = c.costume_id;
            });
            pool = middle.filter(function (c) { return c.costume_id === top; });
        }
        pool.forEach(function (c) {
            if (!byId[c.costume_id]) {
                byId[c.costume_id] = [];
                order.push(c.costume_id);
            }
            byId[c.costume_id].push(c);
        });
    });
    var cards = [];
    order.forEach(function (id) {
        var pool = byId[id];
        var certain = pool.filter(function (c) { return !c.uncertain; });
        var groups = {}, keys = [];
        (certain.length ? certain : pool).forEach(function (c) {
            var key = _bondOcr_videoKey(c);
            if (!groups[key]) {
                groups[key] = { card: c, n: 0 };
                keys.push(key);
            }
            groups[key].n++;
        });
        keys.sort(function (a, b) { return groups[b].n - groups[a].n; });
        keys.forEach(function (key) {
            var c = groups[key].card;
            var card = { costume_id: c.costume_id, label: c.label, rank: c.rank, uncertain: c.uncertain, key: key };
            if (c.name) card.name = c.name;
            cards.push(card);
        });
    });
    return cards;
}

/** 動画のカードの値ごとの印（衣装・絆ランク・要確認・食い違った名前）。 */
function _bondOcr_videoKey(c) {
    return [c.costume_id, c.rank, c.uncertain ? 1 : 0, c.name || ""].join("|");
}

/* ------------------------------------------------------------------ */
/*  進み具合と残り時間の見込み                                          */
/* ------------------------------------------------------------------ */

// 動画で読み足すコマ数の見込み（読み始めの残り時間の予想に使う。VIDEO_STEP ごとに
// 読むコマに加えて読む。一覧をひと通りスクロールした見本の画面録画では、20.5 秒で
// 50 コマ、3 倍速で 64 コマ、半分の速さで 20 コマ）。
var _bondOcr_VIDEO_EXTRA_READS = 45;
// 動画をこの割合まで読むあいだは、見込みとその動画の実際のペースを混ぜる。
var _bondOcr_PACE_WARMUP = 0.2;
// 実際のペースは、動画の長さのこの割合（少なくとも PACE_MIN_SEC 秒）の直近の区間で測る
// （止まっている所は読み足しが無く速いので、全体の平均では先を少なく見積もる）。
var _bondOcr_PACE_SPAN = 0.25;
var _bondOcr_PACE_MIN_SEC = 2;

/**
 * 残りに読むコマ数の見込み。jobs は読む順の [{video, finished?, duration?, reads?, done?,
 * history?}]（画像は 1 コマ。動画の reads はその動画で読んだコマ数、done は読み終えた
 * 割合、history は読み進めた記録 [[done, reads], ...]）。動画のコマ数は
 * 長さ / VIDEO_STEP + VIDEO_EXTRA_READS から始め、読み進めたら直近の区間の
 * 実際のペース（1 秒あたりのコマ数）に寄せる（スクロールの速さでコマ数が変わる）。
 */
function _bondOcr_remainingReads(jobs) {
    return jobs.reduce(function (sum, j) {
        if (j.finished) return sum;
        if (!j.video) return sum + 1;
        var reads = j.reads || 0, done = j.done || 0;
        var pace = 1 / _bondOcr_VIDEO_STEP + _bondOcr_VIDEO_EXTRA_READS / j.duration;
        var history = j.history || [];
        if (done > 0 && history.length) {
            var span = _bondOcr_max(_bondOcr_PACE_SPAN, _bondOcr_PACE_MIN_SEC / j.duration);
            var since = history[0];
            for (var i = history.length - 1; i >= 0; i--) {
                if (history[i][0] <= done - span) {
                    since = history[i];
                    break;
                }
            }
            if (done > since[0]) {
                var w = _bondOcr_min(1, done / _bondOcr_PACE_WARMUP);
                var recent = (reads - since[1]) / ((done - since[0]) * j.duration);
                pace = w * recent + (1 - w) * pace;
            }
        }
        return sum + pace * j.duration * (1 - done);
    }, 0);
}

/**
 * 進み具合。reads はここまでに読んだコマ数、elapsed は読み始めてからの時間 (ms)。
 * Returns {fraction: 0〜1, seconds: 残り時間の見込み (秒)。読み始めは null}。
 */
function _bondOcr_progressInfo(jobs, reads, elapsed) {
    var remaining = _bondOcr_remainingReads(jobs);
    return {
        fraction: reads + remaining > 0 ? reads / (reads + remaining) : 0,
        seconds: reads >= 3 && elapsed >= 1500 ? elapsed / reads * remaining / 1000 : null,
    };
}

/** 残り時間の表示（細かく変わらないよう 5 秒・10 秒単位に丸める）。 */
function _bondOcr_formatEta(seconds) {
    if (seconds === null || !isFinite(seconds)) return "残り時間を計算中";
    if (seconds < 10) return "まもなく完了";
    var s5 = _bondOcr_ceil(seconds / 5) * 5;
    if (s5 < 60) return "残り約 " + s5 + " 秒";
    var m = _bondOcr_floor(seconds / 60), s = _bondOcr_round((seconds - m * 60) / 10) * 10;
    if (s === 60) {
        m++;
        s = 0;
    }
    return "残り約 " + m + " 分" + (s ? " " + s + " 秒" : "");
}

/**
 * 読み取り中の表示（bm-ocr-status の children。Dash の部品の JSON）。
 * text の下に進み具合のバー（fraction: 0〜1）を出す。
 */
function _bondOcr_progressView(text, fraction) {
    var pct = isFinite(fraction) ? _bondOcr_round(_bondOcr_max(0, _bondOcr_min(1, fraction)) * 100) : 0;
    var div = function (props) {
        return { type: "Div", namespace: "dash_html_components", props: props };
    };
    return [
        { type: "Span", namespace: "dash_html_components", props: { children: text } },
        div({
            className: "bm-ocr-progress",
            role: "progressbar",
            "aria-valuemin": 0,
            "aria-valuemax": 100,
            "aria-valuenow": pct,
            "aria-label": "読み取りの進み具合",
            children: div({ className: "bm-ocr-progress-bar", style: { width: pct + "%" } }),
        }),
    ];
}

/* ------------------------------------------------------------------ */
/*  ブラウザ（画像の読み込み）                                          */
/* ------------------------------------------------------------------ */

function _bondOcr_loadImage(src) {
    return new Promise(function (resolve, reject) {
        var im = new Image();
        im.onload = function () { resolve(im); };
        im.onerror = function () { reject(new Error("load failed: " + src)); };
        im.src = src;
    });
}

function _bondOcr_imageData(im) {
    var canvas = document.createElement("canvas");
    canvas.width = im.naturalWidth;
    canvas.height = im.naturalHeight;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(im, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// 確認表に出すカードの切り抜きの高さ (px)。表示はその半分（高解像度の画面向け）。
var _bondOcr_CROP_H = 280;

/**
 * カードの切り抜き（JPEG の data URL）。立ち絵の矩形はランク帯の数字まで含む。
 */
function _bondOcr_cropCard(im, rect) {
    var canvas = document.createElement("canvas");
    canvas.height = _bondOcr_CROP_H;
    canvas.width = _bondOcr_round(_bondOcr_CROP_H * rect.width / rect.height);
    canvas.getContext("2d").drawImage(im, rect.left, rect.top, rect.width, rect.height,
        0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
}

// 名前を描くフォント（端末に入っている日本語フォント）。
var _bondOcr_NAME_FONT = '500 40px "Hiragino Sans", "Hiragino Kaku Gothic ProN", '
    + '"Yu Gothic", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", sans-serif';

/** text を描いた濃さの mask と文字の矩形 {g, box}。 */
function _bondOcr_renderText(text) {
    var canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 80;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000";
    ctx.font = _bondOcr_NAME_FONT;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 4, canvas.height / 2);
    var d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    var g = { m: new Float32Array(canvas.width * canvas.height), w: canvas.width, h: canvas.height };
    for (var i = 0; i < g.m.length; i++) g.m[i] = 1 - d[i * 4] / 255;
    return { g: g, box: _bondOcr_textBox(g, Infinity) };
}

// 照合用データ（ページ内で 1 回だけ作る）。
var _bondOcr_refsPromise = null;

/**
 * refs: [[costume_id, 表示名, 生徒画像の URL（無ければ null）], ...]（bm-ocr-refs）。
 * Returns {icons: 生徒画像 [{id, label, feature}], names: 名前 [{id, label, hasIcon, rendered}]}。
 * 画像を読み込めなかった衣装は名前だけで照合する。
 */
function _bondOcr_loadRefs(refs) {
    if (!refs.length) return Promise.resolve({ icons: [], names: [] });  // 一覧の描画前（作り置きしない）
    if (!_bondOcr_refsPromise) {
        _bondOcr_refsPromise = Promise.all(refs.map(function (r) {
            if (!r[2]) return null;
            return _bondOcr_loadImage(r[2])
                .then(function (im) {
                    return { id: r[0], label: r[1], feature: _bondOcr_iconFeature(_bondOcr_imageData(im)) };
                }, function () { return null; });
        })).then(async function (icons) {
            var parenH = _bondOcr_renderText("（").box;
            parenH = parenH.y1 - parenH.y0 + 1;
            var names = [];
            for (var i = 0; i < refs.length; i++) {
                // 全衣装を描くと 100 ms を超えるので、途中でブラウザへ処理を返す
                if (i % 20 === 19) await _bondOcr_yield();
                var rendered = _bondOcr_renderText(refs[i][1]);
                if (!rendered.box) continue;
                rendered.parenH = parenH;
                names.push({ id: refs[i][0], label: refs[i][1], hasIcon: !!icons[i], rendered: rendered });
            }
            return { icons: icons.filter(Boolean), names: names };
        });
    }
    return _bondOcr_refsPromise;
}

// 動画のコマはこの大きさ（長い辺, px）まで縮めて読む（4K の画面録画も速く読める。
// 見本の 1600x900 のスクリーンショットでも読み誤りは無い）。
var _bondOcr_VIDEO_MAX_SIDE = 1920;
// 動画の読み込み・コマの移動を待つ上限 (ms)。
var _bondOcr_VIDEO_TIMEOUT = 20000;

/** 再生できない動画（形式に対応していないブラウザ）の印を付けたエラー。 */
function _bondOcr_unsupported() {
    var e = new Error("unsupported video");
    e.unsupported = true;
    return e;
}

/** target の event を待つ（ms を過ぎたら reject）。 */
function _bondOcr_once(target, event, ms) {
    return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { finish(); reject(new Error("timeout: " + event)); }, ms);
        var onError = function () { finish(); reject(_bondOcr_unsupported()); };
        var onEvent = function () { finish(); resolve(); };
        function finish() {
            clearTimeout(timer);
            target.removeEventListener(event, onEvent);
            target.removeEventListener("error", onError);
        }
        target.addEventListener(event, onEvent);
        target.addEventListener("error", onError);
    });
}

/** 動画を時刻 t (秒) のコマへ移す。 */
async function _bondOcr_seek(v, t) {
    if (_bondOcr_abs(v.currentTime - t) < 1e-6) return;
    var seeked = _bondOcr_once(v, "seeked", _bondOcr_VIDEO_TIMEOUT);
    v.currentTime = t;
    await seeked;
}

/** 動画を開く。映像を読めない（音声だけ読める）形式も unsupported にする。 */
async function _bondOcr_openVideo(src) {
    var v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    var loaded = _bondOcr_once(v, "loadeddata", _bondOcr_VIDEO_TIMEOUT);
    v.src = src;
    await loaded;
    if (!v.videoWidth || !v.videoHeight) throw _bondOcr_unsupported();
    if (!isFinite(v.duration)) {
        // 長さが入っていない動画（MediaRecorder の WebM など）は末尾へ送ると分かる
        await _bondOcr_seek(v, 1e9);
    }
    if (!isFinite(v.duration) || v.duration <= 0) throw _bondOcr_unsupported();
    return v;
}

/** 開いた動画を手放す（デコーダーを空ける）。 */
function _bondOcr_closeVideo(v) {
    v.removeAttribute("src");
    v.load();
}

/** 動画の長さ (秒)。読み取りの前に、残り時間の見込みのために調べる。 */
async function _bondOcr_videoDuration(src) {
    var v = await _bondOcr_openVideo(src);
    var duration = v.duration;  // 閉じると NaN になる
    _bondOcr_closeVideo(v);
    return duration;
}

/**
 * 画面録画の動画を読む（_bondOcr_scanVideo でコマを選び、_bondOcr_mergeVideo で
 * まとめる）。onProgress(読んだコマ数, 読み終えた割合) は進み具合の表示用。
 * Returns {cards, crops: {key: 切り抜きの data URL}, gaps}（cards は _bondOcr_mergeVideo）。
 * 切り抜きは値 (key) ごとに、カード全体が最もよく写ったコマのもの（名前が読めた
 * カードは最も下、読めなかったカードは最も上。_bondOcr_mergeVideo と同じ考え方）。
 */
async function _bondOcr_readVideo(src, refData, onProgress) {
    var v = await _bondOcr_openVideo(src);
    var scale = _bondOcr_min(1, _bondOcr_VIDEO_MAX_SIDE / _bondOcr_max(v.videoWidth, v.videoHeight));
    var canvas = document.createElement("canvas");
    canvas.width = _bondOcr_round(v.videoWidth * scale);
    canvas.height = _bondOcr_round(v.videoHeight * scale);
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    var crops = {}, cache = {};
    var readAt = async function (t) {
        await _bondOcr_seek(v, t);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        var res = await _bondOcr_readImageAsync(ctx.getImageData(0, 0, canvas.width, canvas.height),
            refData.icons, refData.names, cache);
        res.cards.forEach(function (c) {
            var key = _bondOcr_videoKey(c);
            var score = c.named || c.name ? c.rect.top : -c.rect.top;
            if (!crops[key] || score > crops[key].score + _bondOcr_TRACK_TOL * c.rect.height) {
                crops[key] = { score: score, src: _bondOcr_cropCard(canvas, c.rect) };
            }
        });
        return res;
    };
    try {
        var scan = await _bondOcr_scanVideo(v.duration, readAt, onProgress);
        var cards = _bondOcr_mergeVideo(scan.frames), used = {};
        cards.forEach(function (c) { if (crops[c.key]) used[c.key] = crops[c.key].src; });
        return { cards: cards, crops: used, gaps: scan.gaps };
    } finally {
        _bondOcr_closeVideo(v);
    }
}

/**
 * 読み取りの進み具合を bm-ocr-status に出す（バーと残り時間の見込み）。jobs は読む順の
 * [{video, duration?}]（_bondOcr_remainingReads の形。読みながら書き足す）。
 * Returns {image(i, n): 画像を読み終えた, video(job, i, n, reads, done): 動画のコマを読んだ}
 * （i, n は何枚目・何本目 / 全部の数）。残り時間は表示が跳ねないようならす。
 */
function _bondOcr_progressReporter(jobs, show) {
    var start = Date.now(), last = start, reads = 0, eta = null;
    var update = function (text) {
        var now = Date.now(), info = _bondOcr_progressInfo(jobs, reads, now - start);
        if (info.seconds !== null && isFinite(info.seconds)) {
            eta = eta === null ? info.seconds
                : 0.7 * _bondOcr_max(0, eta - (now - last) / 1000) + 0.3 * info.seconds;
        }
        last = now;
        show(text + "（" + _bondOcr_formatEta(eta) + "）", info.fraction);
    };
    return {
        image: function (i, n) {
            reads++;
            update("画像を読み取り中... " + i + " / " + n + " 枚");
        },
        video: function (job, i, n, videoReads, done) {
            reads += videoReads - (job.reads || 0);
            job.reads = videoReads;
            if (done !== job.done) (job.history = job.history || [[0, 0]]).push([done, videoReads]);
            job.done = done;
            update("動画を読み取り中..." + (n > 1 ? " " + i + " / " + n + " 本" : ""));
        },
    };
}

/* ------------------------------------------------------------------ */
/*  Dash clientside_callback 登録                                      */
/* ------------------------------------------------------------------ */

window.dash_clientside = window.dash_clientside || {};
window.dash_clientside.bond_ocr = {
    /**
     * dcc.Upload の contents（data URL のリスト。画像と画面録画の動画）を読み、
     * bm-ocr-result に {cards, images, failed, partial, videos, video_unsupported,
     * video_failed, gaps, error?} を返す（failed・partial は画像、video_* は動画の本数、
     * gaps は動画で読み飛ばした可能性のある箇所の数）。読み終えたら contents を
     * 空にする（同じ画像を選び直しても読み直せるように）。読み取り中は bm-ocr-status に
     * 進み具合のバーと残り時間の見込みを出す（結果は bm_ocr_preview が書き換える）。
     *
     * カードの切り抜きは bm-ocr-crops に {衣装ID: {ok: [data URL, ...], mismatch: [...]}}
     * （mismatch は名前が衣装と食い違ったカード）で入れる。bm-ocr-result は
     * サーバーのコールバックへ送られるので、画像は入れない。
     */
    read: async function (contents, refs) {
        var dc = window.dash_clientside;
        if (!contents || !contents.length) return dc.no_update;
        var show = function (text, fraction) {
            dc.set_props("bm-ocr-status", { children: _bondOcr_progressView(text, fraction) });
        };
        show("読み取りの準備中...", 0);
        var result = {
            cards: [], images: 0, failed: 0, partial: 0,
            videos: 0, video_unsupported: 0, video_failed: 0, gaps: 0,
        };
        var crops = {}, urls = [], cache = {};
        var addCrop = function (c, src) {
            var cc = crops[c.costume_id] = crops[c.costume_id] || { ok: [], mismatch: [] };
            cc[c.name ? "mismatch" : "ok"].push(src);
        };
        try {
            var refData = await _bondOcr_loadRefs(refs || []);
            // 読む順の一覧。動画は先に開いて長さを調べる（残り時間の見込みに使う。
            // 再生できない形式もここで分かる）
            var jobs = [];
            for (var i = 0; i < contents.length; i++) {
                if (!/^data:video\//.test(contents[i])) {
                    result.images++;
                    jobs.push({ video: false, src: contents[i] });
                    continue;
                }
                result.videos++;
                try {
                    var url = URL.createObjectURL(await (await fetch(contents[i])).blob());
                    urls.push(url);
                    jobs.push({ video: true, src: url, duration: await _bondOcr_videoDuration(url) });
                } catch (e) {
                    result[e.unsupported ? "video_unsupported" : "video_failed"]++;
                }
            }
            var nVideos = jobs.filter(function (j) { return j.video; }).length;
            var nImages = jobs.length - nVideos, iImage = 0, iVideo = 0;
            var progress = _bondOcr_progressReporter(jobs, show);
            for (var k = 0; k < jobs.length; k++) {
                var job = jobs[k];
                if (job.video) {
                    iVideo++;
                    try {
                        var vr = await _bondOcr_readVideo(job.src, refData, function (reads, done) {
                            progress.video(job, iVideo, nVideos, reads, done);
                        });
                        if (!vr.cards.length) result.video_failed++;
                        result.gaps += vr.gaps;
                        vr.cards.forEach(function (c) {
                            if (vr.crops[c.key]) addCrop(c, vr.crops[c.key]);
                            delete c.key;
                        });
                        result.cards = result.cards.concat(vr.cards);
                    } catch (e) {
                        result[e.unsupported ? "video_unsupported" : "video_failed"]++;
                    }
                    job.finished = true;
                    continue;
                }
                iImage++;
                try {
                    var im = await _bondOcr_loadImage(job.src);
                    var res = await _bondOcr_readImageAsync(_bondOcr_imageData(im),
                        refData.icons, refData.names, cache);
                    if (!res.cards.length) result.failed++;
                    result.partial += res.partial;
                    res.cards.forEach(function (c) {
                        addCrop(c, _bondOcr_cropCard(im, c.rect));
                        delete c.rect;
                        delete c.named;
                    });
                    result.cards = result.cards.concat(res.cards);
                } catch (e) {
                    result.failed++;
                }
                job.finished = true;
                progress.image(iImage, nImages);
            }
        } catch (e) {
            result.error = true;
        } finally {
            urls.forEach(function (u) { URL.revokeObjectURL(u); });
            dc.set_props("bm-ocr-upload", { contents: null });
        }
        dc.set_props("bm-ocr-crops", { data: crops });
        return result;
    },

    /**
     * 確認表の衣装の行に、その衣装と判定したカードの切り抜きを並べる
     * （スクロールの重なりで複数回読んだ衣装は複数枚）。名前が合うカードが
     * あれば、名前が食い違ったカードは出さない（merge_ocr_cards と同じ）。
     */
    crops: function (id, crops) {
        var cc = (crops || {})[id.costume] || { ok: [], mismatch: [] };
        return (cc.ok.length ? cc.ok : cc.mismatch).map(function (src) {
            return {
                type: "Img",
                namespace: "dash_html_components",
                props: { src: src, alt: "読み取ったカード", className: "bm-ocr-crop" },
            };
        });
    },
};

if (typeof module !== "undefined") {
    module.exports = {
        readImage: _bondOcr_readImage,
        iconFeature: _bondOcr_iconFeature,
        findHearts: _bondOcr_findHearts,
        digitBoxes: _bondOcr_digitBoxes,
        glyph: _bondOcr_glyph,
        classifyGlyph: _bondOcr_classifyGlyph,
        matchArt: _bondOcr_matchArt,
        artRect: _bondOcr_artRect,
        readName: _bondOcr_readName,
        nameDistance: _bondOcr_nameDistance,
        nameDistances: _bondOcr_nameDistances,
        distance: _bondOcr_distance,
        decide: _bondOcr_decide,
        scanVideo: _bondOcr_scanVideo,
        mergeVideo: _bondOcr_mergeVideo,
        videoTracks: _bondOcr_videoTracks,
        remainingReads: _bondOcr_remainingReads,
        progressInfo: _bondOcr_progressInfo,
        formatEta: _bondOcr_formatEta,
        progressView: _bondOcr_progressView,
        DIGITS: _bondOcr_DIGITS,
    };
}
