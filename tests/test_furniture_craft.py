"""製造の家具ノード比較 (furniture_craft) と家具ノード比較ページのテスト。"""

import pytest

from app.backend.crafting_data import FURNITURE, TIERS
from app.backend.furniture_craft import (
    COLOR_CATEGORIES,
    GAUGE,
    furniture_node_ranking,
)
from app.frontend.callbacks import fn_update
from app.frontend.layout import create_furniture_node_layout, fn_ranking


def _by_name(tier):
    return {r["node"]: r for r in furniture_node_ranking(tier)}


@pytest.mark.parametrize("tier", [1, 2, 3])
def test_star_rates_sum_to_one(tier):
    for row in furniture_node_ranking(tier):
        assert sum(s["rate"] for s in row["stars"]) == pytest.approx(1)


def test_furniture_nodes_exclude_mixed_nodes():
    # 明かり・輝き・煌めきは家具以外も出るので対象外
    for tier in (1, 2, 3):
        names = set(_by_name(tier))
        assert names.isdisjoint({"明かり", "輝き", "煌めき"})
        assert "色彩" in names
    ids = {node_id for nodes in TIERS for node_id, *_ in nodes}
    assert set(FURNITURE) <= ids


def test_second_tier_colors_have_categories():
    colors = set(_by_name(2)) & set(COLOR_CATEGORIES)
    assert colors == set(COLOR_CATEGORIES)


def test_third_tier_matches_wiki():
    # Wiki: 3次「★2以上の家具」は ★2 81.48%・★3 18.52%、出現率 12.53%
    row = _by_name(3)["色彩"]
    rates = {s["star"]: s["rate"] for s in row["stars"]}
    assert rates == pytest.approx({2: 0.8148, 3: 0.1852}, abs=1e-4)
    assert row["appear"] == pytest.approx(0.1253, abs=1e-4)
    # ★2 2〜3個 × 20%、★3 1〜2個 × 50%
    assert row["ev"] == pytest.approx(rates[2] * 2.5 * 20 + rates[3] * 1.5 * 50)


def test_second_tier_ranking():
    rows = furniture_node_ranking(2)
    assert [r["ev"] for r in rows] == sorted((r["ev"] for r in rows), reverse=True)
    # ★2以上しか出ない壁紙・背景・床が上位3つ
    assert {r["node"] for r in rows[:3]} == {"ブルー", "ホワイト", "ブラウン"}
    assert _by_name(2)["ブラウン"]["ev"] == pytest.approx(20)


def test_first_tier_has_only_colorless_and_series_nodes():
    # 1次は色彩とシリーズだけ。★の出現率・期待値は2次の同じノードと同じ
    first, second = _by_name(1), _by_name(2)
    assert not set(first) & set(COLOR_CATEGORIES)
    assert len(first) == 27
    for name, row in first.items():
        assert row["ev"] == pytest.approx(second[name]["ev"])
        assert row["appear"] < second[name]["appear"]
    rows = furniture_node_ranking(1)
    assert rows[0]["node"] == "アビドス教室シリーズ"


@pytest.mark.parametrize("tier", [1, 2, 3])
def test_blue_zero_counts_only_star2_and_up(tier):
    plain = _by_name(tier)
    for row in furniture_node_ranking(tier, blue_zero=True):
        assert {s["star"]: s["gauge"] for s in row["stars"]}.get(1, 0) == 0
        ev = sum(
            s["rate"] * (s["min"] + s["max"]) / 2 * GAUGE[s["star"]]
            for s in row["stars"]
            if s["star"] >= 2
        )
        assert row["ev"] == pytest.approx(ev)
        assert row["ev"] <= plain[row["node"]]["ev"]


def test_blue_zero_ranking():
    rows = furniture_node_ranking(2, blue_zero=True)
    # ★1が出ないブルー・ホワイト・ブラウンは変わらず、★1がほとんどのアンバーが最下位
    assert [r["node"] for r in rows[:3]] == ["ブルー", "ホワイト", "ブラウン"]
    assert rows[-1]["node"] == "アンバー"
    # 1次は色彩が4位に下がる（★2以上の割合はシリーズの上位3つの方が高い）
    first = [r["node"] for r in furniture_node_ranking(1, blue_zero=True)]
    assert first.index("色彩") == 3
    # 3次の色彩は★1が出ないので変わらない
    assert furniture_node_ranking(3, blue_zero=True)[0]["ev"] == pytest.approx(
        furniture_node_ranking(3)[0]["ev"]
    )


def test_page_lists_every_node():
    for tier in (1, 2):
        assert len(fn_ranking(tier)) == len(furniture_node_ranking(tier))


def _text(component) -> str:
    """Dash コンポーネントの表示テキストを連結する。"""
    if isinstance(component, (str, int, float)):
        return str(component)
    if isinstance(component, list):
        return "".join(_text(c) for c in component)
    children = getattr(component, "children", None)
    return _text(children) if children is not None else ""


def test_page_has_tier_switch_and_blue_zero_option():
    text = str(create_furniture_node_layout())
    assert "fn-tier" in text
    assert "fn-blue-zero" in text
    assert "1次ノード" in text and "2次ノード" in text
    # 3次は切り替えに出さず、説明文で色彩の期待値に触れるだけ
    assert "3次ノード" not in text
    third = furniture_node_ranking(3)[0]["ev"]
    assert f"期待値は {third:.1f}% です" in text


def test_fn_update_switches_tier_and_gauge():
    second = _text(fn_update(2, []))
    first = _text(fn_update(1, []))
    assert "ブルー" in second and "ブルー" not in first
    assert "1個 10%" in first
    zero = _text(fn_update(1, ["on"]))
    assert "1個 0%" in zero and "1個 10%" not in zero
    # 想定外の値は2次として扱う
    assert _text(fn_update(None, None)) == second
