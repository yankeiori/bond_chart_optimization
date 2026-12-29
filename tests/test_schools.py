"""学校の初期データと、絆ランク管理の並び替え（assets/bond_sort.js）。"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from app.backend.schools import STUDENTS_BY_SCHOOL

SORT_JS = Path(__file__).resolve().parents[1] / "assets" / "bond_sort.js"


def test_student_belongs_to_one_school():
    students = [s for group in STUDENTS_BY_SCHOOL.values() for s in group]
    assert len(students) == len(set(students))


_HARNESS = r"""
global.window = {};
require(process.argv[1]);
const { sort, dir, ranks, labels, schools } = JSON.parse(process.argv[2]);
const keys = {};
labels.forEach((label, i) => { keys[i] = [schools[i], label]; });
const ids = labels.map((_, i) => ({ costume: i }));
const styles = window.dash_clientside.bond_sort.styles(sort, dir, ranks, keys, ids, ids);
const out = [];
styles.forEach((s, i) => { out[s.order] = labels[i]; });
console.log(JSON.stringify(out));
"""


_ORDERS = {
    student: i
    for i, students in enumerate(STUDENTS_BY_SCHOOL.values())
    for student in students
}


def _sorted(sort: str, direction: str, entries: list[tuple[str, int | None]]):
    arg = {
        "sort": sort,
        "dir": direction,
        "labels": [label for label, _ in entries],
        "ranks": [rank for _, rank in entries],
        "schools": [_ORDERS[label.split("（")[0]] for label, _ in entries],
    }
    res = subprocess.run(
        ["node", "-e", _HARNESS, str(SORT_JS), json.dumps(arg)],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(res.stdout)


# ゲームの生徒リスト（絆ランクの降順）のスクリーンショットの並び。☆の数・Lv が
# 同じとみられる範囲
_IN_GAME = [
    ("タカネ", 87),
    ("アツコ（水着）", 55),
    ("ミカ", 52),
    ("ハナコ（水着）", 51),
    ("ヒナ", 51),
    ("ヒナ（ドレス）", 51),
    ("ヒナ（水着）", 51),
    ("シロコ＊テラー", 51),
    ("ホシノ（臨戦）", 51),
    ("アリス（メイド）", 51),
    ("リオ（臨戦）", 51),
    ("ワカモ", 50),
    ("ワカモ（水着）", 50),
    ("ナギサ", 50),
    ("ナギサ（水着）", 50),
    ("ナツ（バンド）", 50),
    ("ヒナタ", 50),
    ("ミカ（水着）", 50),
    ("イブキ", 50),
    ("イロハ", 50),
    ("イロハ（水着）", 50),
    ("サツキ", 50),
    ("ホシノ（水着）", 50),
    ("アリス", 50),
    ("アリス（臨戦）", 50),
    ("ケイ", 50),
    ("ネル", 50),
    ("ネル（バニーガール）", 50),
    ("ネル（制服）", 50),
    ("ノア", 50),
    ("ノア（パジャマ）", 50),
    ("リオ", 50),
    ("ミサキ", 50),
    ("ミサキ（水着）", 50),
    ("キサキ", 50),
]


@pytest.mark.skipif(shutil.which("node") is None, reason="Node が無い")
class TestSort:
    def test_rank_desc_matches_game(self):
        expected = [label for label, _ in _IN_GAME]
        assert _sorted("rank", "desc", _IN_GAME[::-1]) == expected

    def test_rank_asc_keeps_tie_order_and_unset_last(self):
        entries = [
            ("ヒナ", None),
            ("ワカモ", None),
            ("アル", 20),
            ("ミカ", 20),
            ("ユウカ", 3),
        ]
        assert _sorted("rank", "asc", entries) == [
            "ユウカ",
            "ミカ",
            "アル",
            "ワカモ",
            "ヒナ",
        ]
        assert _sorted("rank", "desc", entries) == [
            "ミカ",
            "アル",
            "ユウカ",
            "ワカモ",
            "ヒナ",
        ]

    def test_name_order(self):
        # 濁点は後回し、記号 < カナ < 漢字
        expected = [
            "シズコ",
            "シロコ",
            "シロコ（ライディング）",
            "シロコ（水着）",
            "シロコ＊テラー",
            "ハスミ（水着）",
            "ハスミ（体操服）",
            "御坂美琴",
            "佐天涙子",
            "食蜂操祈",
        ]
        entries = [(label, None) for label in expected]
        assert _sorted("name", "asc", entries[::-1]) == expected
        assert _sorted("name", "desc", entries) == expected[::-1]
