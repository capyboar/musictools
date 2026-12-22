/* Capybara Lover PWA service worker */
'use strict';
var CACHE = 'capybara-lover-v1';

var PAGES = ['/', '/metronome/', '/tuner/', '/piano/'];
var ASSETS = ['/manifest.webmanifest', '/capybara.jpg', '/favicon.ico', '/apple-touch-icon.png',
  '/capy-audio.js', '/capy-pages.js', '/capy-spa.js'];
var SAMPLES = [
  '/piano/samples/A1.mp3',
  '/piano/samples/A2.mp3',
  '/piano/samples/A3.mp3',
  '/piano/samples/A4.mp3',
  '/piano/samples/A5.mp3',
  '/piano/samples/A6.mp3',
  '/piano/samples/A7.mp3',
  '/piano/samples/C1.mp3',
  '/piano/samples/C2.mp3',
  '/piano/samples/C3.mp3',
  '/piano/samples/C4.mp3',
  '/piano/samples/C5.mp3',
  '/piano/samples/C6.mp3',
  '/piano/samples/C7.mp3',
  '/piano/samples/C8.mp3',
  '/piano/samples/Ds1.mp3',
  '/piano/samples/Ds2.mp3',
  '/piano/samples/Ds3.mp3',
  '/piano/samples/Ds4.mp3',
  '/piano/samples/Ds5.mp3',
  '/piano/samples/Ds6.mp3',
  '/piano/samples/Ds7.mp3',
  '/piano/samples/Fs1.mp3',
  '/piano/samples/Fs2.mp3',
  '/piano/samples/Fs3.mp3',
  '/piano/samples/Fs4.mp3',
  '/piano/samples/Fs5.mp3',
  '/piano/samples/Fs6.mp3',
  '/piano/samples/Fs7.mp3'
];

var PAGE_SET = ['/', '/metronome', '/metronome/', '/tuner', '/tuner/', '/piano', '/piano/'];

function precacheOne(cache, url, required) {
  return fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' })).then(function (res) {
    if (!res || res.status !== 200) throw new Error('HTTP ' + (res && res.status) + ' ' + url);
    return cache.put(url, res);
  }).catch(function (err) {
    if (required) throw err;
    return null; // optional asset missing: keep going
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    var jobs = [];
    PAGES.forEach(function (u) { jobs.push(precacheOne(cache, u, true)); });
    SAMPLES.forEach(function (u) { jobs.push(precacheOne(cache, u, true)); });
    ASSETS.forEach(function (u) { jobs.push(precacheOne(cache, u, u.indexOf('/capy-') === 0)); });
    return Promise.all(jobs);
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    // only remove older caches that belong to this site's own worker (prefix before the version)
    var prefix = CACHE.replace(/v\d+$/, '');
    return Promise.all(keys.filter(function (k) { return k !== CACHE && k.indexOf(prefix) === 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function isCacheFirst(pathname) {
  if (pathname.indexOf('/piano/samples/') === 0) return true;
  if (pathname === '/capy-audio.js' || pathname === '/capy-pages.js' || pathname === '/capy-spa.js') return true; // versioned by CACHE name
  if (pathname === '/manifest.webmanifest') return true;
  return /\.(png|jpe?g|gif|webp|svg|ico)$/i.test(pathname);
}

function cacheFirst(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') cache.put(request, res.clone());
        return res;
      });
    });
  });
}

function normalizePage(pathname) {
  if (pathname === '/') return '/';
  return pathname.charAt(pathname.length - 1) === '/' ? pathname : pathname + '/';
}

function matchPage(cache, request, key) {
  return cache.match(key).then(function (hit) {
    if (hit) return hit;
    return cache.match(request, { ignoreSearch: true });
  });
}

function networkFirstPage(request, pathname) {
  var key = normalizePage(pathname);
  return caches.open(CACHE).then(function (cache) {
    return fetch(request).then(function (res) {
      if (res && res.status === 200 && res.type === 'basic' && !res.redirected) {
        var copy = res.clone();
        cache.put(key, copy);
      }
      if (res && res.status >= 500) {
        return matchPage(cache, request, key).then(function (hit) { return hit || res; });
      }
      return res;
    }).catch(function () {
      return matchPage(cache, request, key).then(function (hit) {
        return hit || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  var path = url.pathname;
  if (request.mode === 'navigate' || PAGE_SET.indexOf(path) !== -1) {
    if (PAGE_SET.indexOf(path) !== -1) {
      event.respondWith(networkFirstPage(request, path));
    }
    return; // other navigations: default network
  }
  if (isCacheFirst(path)) {
    event.respondWith(cacheFirst(request));
  }
});
