/* Capybara Lover single-page app shell:
   - client-side tab switching between /, /metronome/, /tuner/ and /piano/ (no reload, so the
     shared AudioContext unlocked by the tab tap stays open and running)
   - page lifecycle: unmount() the old page, swap <main>, mount() the new page */
(function(){
  'use strict';
  var ROUTES={
    '/':           {page:'home',      title:'Capybara Lover',             strip:'ONLINE',    nav:'/'},
    '/metronome/': {page:'metronome', title:'Metronome · Capybara Lover', strip:'METRONOME', nav:'/metronome'},
    '/tuner/':     {page:'tuner',     title:'Tuner · Capybara Lover',     strip:'TUNER',     nav:'/tuner'},
    '/piano/':     {page:'piano',     title:'Piano · Capybara Lover',     strip:'PIANO',     nav:'/piano'}
  };
  function normalize(pathname){
    var p=pathname.replace(/index\.html$/, '');
    if(p.charAt(p.length-1)!=='/') p+='/';
    return p;
  }
  function routeOf(pathname){ var p=normalize(pathname); return ROUTES[p] ? p : null; }

  var mainEl=document.querySelector('main');
  var stripEl=document.querySelector('.netstrip .st');
  var current=routeOf(location.pathname) || '/';
  var cache={};   // route -> Promise<{main, title}>
  var mounted=null;
  var navSeq=0;

  // ---------- templates ----------
  function snapshotCurrent(){
    cache[current]=Promise.resolve({main:mainEl.innerHTML});
  }
  function fetchRoute(route){
    if(cache[route]) return cache[route];
    cache[route]=fetch(route, {credentials:'same-origin'}).then(function(r){
      if(!r.ok) throw new Error('HTTP '+r.status);
      return r.text();
    }).then(function(html){
      var doc=new DOMParser().parseFromString(html, 'text/html');
      var m=doc.querySelector('main');
      if(!m) throw new Error('no <main> in '+route);
      return {main:m.innerHTML};
    }).catch(function(err){ delete cache[route]; throw err; });
    return cache[route];
  }
  function prefetchAll(){
    Object.keys(ROUTES).forEach(function(r){ if(r!==current) fetchRoute(r).catch(function(){}); });
  }

  // ---------- page lifecycle ----------
  function mountRoute(route){
    var page=ROUTES[route].page;
    mounted=page;
    if(page==='home'){ return; }
    var mod=window.__capyPages && window.__capyPages[page];
    if(mod && mod.mount) mod.mount();
  }
  var unmountedEarly=false; // v31: old page already unmounted inside the nav gesture
  function unmountRoute(){
    if(unmountedEarly){ unmountedEarly=false; mounted=null; return; }
    var mod=window.__capyPages && window.__capyPages[mounted];
    if(mod && mod.unmount){ try{ mod.unmount(); }catch(e){} }
    mounted=null;
  }
  function applyChrome(route){
    var R=ROUTES[route];
    document.body.setAttribute('data-page', R.page);
    document.title=R.title;
    if(stripEl) stripEl.textContent=R.strip;
    [].slice.call(document.querySelectorAll('.nav a')).forEach(function(a){
      var href=normalize(a.getAttribute('href') || '/');
      if(R.nav && href===normalize(R.nav)) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
    });
  }

  function show(route, tpl){
    unmountRoute();
    mainEl=document.querySelector('main');
    mainEl.innerHTML=tpl.main;
    applyChrome(route);
    current=route;
    mountRoute(route);
    try{ window.scrollTo(0, 0); }catch(e){}
  }

  function navigate(route, push){
    if(route===current && push){ return; }
    // v31: leaving /tuner/ marks the shared context stale inside tuner.unmount(). That used to run
    // only after the route fetch resolved, i.e. AFTER the nav tap's touchend/click recovery, so the
    // stale flag survived into /piano/ and the first piano key's release rebuilt (closed) the
    // context mid-note. Unmount the old page now, synchronously inside the nav click, and recover
    // right away while still inside that reliable gesture.
    if(mounted){
      unmountRoute();
      unmountedEarly=true;
      var A2=window.__capyAudio;
      if(A2 && A2.stale && A2.ctx && !A2.micActive && A2.recover) A2.recover(true);
    }
    var seq=++navSeq;
    fetchRoute(route).then(function(tpl){
      if(seq!==navSeq) return;
      if(push) history.pushState({capy:route}, '', route);
      show(route, tpl);
    }).catch(function(){
      // template unavailable (e.g. offline and not cached): fall back to a normal navigation
      location.href=route;
    });
  }

  // ---------- link interception ----------
  function linkRoute(a){
    if(!a || a.hasAttribute('download') || (a.target && a.target!=='' && a.target!=='_self')) return null;
    var url;
    try{ url=new URL(a.href, location.href); }catch(e){ return null; }
    if(url.origin!==location.origin) return null;
    return routeOf(url.pathname);
  }
  document.addEventListener('click', function(e){
    if(e.defaultPrevented || e.button!==0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a=e.target && e.target.closest ? e.target.closest('a[href]') : null;
    var route=linkRoute(a);
    if(!route) return;
    e.preventDefault();
    if(route===current){
      // tapping the current tab: nothing to switch, just make sure audio is awake
      if(window.__capyAudio) window.__capyAudio.unlock();
      return;
    }
    navigate(route, true);
  });

  // ---------- audio pre-warm on ANY gesture (tab taps included), synchronously in the gesture ----------
  function warm(e){
    var A=window.__capyAudio;
    if(!A) return;
    A.unlock();
  }
  ['pointerdown','touchstart','mousedown','keydown'].forEach(function(ev){
    document.addEventListener(ev, warm, {capture:true, passive:true});
  });
  document.addEventListener('click', function(e){
    // keyboard / assistive activation of a nav tab
    var a=e.target && e.target.closest ? e.target.closest('.nav a[href]') : null;
    if(a && window.__capyAudio) window.__capyAudio.unlock();
  }, {capture:true, passive:true});

  window.addEventListener('popstate', function(){
    var route=routeOf(location.pathname);
    if(!route){ location.reload(); return; }
    if(route===current) return;
    navigate(route, false);
  });

  // ---------- boot ----------
  try{ history.replaceState({capy:current}, '', location.href); }catch(e){}
  snapshotCurrent();
  applyChrome(current);
  mountRoute(current);
  if(document.readyState==='complete') setTimeout(prefetchAll, 300);
  else window.addEventListener('load', function(){ setTimeout(prefetchAll, 300); });

  window.__spa={ get route(){return current;}, navigate:function(r){ navigate(routeOf(r), true); }, routes:Object.keys(ROUTES) };

  if('serviceWorker' in navigator){ window.addEventListener('load', function(){ navigator.serviceWorker.register('/sw.js').catch(function(){}); }); }
})();
