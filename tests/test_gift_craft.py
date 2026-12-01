"""製造の2次ノード対応表 (gift_craft) と逆引きページでの表示のテスト。"""

from pathlib import Path

import numpy as np
import pytest

from dash import html

from app.backend.crafting_data import TIERS
from app.backend.icons import icon_src
from app.backend.gift_craft import (
    OFFERED_NODES,
    SECOND_NODES,
    compare_second_nodes,
    craft_expected_exp,
    second_node,
)
from app.frontend import callbacks
from app.frontend.callbacks import _gl_craft_section, _nc_weight
from app.frontend.layout import _gl_card_title, _gl_gift_card, gl_search_text

_GIFT_ASSETS = Path(__file__).resolve().parent.parent / "assets" / "gift"
_ALL_NAMES = [name for _, _, names in SECOND_NODES for name in names]


def test_second_nodes_cover_35_unique_gifts():
    # Wiki の花弁ノード: 贈り物 35 種
    assert len(_ALL_NAMES) == 35
    assert len(set(_ALL_NAMES)) == 35


@pytest.mark.parametrize("name", _ALL_NAMES)
def test_gift_names_match_assets(name):
    # gift.name = アイコン画像のファイル名なので、表記ゆれがあれば検出できる
    assert (_GIFT_ASSETS / f"{name}.webp").exists()


def test_second_node_lookup():
    node = second_node("お肌を透明にするBBクリーム")
    assert node["node"] == "桜"
    assert node["category"] == "化粧品"
    assert node["rate"] == pytest.approx(1 / 3)


def test_single_gift_node_rate():
    node = second_node("夏模様の浮き輪")
    assert node["node"] == "翡翠花"
    assert node["rate"] == 1.0


def test_high_gift_not_in_second_nodes():
    assert second_node("レースの枕") is None


def test_search_text_includes_node_and_category():
    text = gl_search_text({"name": "古典の詩集"})
    assert "古典の詩集" in text
    assert "チューリップ" in text
    assert "書籍" in text
    assert gl_search_text({"name": "レースの枕"}).startswith("レースの枕")


def test_card_title_mentions_node():
    title = _gl_card_title({"name": "天体望遠鏡"}, {"favorite": 2})
    assert "製造 2次ノード: 百日紅（おもちゃ）" in title
    assert "製造" not in _gl_card_title({"name": "レースの枕"}, {})


def _texts(component):
    out = []
    children = getattr(component, "children", None)
    if isinstance(children, str):
        out.append(children)
    elif isinstance(children, (list, tuple)):
        for c in children:
            out.extend(_texts(c) if not isinstance(c, str) else [c])
    elif children is not None:
        out.extend(_texts(children))
    return out


def test_craft_section_shows_node():
    texts = _texts(_gl_craft_section({"name": "エーポッドプロ"}))
    assert "薔薇" in texts
    assert "電子機器" in texts
    assert "ノード内 50.00%" in texts
    assert "ゲームガールカラー復刻版" not in texts


def test_craft_section_for_uncraftable_gift():
    texts = _texts(_gl_craft_section({"name": "レースの枕"}))
    assert any("出ません" in t for t in texts)


# ---------------------------------------------------------------------------
# 2次ノード比較
# ---------------------------------------------------------------------------

# DB の gift 相当。id は名前をそのまま使う（2次ノードの贈り物は全て normal）。
_GIFTS = [{"id": n, "name": n, "gift_type": "normal"} for n in _ALL_NAMES] + [
    {"id": "lace", "name": "レースの枕", "gift_type": "high"}
]


def _by_node(rows):
    return {r["node"]: r for r in rows}


def test_compare_without_members_is_base_exp():
    rows = compare_second_nodes(_GIFTS, [])
    # 14 ノード + 花弁
    assert len(rows) == 15
    assert all(r["ev"] == 20 for r in rows)


def test_compare_takes_max_over_members():
    members = [
        {
            "label": "A",
            "weight": 1.0,
            "present": {"エーポッドプロ": "ultraFavorite"},
        },
        {
            "label": "B",
            "weight": 1.0,
            "present": {
                "エーポッドプロ": "favorite",
                "ゲームガールカラー復刻版": "superFavorite",
            },
        },
    ]
    rows = compare_second_nodes(_GIFTS, members)
    rose = _by_node(rows)["薔薇"]
    # エーポッドプロ: max(80, 40)=80 / ゲームガール: max(20, 60)=60
    assert rose["ev"] == pytest.approx(70)
    assert rows[0]["node"] == "薔薇"
    detail = {g["name"]: g for g in rose["gifts"]}
    assert detail["エーポッドプロ"]["label"] == "A"
    assert detail["ゲームガールカラー復刻版"]["label"] == "B"
    # 花弁は 35 種の平均: (80 + 60 + 20*33) / 35
    assert _by_node(rows)["花弁"]["ev"] == pytest.approx((80 + 60 + 20 * 33) / 35)
    # 好物にしている衣装が無い贈り物は相手なし
    other = _by_node(rows)["翡翠花"]["gifts"][0]
    assert other["label"] is None and other["value"] == 20


def test_compare_weight_changes_best_member():
    members = [
        {"label": "A", "weight": 1.0, "present": {"夏模様の浮き輪": "favorite"}},
        {"label": "B", "weight": 3.0, "present": {}},
    ]
    gift = _by_node(compare_second_nodes(_GIFTS, members))["翡翠花"]["gifts"][0]
    # A: 1*40=40 < B: 3*20=60 → 好物でなくても重みの大きい B に贈る方が高い
    assert gift["value"] == 60
    assert gift["tier"] is None


def test_compare_zero_weight_excludes_member():
    members = [
        {"label": "A", "weight": 0.0, "present": {"夏模様の浮き輪": "ultraFavorite"}},
        {"label": "B", "weight": 1.0, "present": {}},
    ]
    gift = _by_node(compare_second_nodes(_GIFTS, members))["翡翠花"]["gifts"][0]
    assert gift["value"] == 20


def test_compare_skips_gifts_missing_from_db():
    gifts = [g for g in _GIFTS if g["name"] != "O-フィット"]
    members = [
        {"label": "A", "weight": 1.0, "present": {"ペロロの腹筋ローラー": "favorite"}}
    ]
    node = _by_node(compare_second_nodes(gifts, members))["アサガオ"]
    assert len(node["gifts"]) == 1
    assert node["ev"] == 40


def test_nc_weight_normalization():
    assert _nc_weight(None) == 1.0
    assert _nc_weight("abc") == 1.0
    assert _nc_weight(-2) == 0.0
    assert _nc_weight(2.5) == 2.5


# nc-use-low の既定値（効果が低くても両方使う）
_USE_LOW = ["normal", "high"]


@pytest.fixture
def _nc_db(monkeypatch):
    monkeypatch.setattr(callbacks, "load_gifts", lambda: _GIFTS)
    monkeypatch.setattr(
        callbacks,
        "get_costume_options",
        lambda: [{"label": "A", "value": 1}, {"label": "B（水着）", "value": 2}],
    )
    presents = {1: {"百科事典": "ultraFavorite"}, 2: {"古典の詩集": "superFavorite"}}
    monkeypatch.setattr(
        callbacks, "get_costume_present_map", lambda cid: presents.get(cid, {})
    )


def test_nc_compare_ranks_nodes(_nc_db):
    result = callbacks.nc_compare([1, 2], [], [], [], _USE_LOW, [])
    texts = _texts(html.Div(result))
    # チューリップ: (80 + 60 + 20*4) / 6 = 36.7 が1位
    assert texts.index("チューリップ") < texts.index("花弁")
    assert "36.7 EXP" in texts
    assert "B（水着）" in texts


def test_nc_compare_uses_weights_only_when_enabled(_nc_db):
    ids = [{"type": "nc-weight", "costume": 1}, {"type": "nc-weight", "costume": 2}]
    off = _texts(html.Div(callbacks.nc_compare([1, 2], [], [0, 0], [], _USE_LOW, ids)))
    assert "36.7 EXP" in off
    on = _texts(
        html.Div(callbacks.nc_compare([1, 2], ["on"], [0, 2], [], _USE_LOW, ids))
    )
    # A は重み0で除外。B: 古典の詩集 2*60=120、他 2*20=40 → (120+40*5)/6
    assert f"{(120 + 40 * 5) / 6:.1f}" in on


def test_compare_tailor_made_is_off_by_default():
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "ultraFavorite"}}]
    rows = compare_second_nodes(_GIFTS, members)
    assert rows == compare_second_nodes(_GIFTS, members, tailor_made=False)
    assert not any(g["tailor_made"] for r in rows for g in r["gifts"])


def test_compare_tailor_made_values_gifts_at_half_box():
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "ultraFavorite"}}]
    rows = _by_node(compare_second_nodes(_GIFTS, members, tailor_made=True))
    # 選択ボックスで百科事典（80）を選べるので、好み無し (20) は 1つ 40
    assert rows["チューリップ"]["ev"] == pytest.approx((80 + 40 * 5) / 6)
    assert rows["花弁"]["ev"] == pytest.approx((80 + 40 * 34) / 35)
    assert rows["翡翠花"]["ev"] == 40
    ring = rows["翡翠花"]["gifts"][0]
    assert ring["tailor_made"] and ring["label"] == "A" and ring["exp"] == 40
    tulip = {g["name"]: g for g in rows["チューリップ"]["gifts"]}
    assert not tulip["百科事典"]["tailor_made"]


def test_nc_compare_tailor_made(_nc_db):
    off = html.Div(callbacks.nc_compare([1, 2], [], [], [], _USE_LOW, []))
    on = html.Div(callbacks.nc_compare([1, 2], [], [], ["on"], _USE_LOW, []))
    # A の百科事典（80）→ 好み無しの通常贈り物は 1つ 40 EXP
    texts = _texts(on)
    assert "36.7 EXP" in _texts(off)
    assert f"{(80 + 60 + 40 * 4) / 6:.1f} EXP" in texts
    assert "40 EXP" in texts
    assert any("選択ボックスのアイコン" in t for t in texts)
    assert not any("選択ボックスのアイコン" in t for t in _texts(off))
    box_src = icon_src("gift", "贈り物選択ボックス")
    assert any(img.src == box_src for img in _find_imgs(on))
    assert not any(img.src == box_src for img in _find_imgs(off))


def test_compare_skip_low_is_off_by_default():
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "favorite"}}]
    rows = compare_second_nodes(_GIFTS, members)
    assert rows == compare_second_nodes(_GIFTS, members, skip_low=())
    assert all(g["used"] for r in rows for g in r["gifts"])


def test_compare_skip_low_normal_skips_only_plain():
    members = [
        {
            "label": "A",
            "weight": 1.0,
            "present": {
                "百科事典": "ultraFavorite",
                "古典の詩集": "superFavorite",
                "『銃 可愛い 青春』": "favorite",
            },
        }
    ]
    rows = _by_node(compare_second_nodes(_GIFTS, members, skip_low={"normal"}))
    tulip = {g["name"]: g for g in rows["チューリップ"]["gifts"]}
    # 特大 80・大 60・中 40 は使い、小（好み無し 20）は使わない（0）
    assert rows["チューリップ"]["ev"] == pytest.approx((80 + 60 + 40) / 6)
    assert tulip["百科事典"]["used"] and tulip["百科事典"]["value"] == 80
    assert tulip["古典の詩集"]["used"] and tulip["古典の詩集"]["value"] == 60
    gun = tulip["『銃 可愛い 青春』"]
    assert gun["used"] and gun["value"] == 40 and gun["label"] == "A"
    assert not any(g["tailor_made"] for g in tulip.values())
    book = tulip["禁断の愛～許されないからこそ美しく～"]
    assert not book["used"] and book["value"] == 0 and book["exp"] == 0
    assert book["tier"] is None and book["label"] is None
    # 使える贈り物が無いノードは 0
    assert rows["翡翠花"]["ev"] == 0
    # 高級贈り物だけの設定では 2次ノードは変わらない
    assert compare_second_nodes(_GIFTS, members, skip_low={"high"}) == (
        compare_second_nodes(_GIFTS, members)
    )


def test_compare_skip_low_picks_another_member():
    members = [
        {"label": "A", "weight": 3.0, "present": {}},
        {"label": "B", "weight": 1.0, "present": {"夏模様の浮き輪": "favorite"}},
    ]
    # 普段は好み無しの A（3 × 20 = 60）。小を使わないなら B（1 × 40）に贈る
    on = _by_node(compare_second_nodes(_GIFTS, members))["翡翠花"]["gifts"][0]
    assert on["tier"] is None and on["value"] == 60
    off = _by_node(compare_second_nodes(_GIFTS, members, skip_low={"normal"}))
    gift = off["翡翠花"]["gifts"][0]
    assert gift["label"] == "B" and gift["value"] == 40 and gift["used"]


def test_compare_skip_low_without_members_uses_nothing():
    rows = compare_second_nodes(_GIFTS, [], skip_low={"normal"})
    assert all(r["ev"] == 0 for r in rows)


def test_compare_skip_low_with_tailor_made():
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "ultraFavorite"}}]
    rows = _by_node(
        compare_second_nodes(_GIFTS, members, tailor_made=True, skip_low={"normal"})
    )
    # そのままでは使わない贈り物も、2つで選択ボックス（百科事典 80）にすれば 40
    tulip = {g["name"]: g for g in rows["チューリップ"]["gifts"]}
    assert tulip["古典の詩集"]["used"] and tulip["古典の詩集"]["tailor_made"]
    assert tulip["古典の詩集"]["value"] == 40
    assert rows["チューリップ"]["ev"] == pytest.approx((80 + 40 * 5) / 6)


def test_compare_skip_low_with_medium_box():
    # 選択ボックスで「中」（40）の贈り物を選べるなら、使わない贈り物も 1つ 20
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "favorite"}}]
    rows = _by_node(
        compare_second_nodes(_GIFTS, members, tailor_made=True, skip_low={"normal"})
    )
    tulip = {g["name"]: g for g in rows["チューリップ"]["gifts"]}
    assert tulip["古典の詩集"]["tailor_made"] and tulip["古典の詩集"]["value"] == 20
    assert rows["チューリップ"]["ev"] == pytest.approx((40 + 20 * 5) / 6)


def test_compare_skip_low_box_unused_without_favorites():
    members = [{"label": "A", "weight": 1.0, "present": {}}]
    rows = compare_second_nodes(_GIFTS, members, tailor_made=True, skip_low={"normal"})
    assert all(r["ev"] == 0 for r in rows)
    assert not any(g["used"] or g["tailor_made"] for r in rows for g in r["gifts"])


def test_nc_skip_low():
    assert callbacks._nc_skip_low(["normal", "high"]) == frozenset()
    assert callbacks._nc_skip_low(["high"]) == {"normal"}
    assert callbacks._nc_skip_low([]) == {"normal", "high"}
    assert callbacks._nc_skip_low(None) == {"normal", "high"}


def test_nc_compare_skip_low(_nc_db):
    on = html.Div(callbacks.nc_compare([1, 2], [], [], [], _USE_LOW, []))
    off = html.Div(callbacks.nc_compare([1, 2], [], [], [], ["high"], []))
    # チューリップ: A の百科事典（80）と B の古典の詩集（60）だけ使う
    texts = _texts(off)
    assert f"{(80 + 60) / 6:.1f} EXP" in texts
    assert "使わない" in texts
    assert any("「使わない」の贈り物" in t for t in texts)
    assert "使わない" not in _texts(on)
    assert not any("「使わない」の贈り物" in t for t in _texts(on))


def _find_imgs(component):
    out = [component] if isinstance(component, html.Img) else []
    children = getattr(component, "children", None)
    if not isinstance(children, (list, tuple)):
        children = [children]
    for c in children:
        if c is not None and not isinstance(c, str):
            out.extend(_find_imgs(c))
    return out


def test_nc_compare_requires_selection(_nc_db):
    assert (
        "衣装を選んでください"
        in _texts(callbacks.nc_compare([], [], [], [], _USE_LOW, []))[0]
    )


def test_nc_render_weights_keeps_previous_values(_nc_db):
    prev_ids = [{"type": "nc-weight", "costume": 1}]
    out = callbacks.nc_render_weights([1, 2], ["on"], [3], prev_ids)
    inputs = [c.children[1] for c in out[1].children]  # nc-weight-row: [label, input]
    assert [i.value for i in inputs] == [3, 1.0]
    assert callbacks.nc_render_weights([1, 2], [], [3], prev_ids) == []


def _find_class(component, cls):
    out = []
    if cls in (getattr(component, "className", None) or "").split():
        out.append(component)
    children = getattr(component, "children", None)
    if not isinstance(children, (list, tuple)):
        children = [children]
    for c in children:
        if c is not None and not isinstance(c, str):
            out.extend(_find_class(c, cls))
    return out


def test_lookup_card_shows_node_badge():
    card = _gl_gift_card({"id": "x", "name": "百科事典", "gift_type": "normal"}, {})
    badges = _find_class(card, "gl-node-badge")
    assert [b.children for b in badges] == ["チューリップ"]


def test_lookup_card_without_node_has_no_badge():
    card = _gl_gift_card({"id": "lace", "name": "レースの枕", "gift_type": "high"}, {})
    assert _find_class(card, "gl-node-badge") == []


# ---------------------------------------------------------------------------
# 製造1回あたりの期待値（1〜3次）
# ---------------------------------------------------------------------------

_CRAFT_NAMES = {name for nodes in TIERS for *_, gifts in nodes for name, *_ in gifts}
# 3次の煌めきは高級贈り物（SSR）だけが出る
_HIGH_NAMES = {
    gift[0] for _, node, _, gifts in TIERS[2] if node == "煌めき" for gift in gifts
}
_CRAFT_GIFTS = [
    {"id": n, "name": n, "gift_type": "high" if n in _HIGH_NAMES else "normal"}
    for n in sorted(_CRAFT_NAMES)
]


def _craft_node(tier, name):
    result = craft_expected_exp(_CRAFT_GIFTS, [])
    return {n["name"]: n for n in result["tiers"][tier - 1]["nodes"]}[name]


def test_crafting_data_gift_names_match_assets():
    # 通常 35 種 + 高級 13 種
    assert len(_CRAFT_NAMES) == 48
    assert len(_HIGH_NAMES) == 13
    missing = [n for n in _CRAFT_NAMES if not (_GIFT_ASSETS / f"{n}.webp").exists()]
    assert missing == []


def test_crafting_data_matches_second_node_table():
    # Wiki 由来の 2次ノード対応表と SchaleDB のデータが一致する
    nodes = {name: gifts for _, name, _, gifts in TIERS[1]}
    for node, _, names in SECOND_NODES:
        assert {g[0] for g in nodes[node]} == set(names)
        assert all(g[1] == pytest.approx(1 / len(names)) for g in nodes[node])


@pytest.mark.parametrize(
    "tier, name, chance",
    [
        # SchaleDB の ChanceJp（5つの提示に入る確率）
        (1, "花弁", 0.5257928315888679),
        (2, "花弁", 0.2991763183583652),
        (2, "牡丹", 0.024242434289480776),
        (3, "煌めき", 0.5858488105294458),
        (3, "花弁", 0.5590322781802878),
    ],
)
def test_offered_probability_matches_schaledb(tier, name, chance):
    assert _craft_node(tier, name)["offered"] == pytest.approx(chance, abs=1e-9)


def test_craft_expected_exp_without_members():
    result = craft_expected_exp(_CRAFT_GIFTS, [])
    by_tier = [t["ev"] for t in result["tiers"]]
    assert by_tier == pytest.approx([14.9390, 13.0903, 59.5496], abs=1e-4)
    assert result["ev"] == pytest.approx(sum(by_tier))
    # 3次の花弁: SR 2〜3個 (75%) と SSR 1〜2個 (25%)
    assert _craft_node(3, "花弁")["ev"] == pytest.approx(
        0.75 * 2.5 * 20 + 0.25 * 1.5 * 120
    )


def test_craft_picks_are_probabilities():
    for tier in craft_expected_exp(_CRAFT_GIFTS, [])["tiers"]:
        picks = [n["pick"] for n in tier["nodes"]]
        assert all(0 <= p <= n["offered"] + 1e-12 for p, n in zip(picks, tier["nodes"]))
        assert sum(picks) <= 1


def _simulate_tier(tier, gifts, members, samples=100_000, **options):
    """モンテカルロ: 5つ提示して期待値最大のノードを選んだときの平均。

    options は craft_expected_exp に渡す（tailor_made / skip_low）。
    """
    result = craft_expected_exp(gifts, members, **options)
    ev = {n["id"]: n["ev"] for n in result["tiers"][tier - 1]["nodes"]}
    nodes = TIERS[tier - 1]
    weights = np.array([n[2] for n in nodes], dtype=float)
    values = np.array([ev.get(n[0], 0.0) for n in nodes])
    rng = np.random.default_rng(0)
    arrival = rng.exponential(1 / weights, size=(samples, len(nodes)))
    offered = np.argpartition(arrival, OFFERED_NODES, axis=1)[:, :OFFERED_NODES]
    return values[offered].max(axis=1).mean(), result["tiers"][tier - 1]["ev"]


@pytest.mark.parametrize("tier", [1, 2, 3])
def test_craft_expected_exp_matches_simulation(tier):
    members = [
        {"label": "A", "weight": 1.0, "present": {"夏模様の浮き輪": "ultraFavorite"}},
        {"label": "B", "weight": 1.0, "present": {"レースの枕": "ultraFavorite"}},
    ]
    simulated, exact = _simulate_tier(tier, _CRAFT_GIFTS, members)
    assert simulated == pytest.approx(exact, rel=0.01)


def test_craft_picks_highest_expected_node():
    members = [
        {"label": "A", "weight": 1.0, "present": {"夏模様の浮き輪": "ultraFavorite"}}
    ]
    nodes = craft_expected_exp(_CRAFT_GIFTS, members)["tiers"][1]["nodes"]
    # 翡翠花（浮き輪のみ）は 80 で、花弁 (80 + 20*34) / 35 より上に来る
    assert nodes[0]["name"] == "翡翠花"
    assert nodes[0]["ev"] == 80
    # 翡翠花が提示されれば必ず選ぶ
    assert nodes[0]["pick"] == pytest.approx(nodes[0]["offered"])
    gift = nodes[0]["gifts"][0]
    assert gift["label"] == "A" and gift["amount"] == 1


def test_craft_zero_weight_gives_zero():
    members = [{"label": "A", "weight": 0.0, "present": {}}]
    assert craft_expected_exp(_CRAFT_GIFTS, members)["ev"] == 0


def _craft_values(result):
    """贈り物ごとの価値（同じ贈り物はどの段でも同じ値）。"""
    return {
        g["name"]: g for t in result["tiers"] for n in t["nodes"] for g in n["gifts"]
    }


def test_tailor_made_is_off_by_default():
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "ultraFavorite"}}]
    off = craft_expected_exp(_CRAFT_GIFTS, members)
    assert off["box"] is None
    assert not any(g["tailor_made"] for g in _craft_values(off).values())
    assert off == craft_expected_exp(_CRAFT_GIFTS, members, tailor_made=False)


def test_tailor_made_values_normal_gifts_at_half_box():
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "ultraFavorite"}}]
    off = craft_expected_exp(_CRAFT_GIFTS, members)
    on = craft_expected_exp(_CRAFT_GIFTS, members, tailor_made=True)
    # 選択ボックスで百科事典（特大 80）を選べる
    assert on["box"]["name"] == "百科事典"
    assert on["box"]["value"] == 80 and on["box"]["label"] == "A"
    values = _craft_values(on)
    assert values["百科事典"]["value"] == 80
    assert not values["百科事典"]["tailor_made"]
    # 好み無しの通常贈り物 (20) は2つで選択ボックスにすると 1つ 40
    pillow = values["ウェーブキャットの枕"]
    assert pillow["value"] == 40 and pillow["tailor_made"]
    assert pillow["exp"] == 40 and pillow["label"] == "A"
    # 高級贈り物は対象外
    assert values["レースの枕"]["value"] == 120
    assert not values["レースの枕"]["tailor_made"]
    # 2次の花弁: 35種から等確率 → (80 + 40 * 34) / 35
    node = {n["name"]: n for n in on["tiers"][1]["nodes"]}["花弁"]
    assert node["ev"] == pytest.approx((80 + 40 * 34) / 35)
    assert on["ev"] > off["ev"]


def test_tailor_made_without_gain_keeps_expected_exp():
    # 選択ボックスが中 (40) なら半分は 20 で、そのまま贈るのと変わらない
    members = [{"label": "A", "weight": 1.0, "present": {"百科事典": "favorite"}}]
    off = craft_expected_exp(_CRAFT_GIFTS, members)
    on = craft_expected_exp(_CRAFT_GIFTS, members, tailor_made=True)
    assert on["box"]["value"] == 40
    assert not any(g["tailor_made"] for g in _craft_values(on).values())
    assert on["ev"] == pytest.approx(off["ev"])


def test_tailor_made_uses_weighted_box():
    members = [
        {"label": "A", "weight": 1.0, "present": {"百科事典": "ultraFavorite"}},
        {"label": "B", "weight": 3.0, "present": {"古典の詩集": "superFavorite"}},
    ]
    on = craft_expected_exp(_CRAFT_GIFTS, members, tailor_made=True)
    # B: 3 × 60 = 180 が A: 80 より大きい。好み無しは 3 × 20 = 60 < 90
    assert on["box"]["name"] == "古典の詩集" and on["box"]["value"] == 180
    values = _craft_values(on)
    assert values["百科事典"]["value"] == 90 and values["百科事典"]["label"] == "B"


@pytest.mark.parametrize("tier", [1, 2, 3])
def test_tailor_made_matches_simulation(tier):
    members = [
        {"label": "A", "weight": 1.0, "present": {"夏模様の浮き輪": "ultraFavorite"}}
    ]
    simulated, exact = _simulate_tier(tier, _CRAFT_GIFTS, members, tailor_made=True)
    assert simulated == pytest.approx(exact, rel=0.01)


def test_craft_skip_low_high_skips_only_plain():
    members = [
        {"label": "A", "weight": 1.0, "present": {"レースの枕": "superFavorite"}}
    ]
    on = craft_expected_exp(_CRAFT_GIFTS, members)
    off = craft_expected_exp(_CRAFT_GIFTS, members, skip_low={"high"})
    values = _craft_values(off)
    # 高級贈り物は大 (180) なら使い、中（好み無し 120）は使わない
    assert values["レースの枕"]["used"] and values["レースの枕"]["value"] == 180
    others = [v for n, v in values.items() if n in _HIGH_NAMES and n != "レースの枕"]
    assert others and all(not v["used"] and v["value"] == 0 for v in others)
    # 通常贈り物は変わらない
    assert values["百科事典"]["used"] and values["百科事典"]["value"] == 20
    assert off["ev"] < on["ev"]
    # 1・2次は高級贈り物が出ないので変わらない
    assert [t["ev"] for t in off["tiers"][:2]] == [t["ev"] for t in on["tiers"][:2]]


def test_craft_skip_low_high_favorite_tier_is_still_plain():
    # 高級贈り物の favorite は効果「中」（120）で好み無しと同じなので使わない
    members = [{"label": "A", "weight": 1.0, "present": {"レースの枕": "favorite"}}]
    values = _craft_values(craft_expected_exp(_CRAFT_GIFTS, members, skip_low={"high"}))
    assert not values["レースの枕"]["used"]


def test_craft_skip_low_both_without_favorites_gives_zero():
    members = [{"label": "A", "weight": 1.0, "present": {}}]
    result = craft_expected_exp(_CRAFT_GIFTS, members, skip_low={"normal", "high"})
    assert result["ev"] == 0
    assert all(n["pick"] == 0 for t in result["tiers"] for n in t["nodes"])


@pytest.mark.parametrize("tier", [1, 2, 3])
def test_craft_skip_low_matches_simulation(tier):
    # 出にくいノードだけが高い値だと標本の揺れが大きいので、複数のノードに散らす
    members = [
        {
            "label": "A",
            "weight": 1.0,
            "present": {
                "百科事典": "superFavorite",
                "古典の詩集": "favorite",
                "ゼリーズの枕": "ultraFavorite",
            },
        },
        {"label": "B", "weight": 1.0, "present": {"レースの枕": "ultraFavorite"}},
    ]
    simulated, exact = _simulate_tier(
        tier, _CRAFT_GIFTS, members, skip_low={"normal", "high"}
    )
    assert simulated == pytest.approx(exact, rel=0.01)


def test_nc_craft_exp_shows_total(_nc_db):
    assert callbacks.nc_craft_exp([], [], [], [], _USE_LOW, []) == []
    texts = _texts(html.Div(callbacks.nc_craft_exp([1, 2], [], [], [], _USE_LOW, [])))
    assert "製造1回あたりの期待値" in texts
    assert any(t.endswith(" EXP") for t in texts)
    assert "3次" in texts
    assert not any("選択ボックス" in t for t in texts)


def test_nc_craft_exp_tailor_made(monkeypatch, _nc_db):
    monkeypatch.setattr(callbacks, "load_gifts", lambda: _CRAFT_GIFTS)
    off = callbacks.nc_craft_exp([1, 2], [], [], [], _USE_LOW, [])
    on = callbacks.nc_craft_exp([1, 2], [], [], ["on"], _USE_LOW, [])
    off_total = _texts(off[0])[1]
    on_total = _texts(on[0])[1]
    assert float(on_total.split()[0]) > float(off_total.split()[0])
    # 見出し・説明の次に、選択ボックスの説明が入る
    note = _texts(on[2])[0]
    # A が百科事典を特大で好む → 選択ボックス 80、半分 40
    assert "Aに「百科事典」を贈って 80 EXP" in note
    assert "（40 EXP）" in note


def test_nc_craft_exp_tailor_made_without_gain(monkeypatch, _nc_db):
    monkeypatch.setattr(callbacks, "load_gifts", lambda: _CRAFT_GIFTS)
    monkeypatch.setattr(
        callbacks, "get_costume_present_map", lambda cid: {"百科事典": "favorite"}
    )
    on = callbacks.nc_craft_exp([1], [], [], ["on"], _USE_LOW, [])
    assert "期待値は変わりません" in _texts(on[2])[0]


def test_nc_craft_exp_skip_low(monkeypatch, _nc_db):
    monkeypatch.setattr(callbacks, "load_gifts", lambda: _CRAFT_GIFTS)
    on = callbacks.nc_craft_exp([1, 2], [], [], [], _USE_LOW, [])
    off = callbacks.nc_craft_exp([1, 2], [], [], [], [], [])
    on_total = float(_texts(on[0])[1].split()[0])
    off_total = float(_texts(off[0])[1].split()[0])
    assert 0 < off_total < on_total


def test_nc_craft_exp_tailor_made_box_unused(monkeypatch, _nc_db):
    # 通常贈り物を好物にしている衣装がいなくて、小を使わないとき
    monkeypatch.setattr(callbacks, "load_gifts", lambda: _CRAFT_GIFTS)
    monkeypatch.setattr(callbacks, "get_costume_present_map", lambda cid: {})
    on = callbacks.nc_craft_exp([1], [], [], ["on"], ["high"], [])
    note = _texts(on[2])[0]
    assert "どれも効果「小」にしかならない" in note
    assert "期待値は変わりません" in note
