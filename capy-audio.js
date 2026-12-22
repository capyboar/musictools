/* Capybara Lover: one shared Web Audio engine for the whole single-page app.
   The AudioContext is created lazily INSIDE the first user gesture (never on page load,
   which is unsafe on iOS) and then kept alive across client-side tab switches, so it is
   already running before the first piano key / tone button tap on the next tab.

   v29 iOS recovery (atomic swap-on-running + silent <audio> route reclaim):
   - pointerdown / touchstart / mousedown / keydown NEVER close or rebuild the AudioContext.
     They only create it the first time and nudge a suspended one with resume().
   - After the page was backgrounded (or iOS interrupted audio), the engine is marked stale.
     The next reliable iOS activation gesture (touchend / mouseup / click) reclaims the iOS
     hardware route (tiny silent <audio> + audioSession ambient -> playback) and atomically
     swaps in a fresh AudioContext ONLY once the new one is confirmed 'running' (within 400 ms).
     If iOS rejects that gesture, the candidate is discarded, the old context stays untouched
     and stale stays true so the next touchend / click retries.
 */
(function(){
  'use strict';
  if(window.__capyAudio) return;
  var ctx=null, stale=false, micActive=false, everUnlocked=false;
  var srFlip=false; // v30
  var listeners=[];
  var silentAudio=null;

  function setSession(type){
    if(type!=='ambient') cancelSessionTimer(); // v30: an explicit session change wins over a pending restore
    if('audioSession' in navigator){ try{ navigator.audioSession.type=type; }catch(e){} }
  }
  function bounceSession(type){
    if('audioSession' in navigator){ try{ navigator.audioSession.type='auto'; navigator.audioSession.type=type; }catch(e){} }
  }
  function watch(c){
    try{ c.addEventListener('statechange', function(){ if(c===ctx && c.state==='interrupted') stale=true; }); }catch(e){}
  }
  function ensure(){
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC) return null;
    if(ctx && ctx.state==='closed'){ ctx=null; stale=true; }
    if(!ctx){
      try{ ctx=new AC(); watch(ctx); }catch(e){ ctx=null; }
      // v31: a freshly constructed AudioContext is never stale. A markStale() made while no context
      // existed (leaving /tuner/, backgrounding) must not make the next touchend
      // rebuild this brand-new context while the first piano note is still sounding.
      if(ctx) stale=false;
    }
    api.ctx=ctx;
    return ctx;
  }
  function closeCtx(c){
    if(!c || c.state==='closed') return;
    try{ var p=c.close(); if(p&&p.catch) p.catch(function(){}); }catch(e){}
  }
  function silentTick(c){
    try{ var b=c.createBuffer(1,1,22050), s=c.createBufferSource(); s.buffer=b; s.connect(c.destination); s.start(0); }catch(e){}
  }
  function resume(c){
    if(!c || c.state==='running' || c.state==='closed') return;
    try{ var p=c.resume(); if(p&&p.catch) p.catch(function(){}); }catch(e){}
  }
  // iOS hardware audio-route reclaim: Apple Keyboard dictation can sever Safari's output route while
  // the AudioContext still says 'running' and currentTime keeps ticking.
  function playSilentNudge(){
    if(silentAudio){
      try{ silentAudio.currentTime=0; }catch(e){}
      try{ var pr=silentAudio.play(); if(pr&&pr.catch) pr.catch(function(){}); }catch(e){}
    }
  }
  // v30 (WebKit #323104): an ambient -> playback cycle written back-to-back is collapsed by WebKit's
  // WebProcess into a no-op, so 'playback' is restored asynchronously ~40 ms later. Any pending
  // restore is cancelled first, and it never overrides the Tuner mic's 'play-and-record'.
  var audioSessionTimer=null;
  function cancelSessionTimer(){
    if(audioSessionTimer!==null){ clearTimeout(audioSessionTimer); audioSessionTimer=null; }
  }
  function cycleAudioSessionAsync(){
    if(!('audioSession' in navigator)) return;
    cancelSessionTimer();
    try{ navigator.audioSession.type='ambient'; }catch(e){}
    audioSessionTimer=setTimeout(function(){
      audioSessionTimer=null;
      try{
        if(micActive || navigator.audioSession.type==='play-and-record') return;
        navigator.audioSession.type='playback';
      }catch(e){}
      playSilentNudge();
    }, 40);
  }
  function reclaimIosAudioRoute(){
    cycleAudioSessionAsync();
    playSilentNudge();
  }
  try{
    silentAudio=new Audio('data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YSADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==');
    silentAudio.playsInline=true; silentAudio.setAttribute('playsinline','');
    silentAudio.preload='auto'; silentAudio.muted=false; silentAudio.volume=0.01; silentAudio.loop=false;
  }catch(e){ silentAudio=null; }

  // Synchronous, NON-DESTRUCTIVE unlock: call from any user gesture (pointerdown/touchstart/click/keydown).
  // Never closes or rebuilds an existing context (iOS does not accept pointerdown as a rebuild gesture).
  function unlock(){
    if(micActive) return ctx; // tuner microphone owns the audio session right now
    setSession('playback');
    var had=!!ctx && ctx.state!=='closed';
    var c=ensure();
    if(!c) return null;
    if(c.state==='interrupted') stale=true;
    if(c.state!=='running'){
      silentTick(c); // 1-sample silent buffer wakes the iOS audio hardware
      resume(c);
    } else if(!everUnlocked || !had){
      silentTick(c);
    }
    everUnlocked=true;
    api.ctx=c;
    return c;
  }

  // ---------- atomic swap-on-running rebuild ----------
  var rebuilding=false, lastSwapSuccessAt=-1e9, lastSwapFailAt=-1e9;
  function notifySwap(newCtx, oldCtx){
    listeners.slice().forEach(function(fn){ try{ fn(newCtx, oldCtx); }catch(e){} });
    try{ window.dispatchEvent(new CustomEvent('capy-audio-swap', {detail:{ctx:newCtx}})); }catch(e){}
  }
  function needsRecovery(){
    if(!ctx) return false;
    if(ctx.state==='closed') return true;
    if(stale) return true;
    return ctx.state!=='running';
  }
  // Must be called inside touchend / mouseup / click (reliable iOS activation) or another explicit click.
  function recoverOnGesture(force){
    if(micActive) return;
    if(rebuilding) return;
    if(!ctx) return; // nothing created yet: unlock() creates it inside the gesture
    if(!force && !needsRecovery()) return;
    var now=performance.now();
    if(!force && now-lastSwapSuccessAt<400) return; // touchend + click of the same tap
    if(!force && now-lastSwapFailAt<250) return;    // touchend + click of the same rejected tap
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC) return;
    rebuilding=true;
    var old=ctx;
    reclaimIosAudioRoute();
    var cand=null;
    // v30 (WebKit #335814): alternate 44100 / 48000 on rebuilds so Safari allocates a fresh output pipeline
    srFlip=!srFlip;
    try{ cand=new AC({ sampleRate: srFlip ? 44100 : 48000 }); }catch(e){ cand=null; }
    if(!cand){ try{ cand=new AC(); }catch(e){ cand=null; } }
    if(!cand){ rebuilding=false; stale=true; lastSwapFailAt=performance.now(); return; }
    var settled=false;
    function settle(){
      if(settled) return;
      settled=true;
      rebuilding=false;
      if(cand.state==='running'){
        if(ctx!==old || micActive){ // active context changed meanwhile (or mic took over): drop candidate
          closeCtx(cand);
          return;
        }
        ctx=cand; watch(cand); api.ctx=cand;
        silentTick(cand);
        stale=false;
        lastSwapSuccessAt=performance.now();
        if(old && old!==cand) closeCtx(old);
        notifySwap(cand, old);
      } else {
        // iOS rejected this gesture: discard the candidate, keep the old context untouched
        closeCtx(cand);
        stale=true;
        lastSwapFailAt=performance.now();
      }
    }
    if(cand.state!=='running'){
      try{ var rp=cand.resume(); if(rp&&rp.then) rp.then(function(){ if(cand.state==='running') settle(); }, function(){}); }catch(e){}
    }
    var polls=0;
    (function poll(){
      if(settled) return;
      if(cand.state==='running'){ settle(); return; }
      if(++polls>=8){ settle(); return; }
      setTimeout(poll, 50);
    })();
    setTimeout(settle, 400);
  }
  // Rebuild requested by a page (reference-tone click etc.). Never destructive: starts the atomic
  // swap and returns the CURRENT context, which stays valid until the candidate is running.
  function rebuild(){
    recoverOnGesture(true);
    return ctx;
  }
  function markStale(){ stale=true; } // remembered even when no context exists yet
  function teardown(){
    closeCtx(ctx);
    ctx=null; stale=false; api.ctx=null;
    if(!micActive) setSession('auto');
  }

  function metroBackgroundPlaying(){
    try{ var m=window.__capyMetroActive; return !!(m && m.playing && m.playing()); }catch(e){ return false; }
  }
  // v31: going to the background no longer marks the context stale by itself. Only an actually
  // interrupted / closed context is stale; otherwise the first touchend after returning would
  // swap (and close) a healthy context in the middle of a note.
  function interruptedOrClosed(){
    return !!ctx && (ctx.state==='interrupted' || ctx.state==='closed');
  }
  function onBackground(){
    if(micActive || metroBackgroundPlaying()) return;
    if(interruptedOrClosed()) stale=true;
  }
  window.addEventListener('pagehide', onBackground);

  document.addEventListener('visibilitychange', function(){
    if(document.hidden){ onBackground(); return; }
    if(!ctx) return;
    if(ctx.state==='interrupted') stale=true;
    if(!micActive) setSession('playback');
    if(everUnlocked && !micActive && ctx.state!=='running' && ctx.state!=='closed') resume(ctx);
  });
  // v31: returning from another app / lock screen only marks stale when the context really is
  // interrupted or closed. A healthy context is kept; a suspended one is resumed non-destructively.
  function onReturn(){
    if(document.visibilityState==='hidden') return;
    if(micActive || metroBackgroundPlaying()) return;
    if(interruptedOrClosed()) stale=true;
    if(everUnlocked && !micActive && ctx && ctx.state==='suspended') resume(ctx);
  }
  window.addEventListener('pageshow', onReturn);
  window.addEventListener('focus', onReturn);

  // Reliable iOS activation gestures only. NEVER pointerdown / touchstart.
  ['touchend','mouseup','click'].forEach(function(type){
    document.addEventListener(type, function(){ recoverOnGesture(false); }, true);
  });

  var api={
    ctx:null,
    ensure:ensure,
    unlock:unlock,
    rebuild:rebuild,
    recover:recoverOnGesture,
    resume:function(){ resume(ctx); },
    markStale:markStale,
    teardown:teardown,
    setSession:setSession,
    bounceSession:bounceSession,
    onSwap:function(fn){ if(typeof fn==='function' && listeners.indexOf(fn)<0) listeners.push(fn); },
    offSwap:function(fn){ var i=listeners.indexOf(fn); if(i>=0) listeners.splice(i,1); },
    setMicActive:function(v){ micActive=!!v; if(micActive) cancelSessionTimer(); },
    get micActive(){ return micActive; },
    get stale(){ return stale; },
    get rebuilding(){ return rebuilding; },
    get state(){ return ctx?ctx.state:null; },
    get unlocked(){ return everUnlocked; }
  };
  window.__capyAudio=api;
})();
