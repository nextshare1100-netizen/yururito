// 投稿画面: 鍵を入れる → 一覧 → 書く・直す・消す
(function () {
  var api = window.YururitoApi;
  var $ = function (id) { return document.getElementById(id); };
  var views = ['v-setup', 'v-login', 'v-list', 'v-edit'];
  function show(id) { views.forEach(function (v) { $(v).hidden = v !== id; }); window.scrollTo(0, 0); }
  function msg(el, text, ok) { el.innerHTML = '<budoux-ja>' + esc(text) + '</budoux-ja>'; el.className = 'msg ' + (ok ? 'ok' : 'ng'); el.hidden = !text; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function day(iso) {
    var d = new Date(iso);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate());
  }
  function ymd(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function explain(e) {
    var m = (e && e.message) || '';
    var st = e && e.status;
    if (m === 'BADPASS') return 'パスワードが違います';
    if (m === 'NOPASS') return 'パスワードがまだ設定されていません。投稿用の鍵を入れてください';
    if (st === 401) return '鍵が違うか、期限が切れています。新しい鍵で入り、パスワードを設定し直してください';
    if (st === 403 && /rate limit/i.test(m)) return '操作が続いたため、少し時間をおいてからお試しください';
    if (st === 403 || st === 404) return 'この鍵では保存できません。鍵の設定をご確認ください';
    if (st === 409 || st === 422) return 'ほかの保存と重なりました。もう一度お試しください';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return '通信できませんでした。電波の良い所でもう一度お試しください';
    return 'うまくいきませんでした（' + (m || '原因不明') + '）';
  }

  if (!api || !api.configured) { show('v-setup'); return; }

  var posts = [];
  var cur = null;          // 編集中の記事
  var images = [];         // {path, thumb, url} 保存済み / {blob, small, url} これから送る
  var removed = [];        // 保存時に消す写真のパス

  // ---- ログイン
  $('f-login').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = this.querySelector('button'); b.disabled = true; msg($('m-login'), '');
    api.signIn($('pass').value).then(function () { $('pass').value = ''; return openList(); })
      .catch(function (e) { msg($('m-login'), explain(e)); })
      .then(function () { b.disabled = false; });
  });
  $('b-out').addEventListener('click', function () { api.signOut().then(function () { show('v-login'); }); });

  // ---- パスワードの設定
  $('b-pw').addEventListener('click', function () { $('f-pw').hidden = !$('f-pw').hidden; msg($('m-pw'), ''); });
  $('f-pw').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var a = $('pw1').value, c = $('pw2').value, b = this.querySelector('button');
    if (a.length < 10) { msg($('m-pw'), 'パスワードは10文字以上にしてください'); return; }
    if (a !== c) { msg($('m-pw'), '2つの入力が一致していません'); return; }
    b.disabled = true; msg($('m-pw'), '');
    api.setPassword(a).then(function () {
      $('pw1').value = $('pw2').value = '';
      msg($('m-pw'), '設定しました。1〜2分後から、このパスワードで入れます', true);
    }).catch(function (e) { msg($('m-pw'), explain(e)); }).then(function () { b.disabled = false; });
  });

  // ---- 一覧
  function openList(note) {
    show('v-list');
    msg($('m-list'), typeof note === 'string' ? note : '', true);
    $('list').innerHTML = '<p class="empty">読み込んでいます</p>';
    return api.listAll().then(function (rows) {
      posts = rows;
      if (!rows.length) { $('list').innerHTML = '<p class="empty">まだ記事がありません</p>'; return; }
      $('list').innerHTML = rows.map(function (p, i) {
        var im = (p.images || [])[0];
        var th = im ? ' style="background-image:url(\'' + esc(api.photoUrl(im.thumb || im.path, true)) + '\')"' : '';
        return '<button type="button" class="item" data-i="' + i + '"><span class="th"' + th + '></span><span>' +
          '<time>' + day(p.date) + '</time><strong><budoux-ja>' + esc(p.title) + '</budoux-ja></strong>' +
          '<span class="tag ' + p.category + '">' + (p.category === 'event' ? '開催予定イベント' : '活動記録') + '</span></span><span class="ar" aria-hidden="true">›</span></button>';
      }).join('');
    }).catch(function (e) { $('list').innerHTML = ''; msg($('m-list'), explain(e)); });
  }
  $('list').addEventListener('click', function (ev) {
    var b = ev.target.closest('.item'); if (b) openEdit(posts[+b.dataset.i]);
  });
  $('b-new').addEventListener('click', function () { openEdit(null); });
  $('b-back').addEventListener('click', function () { openList(); });

  // ---- 書く・直す
  function openEdit(p) {
    cur = p; removed = [];
    images = p ? (p.images || []).map(function (im) { return { path: im.path, thumb: im.thumb, url: api.photoUrl(im.thumb || im.path, true) }; }) : [];
    $('h-edit').textContent = p ? '記事を直す' : '新しい記事';
    document.querySelector('input[name=category][value=' + (p ? p.category : 'event') + ']').checked = true;
    var w = p ? null : wip();
    if (w && w.category) document.querySelector('input[name=category][value=' + w.category + ']').checked = true;
    $('title').value = p ? p.title : (w ? w.title : '');
    $('date').value = ymd(p ? new Date(p.date) : new Date());
    $('body').value = p ? p.body : (w ? w.body : '');
    $('b-save').textContent = p ? '更新する' : '公開する';
    $('b-del').hidden = !p; $('b-del').textContent = 'この記事を削除する'; $('b-del').dataset.sure = '';
    msg($('m-edit'), '');
    drawPhotos(); show('v-edit');
  }
  // 新しい記事の書きかけ（文章だけ）をこの端末に残す
  var WIP = 'yururito_wip';
  function wip() { try { return JSON.parse(localStorage.getItem(WIP) || 'null'); } catch (e) { return null; } }
  function keepWip() {
    if (cur) return;
    try {
      localStorage.setItem(WIP, JSON.stringify({
        category: document.querySelector('input[name=category]:checked').value,
        title: $('title').value, body: $('body').value
      }));
    } catch (e) {}
  }
  function clearWip() { try { localStorage.removeItem(WIP); } catch (e) {} }
  $('f-edit').addEventListener('input', keepWip);
  $('f-edit').addEventListener('change', keepWip);

  function drawPhotos() {
    var box = $('photos');
    [].slice.call(box.querySelectorAll('.ph')).forEach(function (n) { n.remove(); });
    var add = box.querySelector('.add');
    images.forEach(function (im, i) {
      var d = document.createElement('div'); d.className = 'ph';
      d.innerHTML = '<img src="' + esc(im.url) + '" alt=""><button type="button" data-i="' + i + '" aria-label="この写真を外す">×</button>';
      box.insertBefore(d, add);
    });
  }
  $('photos').addEventListener('click', function (ev) {
    var b = ev.target.closest('.ph button'); if (!b) return;
    var im = images.splice(+b.dataset.i, 1)[0];
    if (im.path) { removed.push(im.path); if (im.thumb) removed.push(im.thumb); }
    drawPhotos();
  });

  // 写真を縮めてJPEGにする（長辺 max px）
  function shrink(file, max, q) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file); var img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('写真を変換できませんでした')); }, 'image/jpeg', q);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('この写真は読み込めませんでした')); };
      img.src = url;
    });
  }
  $('file').addEventListener('change', function () {
    var files = [].slice.call(this.files || []); this.value = '';
    msg($('m-edit'), '');
    files.reduce(function (chain, f) {
      return chain.then(function () {
        return Promise.all([shrink(f, 1600, 0.82), shrink(f, 640, 0.8)]).then(function (r) {
          images.push({ blob: r[0], small: r[1], url: URL.createObjectURL(r[1]) }); drawPhotos();
        });
      });
    }, Promise.resolve()).catch(function (e) { msg($('m-edit'), e.message); });
  });

  $('f-edit').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = $('b-save'); var label = b.textContent; b.disabled = true; b.textContent = '保存しています'; msg($('m-edit'), '');
    var isNew = !cur;
    var id = cur ? cur.id : (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    var stamp = Date.now().toString(36);
    // まだ送っていない写真を順に送る
    images.forEach(function (im, i) {
      if (im.path) return;
      var base = id + '/' + stamp + '-' + i + '-' + Math.random().toString(36).slice(2, 7);
      im.path = api.upload(base + '.jpg', im.blob);
      im.thumb = api.upload(base + '_s.jpg', im.small);
    });
    Promise.resolve().then(function () {
      var d = $('date').value.split('-');
      var keep = cur ? new Date(cur.date) : new Date();
      var when = new Date(+d[0], +d[1] - 1, +d[2], keep.getHours(), keep.getMinutes());
      return api.save({
        id: id,
        title: $('title').value.trim(),
        category: document.querySelector('input[name=category]:checked').value,
        date: when.toISOString(),
        body: $('body').value.replace(/\r\n/g, '\n').trim(),
        images: images.map(function (im) { return { path: im.path, thumb: im.thumb }; }),
        published: true
      }, isNew, removed);
    }).then(function () {
      removed = [];
      if (isNew) clearWip();
      return openList(isNew ? '公開しました。サイトには1〜2分で反映されます' : '更新しました。サイトには1〜2分で反映されます');
    }).catch(function (e) { msg($('m-edit'), explain(e)); })
      .then(function () { b.disabled = false; b.textContent = label; });
  });

  // 削除は2回押して確定
  $('b-del').addEventListener('click', function () {
    var b = this;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'もう一度押すと削除します（元に戻せません）'; return; }
    b.disabled = true;
    api.remove(cur).then(function () { return openList('削除しました。サイトには1〜2分で反映されます'); })
      .catch(function (e) { msg($('m-edit'), explain(e)); })
      .then(function () { b.disabled = false; });
  });

  api.session().then(function (s) { s ? openList() : show('v-login'); }).catch(function () { show('v-login'); });
})();
