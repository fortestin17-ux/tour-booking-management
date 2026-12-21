/* Demo mode switch. Runs before the app. When /api/public-config is missing or has no Supabase settings,
   the app has no backend, so /api/log and /api/v2/* requests are answered in the browser by
   src/lib/demoBackend.js (data in localStorage). With a configured backend this file changes nothing. */
(function () {
  var native = window.fetch.bind(window);
  var demo = native('/api/public-config', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : {}; })
    .catch(function () { return {}; })
    .then(function (c) { return !(c && c.supabaseUrl && c.supabaseAnonKey); });
  window.__isDemo = demo;
  var backend = null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
    if (!/^\/api\/(log|v2\/|public-config)/.test(path)) return native(input, init);
    return demo.then(function (isDemo) {
      if (!isDemo) return native(input, init);
      backend = backend || import('/src/lib/demoBackend.js');
      return backend.then(function (m) { return m.handle(path, input, init); });
    });
  };
  demo.then(function (isDemo) {
    if (!isDemo) return;
    document.addEventListener('DOMContentLoaded', function () {
      var btn = document.getElementById('loginBtn');
      if (!btn || document.getElementById('demoHint')) return;
      var d = document.createElement('div');
      d.id = 'demoHint';
      d.style.cssText = 'text-align:center;font-size:13px;margin-top:10px;opacity:.8';
      d.textContent = 'Demo mode: sign in as admin / admin1234, manager / manager1234 or staff / staff1234. Data stays in this browser.';
      btn.parentNode.insertBefore(d, btn.nextSibling);
      var g = document.getElementById('lv2-google-btn');
      if (g) g.style.display = 'none';
    });
  });
})();
