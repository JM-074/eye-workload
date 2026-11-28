/* 单据采集统计 · 离线缓存（v2 · 支持 https 子目录部署）
   ★ v2 关键修复：导航请求改为「网络优先」。
   v1 对所有同源 GET 一律 cache-first，覆盖上传新版 index.html 后，
   老用户手机会一直命中旧缓存、拿不到新版——部署到静态托管后这是最隐蔽的坑。
   现在：联网时导航总是取最新 index.html（并顺手回写缓存），断网才回退缓存；
   图标/manifest 等静态资源仍 cache-first，离线可用。
   以后每发新版，把 CACHE 名里的版本号 +1 即可让旧缓存整体失效。 */
const CACHE = 'doc-ocr-ios-v2';
const ASSETS = [
  './', './index.html', './manifest.webmanifest',
  './apple-touch-icon.png', './icon-192.png', './icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                 // OCR 请求（POST）不缓存
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;  // 跨域（OCR 中转）交给网络

  // ① 导航 / index.html：网络优先，保证覆盖上传后用户能拿到新版
  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    e.respondWith(
      fetch(req).then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then(c => {
            c.put(req, copy);
            try { c.put('./index.html', res.clone()); } catch (err) {}
          });
        }
        return res;
      }).catch(async () => {
        return (await caches.match(req)) || (await caches.match('./index.html')) ||
               new Response('离线且无缓存，请联网后重试', { status: 503,
                 headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      })
    );
    return;
  }

  // ② 其余同源静态资源：缓存优先，离线可用
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res && res.status === 200 && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
