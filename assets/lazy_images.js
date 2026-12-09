/*
 * 画面に近づいた画像だけを読み込む（Render の帯域対策）。
 *
 * 絆ランク管理の一覧は全衣装（約 280 件）の生徒画像を並べるので、src を付けて
 * 描くと開いただけで約 640KB を読み込む。そうした画像は src を付けずに URL を
 * data-src に入れて描き（callbacks._student_icon の lazy）、ここで画面に
 * 近づいたものから src を付ける。Dash の html.Img は loading="lazy" を渡せない
 * ため、IntersectionObserver で行う。
 */
(function () {
    'use strict';

    var SELECTOR = 'img[data-src]';

    function load(img) {
        var src = img.getAttribute('data-src');
        if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
    }

    // 画面の上下 800px 以内に入ったら読み込む（スクロールしても空白を見せない）。
    // IntersectionObserver が無いブラウザでは、すぐに読み込む。
    var observer = 'IntersectionObserver' in window
        ? new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                load(entry.target);
            });
        }, { rootMargin: '800px 0px' })
        : null;

    function each(node, fn) {
        if (node.nodeType !== 1) return;
        if (node.matches(SELECTOR)) fn(node);
        var imgs = node.querySelectorAll(SELECTOR);
        for (var i = 0; i < imgs.length; i++) fn(imgs[i]);
    }

    function watch(img) {
        if (observer) observer.observe(img);
        else load(img);
    }

    function unwatch(img) {
        if (observer) observer.unobserve(img);
    }

    new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
            if (m.type === 'attributes') {
                // React が同じ img を別の画像に使い回したとき。読み込み済みなら
                // すぐ差し替える（読み込み前なら監視中なので、近づいたときに読む）。
                if (m.target.hasAttribute('src')) load(m.target);
                return;
            }
            m.addedNodes.forEach(function (n) { each(n, watch); });
            m.removedNodes.forEach(function (n) { each(n, unwatch); });
        });
    }).observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-src'],
    });

    each(document.documentElement, watch);
})();
