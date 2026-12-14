// 記事と写真のやり取りをここ1か所にまとめる
// 読む: サイトと同じ場所にある data/posts.json
// 書く: GitHub のリポジトリに、記事と写真を1回の保存でまとめて入れる
(function () {
  var cfg = window.YURURITO_CONFIG || {};
  var DATA = cfg.data || 'data/posts.json';
  var PHOTOS = cfg.photos || 'photos';
  var BRANCH = cfg.branch || 'main';
  var configured = !!(cfg.owner && cfg.repo && cfg.owner.indexOf('ここに') !== 0 && cfg.repo.indexOf('ここに') !== 0);
  var API = 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo;
  var RAW = 'https://raw.githubusercontent.com/' + cfg.owner + '/' + cfg.repo + '/' + BRANCH + '/';
  var KEY = 'yururito_key';
  var LEGACY = 'data/legacy.json';
  var KEYFILE = 'data/key.json';   // 鍵をパスワードで暗号化したもの
  var pending = {};   // これから送る写真  パス → Blob
  var fresh = {};     // 送ったばかりの写真  パス → 端末内のURL（サイトに反映されるまでの表示用）
  var cache = null;

  function token() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function err(status, text) { var e = new Error(text || ('HTTP ' + status)); e.status = status; return e; }
  function gh(method, path, body, raw, tk) {
    return fetch(API + path, {
      method: method, cache: 'no-store',
      headers: {
        'Accept': raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'Authorization': 'Bearer ' + (tk || token()),
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw err(r.status, t.slice(0, 200)); });
      return raw ? r.text() : r.json();
    });
  }
  function sortByDate(list) {
    return list.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }
  function base64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1]); };
      fr.onerror = function () { reject(new Error('写真を読み込めませんでした')); };
      fr.readAsDataURL(blob);
    });
  }
  // いまのリポジトリの先頭と、そこにある記事の一覧を取る
  function head() {
    return gh('GET', '/git/ref/heads/' + BRANCH).then(function (ref) {
      var sha = ref.object.sha;
      return gh('GET', '/git/commits/' + sha).then(function (c) {
        return gh('GET', '/contents/' + DATA + '?ref=' + sha, null, true)
          .then(function (t) { return JSON.parse(t || '[]'); }, function (e) { if (e.status === 404) return []; throw e; })
          .then(function (posts) { return { sha: sha, tree: c.tree.sha, posts: posts }; });
      });
    });
  }
  // 記事の書き換え・写真の追加と削除を、1回の保存にまとめる
  function commit(message, change, addPaths, delPaths, extra) {
    var shas = {};
    var up = addPaths.reduce(function (chain, p) {
      return chain.then(function () { return base64(pending[p]); })
        .then(function (b64) { return gh('POST', '/git/blobs', { content: b64, encoding: 'base64' }); })
        .then(function (r) { shas[p] = r.sha; });
    }, Promise.resolve());
    function attempt(n) {
      return head().then(function (h) {
        var posts = change(h.posts);
        var tree = addPaths.map(function (p) { return { path: p, mode: '100644', type: 'blob', sha: shas[p] }; });
        tree.push({ path: DATA, mode: '100644', type: 'blob', content: JSON.stringify(posts, null, 1) + '\n' });
        (extra || []).forEach(function (x) { tree.push({ path: x.path, mode: '100644', type: 'blob', content: x.content }); });
        var del = delPaths.length
          ? gh('GET', '/git/trees/' + h.tree + '?recursive=1').then(function (t) {
              var have = {}; t.tree.forEach(function (x) { have[x.path] = 1; });
              delPaths.forEach(function (p) { if (have[p]) tree.push({ path: p, mode: '100644', type: 'blob', sha: null }); });
            })
          : Promise.resolve();
        return del.then(function () { return gh('POST', '/git/trees', { base_tree: h.tree, tree: tree }); })
          .then(function (t) { return gh('POST', '/git/commits', { message: message, tree: t.sha, parents: [h.sha] }); })
          .then(function (c) { return gh('PATCH', '/git/refs/heads/' + BRANCH, { sha: c.sha }); })
          .then(function () { cache = posts; return posts; }, function (e) {
            // ほかの人の保存と重なったときは、最新を取り直してやり直す
            if (e.status === 422 && n < 3) return attempt(n + 1);
            throw e;
          });
      });
    }
    return up.then(function () { return attempt(1); }).then(function (posts) {
      addPaths.forEach(function (p) { fresh[p] = URL.createObjectURL(pending[p]); delete pending[p]; });
      return posts;
    });
  }
  // ---- パスワードで鍵を暗号化・復号する（AES-GCM、鍵の導出は PBKDF2）
  var ITER = 600000;
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(str) { var s = atob(str), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function derive(pw, salt, iter) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function lock(text, pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    return derive(pw, salt, ITER).then(function (k) { return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(text)); })
      .then(function (ct) { return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }; });
  }
  function unlock(box, pw) {
    return derive(pw, unb64(box.salt), box.iter).then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, k, unb64(box.ct)); })
      .then(function (pt) { return new TextDecoder().decode(pt); }, function () { throw err(0, 'BADPASS'); });
  }
  function check(key) {
    return gh('GET', '/git/ref/heads/' + BRANCH, null, false, key).then(function () {
      try { localStorage.setItem(KEY, key); } catch (e) {}
      return true;
    });
  }

  function photoPaths(post) {
    var out = [];
    (post.images || []).forEach(function (im) { out.push(im.path); if (im.thumb) out.push(im.thumb); });
    return out;
  }

  window.YururitoApi = {
    ready: true,
    configured: configured,
    // ---- サイト側（鍵なしで読む）
    listPublished: function () {
      if (cache) return Promise.resolve(cache);
      // 投稿画面で書いた記事と、旧サイトから引き継いだ記事（data/legacy.json）を合わせて日付順に並べる
      var old = fetch(LEGACY, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      return fetch(DATA, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw err(r.status);
        return r.json();
      }).then(function (list) {
        return old.then(function (o) { cache = sortByDate(list.concat(o).filter(function (p) { return p.published !== false; })); return cache; });
      });
    },
    get: function (id) {
      return this.listPublished().then(function (list) {
        for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
        return null;
      });
    },
    photoUrl: function (path, latest) {
      if (fresh[path]) return fresh[path];
      return latest ? RAW + path : path;
    },
    // ---- 投稿画面側（鍵を使う）
    listAll: function () { return head().then(function (h) { return sortByDate(h.posts); }); },
    upload: function (name, blob) { var p = PHOTOS + '/' + name; pending[p] = blob; return p; },
    save: function (row, isNew, removedPaths) {
      var add = photoPaths(row).filter(function (p) { return pending[p]; });
      return commit((isNew ? '記事を公開: ' : '記事を更新: ') + row.title, function (posts) {
        var out = posts.filter(function (p) { return p.id !== row.id; });
        out.push(row);
        return sortByDate(out);
      }, add, removedPaths || []).then(function () { return row; });
    },
    remove: function (post) {
      return commit('記事を削除: ' + post.title, function (posts) {
        return posts.filter(function (p) { return p.id !== post.id; });
      }, [], photoPaths(post));
    },
    session: function () { return Promise.resolve(token() ? { ok: true } : null); },
    // 入力が GitHub の鍵ならそのまま使い、それ以外はパスワードとして鍵を取り出す
    signIn: function (input) {
      input = String(input || '').trim();
      if (/^(github_pat_|ghp_)/.test(input)) return check(input);
      return fetch(KEYFILE, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw err(0, 'NOPASS');
        return r.json();
      }).then(function (box) { return unlock(box, input); }).then(check);
    },
    setPassword: function (pw) {
      return lock(token(), pw).then(function (box) {
        return commit('パスワードを設定', function (posts) { return posts; }, [], [], [{ path: KEYFILE, content: JSON.stringify(box) + '\n' }]);
      });
    },
    signOut: function () { try { localStorage.removeItem(KEY); } catch (e) {} return Promise.resolve(); }
  };
})();
