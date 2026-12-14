// 公開ページ側: 記事を読み込んでトップと記事ページに出す。読めなかったときはHTMLに書いてある内容のまま
(function () {
  var api = window.YururitoApi;
  var CHEV = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 1.8 8.4 6 4 10.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var COLORS = ['yellow', 'orange', 'green', 'blue', 'coral'];
  var LABEL = { event: '開催予定イベント', record: '活動記録' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 途中で折りたくない語は1かたまりにする
  var KEEP = ['おしゃべりデイ', 'ホームスクール', 'ゆるりと', '行き渋り'];
  function ja(s) {
    KEEP.forEach(function (w) { s = s.split(w).join('<span class="nb">' + w + '</span>'); });
    return '<budoux-ja>' + s + '</budoux-ja>';
  }
  function day(iso) {
    var d = new Date(iso);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate());
  }
  function img(post, i, small) {
    var im = (post.images || [])[i || 0];
    if (!im) return '';
    return api.photoUrl(small && im.thumb ? im.thumb : im.path);
  }
  function excerpt(body) {
    var t = String(body || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
    return t.length > 150 ? t.slice(0, 150) + '…' : t;
  }
  function btn(color) {
    return '<span class="btn" style="--c:var(--' + color + ')"><span class="btn-t">詳しくみる</span><span class="knob">' + CHEV + '</span></span>';
  }
  function link(p) { return 'post.html?id=' + encodeURIComponent(p.id); }

  function renderEvents(list) {
    var box = document.querySelector('.ev-grid');
    if (!box || !list.length) return;
    var a = list[0];
    var flyer = img(a, 0, true);
    var html = '<a class="ev-main' + (flyer ? '' : ' noflyer') + '" href="' + link(a) + '">' +
      (flyer ? '<span class="ev-flyer"><img src="' + esc(flyer) + '" alt=""></span>' : '') +
      '<span class="ev-txt"><time class="date">' + day(a.date) + '</time><strong class="ev-title">' + ja(esc(a.title)) + '</strong></span>' +
      btn('coral') + '</a>';
    var rows = list.slice(1, 4).map(function (e) {
      var th = img(e, 0, true);
      return '<a class="ev-row' + (th ? ' has-th' : '') + '" href="' + link(e) + '">' +
        (th ? '<span class="ev-th"><img src="' + esc(th) + '" alt="" loading="lazy"></span>' : '') +
        '<span class="ev-rt"><time class="date">' + day(e.date) + '</time><strong>' + ja(esc(e.title)) + '</strong></span>' +
        '<span class="knob">' + CHEV + '</span></a>';
    }).join('');
    box.innerHTML = html + '<div class="ev-side"><div class="ev-list">' + rows + '</div>' +
      (list.length > 4 ? '<a class="more" href="post.html?list=event">こちらもチェック！</a>' : '') + '</div>';
  }

  function card(r, i) {
    var c = COLORS[i % 5];
    var ph = img(r, 0, true);
    return '<article class="rec' + (ph ? '' : ' noimg') + '" style="--c:var(--' + c + ')' + (c === 'coral' ? ';--t:#fff' : '') + '"><a href="' + link(r) + '">' +
      '<header class="rec-head"><time class="date">' + day(r.date) + '</time><h3>' + ja(esc(r.title)) + '</h3></header>' +
      '<div class="rec-body">' + (ph ? '<img class="rec-img" src="' + esc(ph) + '" alt="" loading="lazy">' : '') +
      '<p>' + ja(esc(excerpt(r.body))) + '</p>' + btn(c) + '</div></a></article>';
  }
  function renderRecords(list) {
    var box = document.querySelector('.rec-list');
    if (!box || !list.length) return;
    box.innerHTML = list.slice(0, 6).map(card).join('');
    var more = document.querySelector('#record > .more');
    if (more) { more.href = 'post.html?list=record'; more.style.display = list.length > 6 ? '' : 'none'; }
  }

  // 本文: 空行で段落、改行はそのまま、URLは押せるリンクに
  function bodyHtml(text) {
    return String(text || '').split(/\n{2,}/).map(function (para) {
      var h = esc(para.trim()).replace(/\n/g, '<br>')
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
      return h ? '<p>' + ja(h) + '</p>' : '';
    }).join('');
  }
  function renderPost(p) {
    var box = document.getElementById('post');
    document.title = p.title + ' | ゆるりと';
    var photos = (p.images || []).map(function (im, i) {
      return '<img src="' + esc(api.photoUrl(im.path)) + '" alt=""' + (i ? ' loading="lazy"' : '') + '>';
    }).join('');
    box.innerHTML = '<a class="post-cat" href="post.html?list=' + esc(p.category) + '">' + LABEL[p.category] + '</a>' +
      '<time class="date">' + day(p.date) + '</time><h1>' + ja(esc(p.title)) + '</h1>' +
      '<div class="post-body">' + bodyHtml(p.body) + '</div>' +
      (photos ? '<div class="post-photos">' + photos + '</div>' : '') +
      '<a class="post-back" href="index.html#' + esc(p.category) + '"><span class="knob">' + CHEV + '</span>' + LABEL[p.category] + 'へ戻る</a>';
  }
  function renderList(cat, all) {
    var box = document.getElementById('post');
    var list = all.filter(function (p) { return p.category === cat; });
    document.title = LABEL[cat] + ' | ゆるりと';
    box.className = 'post is-list';
    box.innerHTML = '<h1>' + LABEL[cat] + '</h1><div class="rec-list">' + list.map(card).join('') + '</div>' +
      '<a class="post-back" href="index.html#' + cat + '"><span class="knob">' + CHEV + '</span>トップへ戻る</a>';
  }
  function fail(msg) {
    var box = document.getElementById('post');
    if (box) box.innerHTML = '<p class="post-msg">' + msg + '</p><a class="post-back" href="index.html"><span class="knob">' + CHEV + '</span>トップへ戻る</a>';
  }

  var isPost = !!document.getElementById('post');
  if (!api || !api.ready) { if (isPost) fail('記事を読み込めませんでした'); return; }

  if (isPost) {
    var q = new URLSearchParams(location.search);
    if (q.get('list') === 'event' || q.get('list') === 'record') {
      api.listPublished().then(function (all) { renderList(q.get('list'), all); }).catch(function () { fail('記事を読み込めませんでした'); });
    } else if (q.get('id')) {
      api.get(q.get('id')).then(function (p) { if (p) renderPost(p); else fail('この記事は見つかりませんでした'); })
        .catch(function () { fail('記事を読み込めませんでした'); });
    } else { fail('この記事は見つかりませんでした'); }
    return;
  }

  api.listPublished().then(function (all) {
    renderEvents(all.filter(function (p) { return p.category === 'event'; }));
    renderRecords(all.filter(function (p) { return p.category === 'record'; }));
  }).catch(function () { /* 読めないときはHTMLに書いてある内容のまま */ });
})();
