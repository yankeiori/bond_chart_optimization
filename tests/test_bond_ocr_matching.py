"""絆ランクの読み取り（assets/bond_ocr.js）の照合の打ち切りが、結果を変えないこと。

1 コマの読み取りの大半は名前の照合（全衣装との DTW）と立ち絵の照合なので、最小
（立ち絵は 2 位）にならないと分かった時点で打ち切っている。乱数の特徴で、打ち切らない
ときと同じ結果になるかを Node で確かめる（Node が無ければ飛ばす）。
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

OCR_JS = Path(__file__).resolve().parents[1] / "assets" / "bond_ocr.js"

_HARNESS = r"""
global.window = {};
const ocr = require(process.argv[1]);
let seed = 12345;
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const feature = (w, h, base) => {
    const a = new Float32Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = base ? Math.min(1, Math.max(0, base[i % base.length] + (rand() - 0.5) * 0.1)) : rand();
    return { a, w, h };
};
const out = { names: [], limits: [] };
// 名前: 読んだ名前に似た衣装（幅違い・ノイズ違い）と無関係な衣装を混ぜる
for (let trial = 0; trial < 40; trial++) {
    const h = 16, w = 40 + Math.floor(rand() * 100);
    const name = feature(w, h);
    name.maxed = trial % 5 === 0;
    const names = [], feats = [];
    for (let i = 0; i < 120; i++) {
        const fw = Math.max(8, w + Math.floor((rand() - 0.5) * 60));
        const similar = i % 17 === trial % 17;
        names.push({ id: 1000 + i, label: "c" + i, hasIcon: true });
        feats.push(similar ? feature(fw, h, name.a) : feature(fw, h));
    }
    const must = [1000 + Math.floor(rand() * 120), trial % 3 ? 1000 + Math.floor(rand() * 120) : null];
    const full = ocr.nameDistances(name, names, { [h]: feats });
    const pruned = ocr.nameDistances(name, names, { [h]: feats }, must);
    out.names.push({
        best: [full.best.id, pruned.best.id],
        must: must.filter((id) => id !== null).map((id) => [full.dist[id], pruned.dist[id]]),
        bestDist: [full.dist[full.best.id], pruned.dist[pruned.best.id]],
        measured: Object.keys(pruned.dist).length,
    });
}
// limit 付きの距離: limit 以下なら同じ値、超えれば Infinity
for (let trial = 0; trial < 30; trial++) {
    const p = feature(30 + trial, 16), q = feature(40, 16);
    const exact = ocr.nameDistance(p, q);
    const a = new Float32Array(32 * 36 * 3).map(() => rand() * 255);
    const b = new Float32Array(32 * 36 * 3).map(() => rand() * 255);
    const d = ocr.distance(a, b);
    out.limits.push({
        name: [exact, ocr.nameDistance(p, q, exact), ocr.nameDistance(p, q, exact * 0.999)],
        art: [d, ocr.distance(a, b, d), ocr.distance(a, b, d * 0.999)],
    });
}
console.log(JSON.stringify(out, (k, v) => (v === Infinity ? "Infinity" : v)));
"""


@pytest.fixture(scope="module")
def results():
    if shutil.which("node") is None:
        pytest.skip("node が無い")
    run = subprocess.run(
        ["node", "-e", _HARNESS, str(OCR_JS)],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    return json.loads(run.stdout)


def test_pruned_name_distances_pick_the_same_best(results):
    for r in results["names"]:
        assert r["best"][0] == r["best"][1]
        assert r["bestDist"][0] == r["bestDist"][1]
        for full, pruned in r["must"]:  # 立ち絵の 1 位・2 位の距離は必ず求める
            assert full == pruned
    # 打ち切りが実際に効いている（多くの衣装は距離を求めない）
    measured = sum(r["measured"] for r in results["names"])
    assert measured < 0.5 * 120 * len(results["names"])


def test_distance_limit(results):
    for r in results["limits"]:
        for exact, at_limit, below in (r["name"], r["art"]):
            assert at_limit == exact
            assert below == "Infinity"


def test_no_math_calls_in_ocr():
    """Math.xxx は使わず、取っておいた関数を使う（Dash の polyfill で 10 倍ほど遅い）。"""
    for i, line in enumerate(OCR_JS.read_text(encoding="utf-8").splitlines(), 1):
        code = line.split("//")[0]
        for m in re.finditer(r"Math\.\w+", code):
            assert "= " + m.group(0) in code, f"{OCR_JS.name}:{i}: {line.strip()}"
