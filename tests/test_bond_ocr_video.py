"""画面録画の読み取り（assets/bond_ocr.js の _bondOcr_scanVideo・_bondOcr_mergeVideo）。

生徒リストをスクロールする動画を合成し、Node で動かして確かめる（Node が無ければ飛ばす）。
合成の一覧: 6 列 x ROWS 行、行の間隔 400px、立ち絵の高さ 300px。立ち絵の上端が
120〜700px のカードは名前まで写り (named。実際の動画の 1920x1080 では約 120〜690px)、
それより上は一覧の上端で切れて別の衣装と取り違え（名前が食い違う）、下は一覧の下端で
切れて数字が欠ける（絆ランク 1・名前なし）。
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

OCR_JS = Path(__file__).resolve().parents[1] / "assets" / "bond_ocr.js"

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node が無い")

_HARNESS = r"""
global.window = {};
const ocr = require(process.argv[1]);
const opts = JSON.parse(process.argv[2]);
const P = 400, H = 300, W = 268, COLS = 6, ROWS = opts.rows;

// 合成の一覧を、スクロール量 s のときに写るカード
function frameAt(s) {
    const cards = [];
    for (let r = 0; r < ROWS; r++) {
        const top = 294 + r * P - s;
        if (top < 0 || top > 740) continue;  // ハートが写らない
        for (let c = 0; c < COLS; c++) {
            const id = r * COLS + c;
            const card = { costume_id: id, label: "c" + id, rank: 100 - r, uncertain: false,
                rect: { left: 78 + c * 295, top: top, width: W, height: H } };
            if (top >= 120 && top <= 700) {
                card.named = true;
            } else if (top < 120) {
                card.costume_id = 1000 + id;
                card.label = "x" + id;
                card.uncertain = true;
                card.name = "c" + id;
            } else {
                card.rank = 1;
            }
            (opts.patch || []).forEach(function (p) {
                if (p.id === id && top < p.below) Object.assign(card, p.set);
            });
            cards.push(card);
        }
    }
    return { cards: cards };
}

const end = (ROWS - 2) * P;
const scroll = (t) => Math.max(0, Math.min(end, opts.speed * (t - 1)));
const duration = end / opts.speed + 2;
(async () => {
    let reads = 0;
    const progress = [];
    const scan = await ocr.scanVideo(duration, async (t) => { reads++; return frameAt(scroll(t)); },
        (n, done) => progress.push([n, done]));
    const cards = ocr.mergeVideo(scan.frames);
    console.log(JSON.stringify({ reads, gaps: scan.gaps, cards, progress }));
})();
"""


def _run(speed, rows=10, patch=None):
    opts = {"speed": speed, "rows": rows, "patch": patch or []}
    out = subprocess.run(
        ["node", "-e", _HARNESS, str(OCR_JS), json.dumps(opts)],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    return json.loads(out.stdout)


def _by_id(cards):
    by = {}
    for c in cards:
        by.setdefault(c["costume_id"], []).append(c)
    return by


def test_reads_every_card_once_with_correct_rank():
    res = _run(speed=1000)
    assert res["gaps"] == 0
    by = _by_id(res["cards"])
    # 一覧の端で切れたときの取り違え (1000+) や欠けた数字 (1) は出ない
    assert sorted(by) == list(range(60))
    for cid, cs in by.items():
        assert [(c["rank"], c["uncertain"]) for c in cs] == [(100 - cid // 6, False)]
        assert "name" not in cs[0]


def test_fills_in_frames_when_scrolling_fast():
    # 0.5 秒ごとでは 2 行半ずつ動くので、間のコマを読み足して全部読む
    fast = _run(speed=2000)
    assert fast["gaps"] == 0
    assert sorted(_by_id(fast["cards"])) == list(range(60))
    # 0.5 秒ごとに読むコマ数（10 行の一覧を 8 行分スクロールし、前後に 1 秒ずつ止まる）
    base = (8 * 400 / 2000 + 2) / 0.5 + 1
    assert fast["reads"] > base


def test_reports_gaps_when_too_fast():
    # 1/30 秒で 3 行以上動く: どのコマでも全体が写らないカードがある
    res = _run(speed=40000, rows=30)
    assert res["gaps"] > 0


def test_clipped_card_misread_as_other_costume_is_dropped():
    # 一覧の上端で切れかけたカード 7 を、名前まで合う別の衣装 999 と確実に取り違えても、
    # 同じカードの中央寄りの読み取り（衣装 7）で決める
    patch = [
        {
            "id": 7,
            "below": 200,
            "set": {
                "costume_id": 999,
                "label": "y",
                "rank": 5,
                "uncertain": False,
                "named": True,
                "name": None,
            },
        }
    ]
    res = _run(speed=1000, patch=patch)
    by = _by_id(res["cards"])
    assert 999 not in by
    assert [(c["rank"], c["uncertain"]) for c in by[7]] == [(99, False)]


def test_unregistered_student_kept_with_mismatched_name():
    # 名前が見えるコマではいつも食い違うカード（候補に無い衣装）は、食い違った名前付きで
    # 残す。一覧の下端で名前が見えず数字が欠けた読み取り（絆ランク 1）は使わない
    patch = [
        {
            "id": 13,
            "below": 700,
            "set": {
                "costume_id": 500,
                "label": "z",
                "uncertain": True,
                "named": False,
                "name": "新しい生徒",
            },
        },
        {"id": 13, "below": 10_000, "set": {"costume_id": 500, "label": "z"}},
    ]
    res = _run(speed=1000, patch=patch)
    by = _by_id(res["cards"])
    assert 13 not in by
    assert [(c["rank"], c["uncertain"], c.get("name")) for c in by[500]] == [
        (98, True, "新しい生徒")
    ]


def test_progress_never_goes_back_and_ends_at_one():
    # 頭から順に読むので、読み終えた割合は減らず、最後に 1 になる
    res = _run(speed=2000)
    progress = res["progress"]
    assert [n for n, _ in progress[:-1]] == list(range(1, res["reads"] + 1))
    dones = [d for _, d in progress]
    assert dones == sorted(dones)
    assert 0 <= dones[0] < 0.2
    assert progress[-1] == [res["reads"], 1]


def _node(expr):
    """bond_ocr.js を読み込み、expr（ocr を使う式）の値を JSON で返す。"""
    script = (
        "global.window = {}; const ocr = require(process.argv[1]);"
        f"console.log(JSON.stringify({expr}));"
    )
    out = subprocess.run(
        ["node", "-e", script, str(OCR_JS)],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )
    return json.loads(out.stdout)


def test_remaining_reads():
    jobs = [
        {"video": False, "finished": True},
        {"video": False},
        {"video": True, "duration": 20},
    ]
    # 画像は 1 コマ。読み始める前の動画は 0.5 秒ごとのコマ (40) + 読み足す見込み (45)
    assert _node(f"ocr.remainingReads({json.dumps(jobs)})") == 1 + 40 + 45
    # 半分まで読んだ動画は、直近（動画の 1/4）のペースで残りを見積もる:
    # 25%〜50% の 5 秒で 30 コマ → 1 秒 6 コマ × 残り 10 秒
    video = {
        "video": True,
        "duration": 20,
        "reads": 50,
        "done": 0.5,
        "history": [[0, 0], [0.25, 20], [0.5, 50]],
    }
    assert _node(f"ocr.remainingReads([{json.dumps(video)}])") == pytest.approx(60)
    video.update(done=1, history=[[0, 0], [1, 80]], reads=80)
    assert _node(f"ocr.remainingReads([{json.dumps(video)}])") == 0


def test_progress_info_and_eta_text():
    info = _node(
        "ocr.progressInfo([{video: true, duration: 20, reads: 10, done: 0}], 10, 5000)"
    )
    assert info["fraction"] == pytest.approx(10 / 95)
    assert info["seconds"] == pytest.approx(0.5 * 85)
    # 読み始め（3 コマ未満・1.5 秒未満）は残り時間を出さない
    assert _node("ocr.progressInfo([{video: false}], 1, 300).seconds") is None
    texts = _node("[null, NaN, 5, 12, 56, 61, 95, 125].map(ocr.formatEta)")
    assert texts == [
        "残り時間を計算中",
        "残り時間を計算中",
        "まもなく完了",
        "残り約 15 秒",
        "残り約 1 分",
        "残り約 1 分",
        "残り約 1 分 40 秒",
        "残り約 2 分 10 秒",
    ]


def test_progress_view():
    text, bar = _node('ocr.progressView("動画を読み取り中...", 0.424)')
    assert text["props"]["children"] == "動画を読み取り中..."
    assert bar["props"]["role"] == "progressbar"
    assert bar["props"]["aria-valuenow"] == 42
    assert bar["props"]["children"]["props"]["style"] == {"width": "42%"}
    _, bar = _node('ocr.progressView("x", NaN)')
    assert bar["props"]["aria-valuenow"] == 0
