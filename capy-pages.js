/* Capybara Lover SPA page modules (from v17 page scripts, adapted to mount/unmount on the shared audio engine) */
window.__capyPages=window.__capyPages||{};

(function(){
  window.__capyPages=window.__capyPages||{};
  window.__capyPages.piano={mount:function(){

  // ---- SPA lifecycle: remember document/window listeners + observers so unmount() can remove them ----
  var __off=[], __ro=null;
  function __on(t, type, fn, opts){ t.addEventListener(type, fn, opts); __off.push(function(){ t.removeEventListener(type, fn, opts); }); }
  var KEY_OCT='capybara.piano.octave.v3', KEY_SUS='capybara.piano.sustain';   // new octave key: 3-row layout starts fresh at its default
  var kb=document.getElementById('kb'), readout=document.getElementById('readout'),
      octLabel=document.getElementById('octLabel'), octDown=document.getElementById('octDown'), octUp=document.getElementById('octUp'),
      susBtn=document.getElementById('sustain'), statusEl=document.getElementById('sndStatus');

  var NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  var WHITE=[0,2,4,5,7,9,11];
  // computer keyboard -> semitone offset from base C
  var KEYMAP={a:0,w:1,s:2,e:3,d:4,f:5,t:6,g:7,y:8,h:9,u:10,j:11,k:12,o:13,l:14,p:15,';':16,"'":17};
  var KEYLABEL={}; Object.keys(KEYMAP).forEach(function(k){ KEYLABEL[KEYMAP[k]]=k.toUpperCase(); });

  var sustain=false;
  try{ sustain=localStorage.getItem(KEY_SUS)==='1'; }catch(e){}
  try{ localStorage.removeItem('capybara.piano.tone'); }catch(e){}
  function save(){ try{ localStorage.setItem(KEY_OCT,String(baseOct)); localStorage.setItem(KEY_SUS,sustain?'1':'0'); }catch(e){} }

  function baseMidi(){ return 12*(baseOct+1); } // C4 = 60
  function midiName(m){ return NAMES[m%12]+(Math.floor(m/12)-1); }

  // Layout modes (number of rows):
  //  3 = narrow screens (<700px, e.g. iPhone portrait): three stacked rows, each C..C (one octave + C): C(n), C(n+1), C(n+2)
  //  2 = iPad / touch tablets (width >=700px, shorter screen side >=600px, touch input): two stacked rows,
  //      each spanning two octaves + C: top C(n)..C(n+2), bottom C(n+2)..C(n+4)  (lower notes on top, like the 3-row layout)
  //  1 = desktop / mouse (and short landscape phones): one row spanning two octaves + C
  function touchTablet(){
    var coarse=false;
    try{ coarse=!!(window.matchMedia && (matchMedia('(any-pointer: coarse)').matches || matchMedia('(pointer: coarse)').matches)); }catch(e){}
    var touch=(navigator.maxTouchPoints||0)>1;
    var ua=navigator.userAgent||'';
    var ipadUA=/iPad/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints||0)>1); // iPadOS 13+ reports as Mac
    return coarse || touch || ipadUA;
  }
  function layoutMode(){
    var w=window.innerWidth, h=window.innerHeight;
    if(w < 700) return 3;
    if(Math.min(w,h) >= 600 && touchTablet()) return 2;
    return 1;
  }
  function maxOctFor(mode){ return mode===3 ? 5 : (mode===2 ? 4 : 6); } // top base C so the last row ends at C8
  function maxOct(){ return maxOctFor(layoutMode()); }
  var layout=layoutMode();
  var baseOct = layout===1 ? 4 : 3, keys=[];   // desktop C4; stacked mobile C3 -> C3..C6; iPad C3 -> C3-C5 / C5-C7
  try{ var so=parseInt(localStorage.getItem(KEY_OCT),10); if(so>=1&&so<=6) baseOct=so; }catch(e){}
  if(baseOct>maxOctFor(layout)) baseOct=maxOctFor(layout);
  var isStacked=(layout===3);

  function buildRow(row, from, to){
    var semis=[];
    for(var s=from;s<=to;s++) if(WHITE.indexOf(s%12)>=0) semis.push(s);
    var n=semis.length, ww=100/n, bw=ww*0.6;
    var idxOf={};
    semis.forEach(function(sm,idx){
      var el=document.createElement('div');
      el.className='key white'; el.style.left=(idx*ww)+'%'; el.style.width=ww+'%';
      el.dataset.off=sm;
      if(sm%12===0){ el.dataset.cname='C'+(baseOct+sm/12); }   // v33: labels drawn by CSS ::after, no DOM text nodes under the finger
      if(KEYLABEL[sm]!==undefined){ el.dataset.kbd=KEYLABEL[sm]; }
      row.appendChild(el); idxOf[sm]=idx;
      keys.push({off:sm, el:el, black:false});
    });
    for(var sm=from; sm<to; sm++){
      if([1,3,6,8,10].indexOf(sm%12)<0) continue;
      var li=idxOf[sm-1]; if(li===undefined) continue;
      var el2=document.createElement('div');
      el2.className='key black';
      el2.style.left=((li+1)*ww - bw/2)+'%'; el2.style.width=bw+'%';
      el2.dataset.off=sm;
      if(KEYLABEL[sm]!==undefined){ el2.dataset.kbd=KEYLABEL[sm]; }
      row.appendChild(el2);
      keys.push({off:sm, el:el2, black:true});
    }
  }
  function build(){
    kb.innerHTML=''; keys=[];
    layout=layoutMode();
    isStacked=(layout===3);
    kb.classList.toggle('stacked', layout===3);
    kb.classList.toggle('duo', layout===2);
    var r1=document.createElement('div'); r1.className='kb';
    kb.appendChild(r1);
    if(layout===3){
      buildRow(r1, 0, 12);            // C(n)  ..C(n+1)
      var r2=document.createElement('div'); r2.className='kb';
      kb.appendChild(r2);
      buildRow(r2, 12, 24);           // C(n+1)..C(n+2)
      var r3=document.createElement('div'); r3.className='kb';
      kb.appendChild(r3);
      buildRow(r3, 24, 36);           // C(n+2)..C(n+3)
    } else if(layout===2){
      buildRow(r1, 0, 24);            // C(n)  ..C(n+2)
      var d2=document.createElement('div'); d2.className='kb';
      kb.appendChild(d2);
      buildRow(d2, 24, 48);           // C(n+2)..C(n+4)
    } else {
      buildRow(r1, 0, 24);            // C(n)..C(n+2)
    }
    refreshActive();
  }
  function keyFor(m){
    var off=m-baseMidi();
    for(var i=0;i<keys.length;i++) if(keys[i].off===off) return keys[i].el;
    return null;
  }

  // ---------- audio ----------
  var A=window.__capyAudio;
  var ctx=null, master=null, noiseBuf=null, voices={}, graphId=0, graphCtx=null;
  // iOS: another app using the mic interrupts our AudioContext; resuming it can stay silent.
  // Mark stale and rebuild a fresh context inside the next tap, re-decoding from cached bytes.
  var audioStale=false;
  function anyHeld(){ for(var k in held){ if(held[k]>0) return true; } return false; }
  function bounceSession(){
    if('audioSession' in navigator){ try{ navigator.audioSession.type='auto'; navigator.audioSession.type='playback'; }catch(e){} }
  }
  // v29: the shared context was atomically replaced by capy-audio.js (confirmed running). Move the
  // piano graph onto it; held notes simply sound again on the next press.
  function onAudioSwap(newCtx){
    if(!newCtx) return;
    voices={}; sustained={};
    ctx=newCtx; master=null; buildGraph();
    audioStale=false;
    refreshActive();
  }

  // iOS Safari: after microphone use (tuner) the audio session can stay in
  // play-and-record mode (routed to the earpiece / silenced by the ringer switch).
  // Switching back to 'playback' restores loudspeaker output.
  function playbackSession(){
    if('audioSession' in navigator){ try{ navigator.audioSession.type='playback'; }catch(e){} }
  }
  // The piano output chain lives on the shared context and is reused across tab switches.
  function buildGraph(){
    ctx=A.ensure();
    if(!ctx) return;
    var shared=window.__capyPianoGraph;
    if(shared && shared.ctx===ctx){
      master=shared.master; graphCtx=ctx;
    } else {
    graphId++;
    var comp=ctx.createDynamicsCompressor();
    comp.threshold.value=-12; comp.knee.value=18; comp.ratio.value=6; comp.attack.value=0.003; comp.release.value=0.25;
    master=ctx.createGain(); master.gain.value=1.0;
    master.connect(comp); comp.connect(ctx.destination);
    window.__capyPianoGraph={ctx:ctx, master:master};
    graphCtx=ctx;
    }
    noiseBuf=ctx.createBuffer(1, Math.floor(ctx.sampleRate*0.08), ctx.sampleRate);
    var d=noiseBuf.getChannelData(0); for(var i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    voices={};
    // v26: Decoded AudioBuffers are not tied to one context OR one sample rate: an
    // AudioBufferSourceNode resamples a buffer to the context's rate automatically. iOS changes
    // the context sample rate (e.g. 44100 <-> 48000) after tuner-mic use or when Bluetooth
    // headphones connect/disconnect, so NEVER wipe PC.buffers here: the first key after a rebuild
    // must always play real grand-piano samples instead of the synth fallback.
    buffersSampleRate=PC.buffersSampleRate=ctx.sampleRate; // informational only
    if(Object.keys(buffers).length===SAMPLES.length) decodedGraph=graphId;
    decodeAll(); // decode any samples not decoded yet, from cached raw bytes (no network)
  }
  // Synchronous unlock: must run inside the user gesture (pointerdown/touchstart/keydown).
  // Uses the ONE shared AudioContext (window.__capyAudio), which a top-nav tap has normally
  // already unlocked, so the first key sounds immediately at full volume.
  function unlock(){
    if(ctx && ctx.state==='closed'){ ctx=null; master=null; graphCtx=null; }
    // v29: never close/rebuild the shared context on pointerdown/touchstart (not an iOS rebuild gesture);
    // capy-audio.js atomically swaps in a fresh context on touchend / mouseup / click and notifies onSwap.
    if(ctx && (audioStale || ctx.state==='interrupted' || A.stale)) audioStale=true;
    A.unlock(); // session 'playback' + resume + silent tick, synchronously (non-destructive)
    var c=A.ctx;
    if(c && (c!==ctx || !master || graphCtx!==c)){ ctx=c; master=null; buildGraph(); }
    ctx=c;
    if(ctx && ctx.state==='running') audioStale=false;
  }

  // ---------- Salamander Grand Piano samples (CC-BY 3.0, Yamaha C5), hosted locally ----------
  // minor-third spacing C1..C8; every playable key (C1..C8) is within 1-2 semitones of a sample
  var SAMPLES=[['C1',24],['Ds1',27],['Fs1',30],['A1',33],['C2',36],['Ds2',39],['Fs2',42],['A2',45],
               ['C3',48],['Ds3',51],['Fs3',54],['A3',57],['C4',60],['Ds4',63],['Fs4',66],['A4',69],
               ['C5',72],['Ds5',75],['Fs5',78],['A5',81],['C6',84],['Ds6',87],['Fs6',90],['A6',93],
               ['C7',96],['Ds7',99],['Fs7',102],['A7',105],['C8',108]];
  // Decoded samples + raw bytes live on window so returning to /piano/ is instant (never re-decodes).
  var PC=window.__capyPianoCache || (window.__capyPianoCache={rawData:{}, fetched:0, fetchFailed:0, started:false, buffers:{}, buffersSampleRate:0});
  var rawData=PC.rawData, fetched=PC.fetched, fetchFailed=PC.fetchFailed;
  var buffers=PC.buffers, decodedGraph=-1, decoding=false, buffersSampleRate=PC.buffersSampleRate;
  var samplesReady=false;

  function setStatus(){
    if(!statusEl) return;
    if(samplesReady) statusEl.textContent='GRAND PIANO';
    else if(fetchFailed && fetched+fetchFailed>=SAMPLES.length) statusEl.textContent='SYNTH';
    else statusEl.textContent='LOADING...';
  }
  // Fetch bytes immediately on page load (no AudioContext needed, so iOS never blocks it)
  if(!PC.started){ PC.started=true;
  SAMPLES.forEach(function(s){
    fetch('/piano/samples/'+s[0]+'.mp3').then(function(r){
      if(!r.ok) throw new Error('HTTP '+r.status);
      return r.arrayBuffer();
    }).then(function(ab){
      rawData[s[1]]=ab; fetched=PC.fetched=fetched+1; decodeAll();
    }).catch(function(){ fetchFailed=PC.fetchFailed=fetchFailed+1; setStatus(); });
  });
  }

  function decodeOne(c, ab){
    var copy=ab.slice(0); // decodeAudioData detaches its input; keep the original for context rebuilds
    return new Promise(function(resolve, reject){
      var ret;
      try{ ret=c.decodeAudioData(copy, resolve, reject); }catch(e){ reject(e); return; }
      if(ret && ret.then) ret.then(resolve, reject);
    });
  }
  var offlineCtx=null;
  function decodeAll(){
    // Before the first tap there is no AudioContext (iOS blocks it outside a gesture), but an
    // OfflineAudioContext can still decode, and its AudioBuffers play on the real context later.
    if(!ctx || ctx.state==='closed'){
      if(Object.keys(buffers).length===SAMPLES.length) return;
      var OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
      if(!OAC) return;
      if(!offlineCtx){ try{ offlineCtx=new OAC(1, 1, 44100); }catch(e){ return; } }
    }
    if(decoding) return;
    if(ctx && ctx.state!=='closed' && decodedGraph===graphId) return;
    var pending=SAMPLES.filter(function(s){ return rawData[s[1]] && !buffers[s[1]]; });
    if(!pending.length){
      // v26: everything already decoded (e.g. pre-decoded in the background before /piano/ mounted)
      if(Object.keys(buffers).length===SAMPLES.length){ samplesReady=true; if(ctx && ctx.state!=='closed') decodedGraph=graphId; setStatus(); }
      return;
    }
    decoding=true;
    var c=(ctx && ctx.state!=='closed') ? ctx : offlineCtx, left=pending.length;
    var nBefore=Object.keys(buffers).length;
    pending.forEach(function(s){
      decodeOne(c, rawData[s[1]]).then(function(buf){
        // v26: AudioBuffers play on any context, so keep them even if the graph was rebuilt meanwhile
        if(buf && !buffers[s[1]]) buffers[s[1]]=buf;
      }, function(){}).then(function(){
        left--;
        if(left===0){
          decoding=false;
          var n=Object.keys(buffers).length;
          fetched=PC.fetched; fetchFailed=PC.fetchFailed; // the background preloader may have fetched
          if(n===SAMPLES.length){ decodedGraph=graphId; samplesReady=true; }
          else if(fetched+fetchFailed>=SAMPLES.length && n>0){ samplesReady=true; }
          setStatus();
          // pick up files that finished fetching meanwhile; stop if nothing new was decoded (no retry loop)
          if(n>nBefore) decodeAll();
        }
      });
    });
  }

  function nearestSample(m){
    var best=null, bd=1e9;
    for(var i=0;i<SAMPLES.length;i++){
      var sm=SAMPLES[i][1];
      if(!buffers[sm]) continue;
      var d=Math.abs(sm-m);
      if(d<bd){ bd=d; best=sm; }
    }
    return best;
  }

  var tokenSeq=0;
  var DAMPER_REL=0.28; // key released without sustain: damper falls

  // Sampled grand piano voice
  function voiceSample(m, t, sm){
    var buf=buffers[sm];
    var rate=Math.pow(2,(m-sm)/12);
    var src=ctx.createBufferSource(); src.buffer=buf; src.playbackRate.value=rate;
    var out=ctx.createGain(); out.gain.value=1;
    src.connect(out); out.connect(master);
    src.start(t);
    var dur=buf.duration/rate;
    return {kind:'sample', m:m, src:src, out:out, oscs:[src], start:t, dur:dur, rel:DAMPER_REL};
  }

  // Lightweight fallback (only used during the brief moment before samples are decoded)
  function voiceFallback(m, f, t){
    var out=ctx.createGain(); out.gain.value=1;
    var lp=ctx.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value=Math.min(9000, Math.max(600, f*6));
    out.connect(lp); lp.connect(master);
    var decay=Math.max(0.8, 5.0*Math.pow(2, -(m-36)/22));
    var oscs=[], parts=[[1,0.26,'sine'],[2,0.10,'sine'],[3,0.04,'triangle']];
    parts.forEach(function(p){
      var g=ctx.createGain(); g.connect(out);
      g.gain.setValueAtTime(0.0001,t);
      g.gain.exponentialRampToValueAtTime(p[1],t+0.005);
      g.gain.exponentialRampToValueAtTime(0.0001,t+0.005+decay/Math.pow(p[0],0.6));
      var o=ctx.createOscillator(); o.type=p[2]; o.frequency.value=f*p[0]; o.connect(g); o.start(t);
      o.stop(t+decay*1.6+0.2); oscs.push(o);
    });
    return {kind:'fallback', m:m, out:out, oscs:oscs, start:t, dur:decay+0.3, rel:DAMPER_REL};
  }

  function voiceEnded(v){
    if(v.ended) return;
    v.ended=true;
    if(v.endTimer){ clearTimeout(v.endTimer); v.endTimer=null; }
    if(voices[v.m]===v) delete voices[v.m];
    // sustained highlight follows the sound: clear it once this voice has finished
    if(sustained[v.m]===v.token && !held[v.m]){ delete sustained[v.m]; refreshActive(); }
  }
  function armEnd(v){
    if(v.src){ v.src.onended=function(){ voiceEnded(v); }; }
    var ms=Math.max(0,(v.start+v.dur-ctx.currentTime)*1000)+80;
    v.endTimer=setTimeout(function(){ voiceEnded(v); }, ms);
  }

  function startVoice(m){
    unlock();
    var t=ctx.currentTime;
    if(voices[m]){ killVoice(voices[m], 0.03); }
    var f=440*Math.pow(2,(m-69)/12);
    var sm=nearestSample(m);
    var v = (sm!==null) ? voiceSample(m, t, sm) : voiceFallback(m, f, t);
    v.token=++tokenSeq;
    voices[m]=v;
    armEnd(v);
    return v;
  }
  function killVoice(v, rel){
    if(!ctx) return;
    var t=ctx.currentTime;
    try{
      v.out.gain.cancelScheduledValues(t);
      v.out.gain.setValueAtTime(v.out.gain.value, t);
      v.out.gain.setTargetAtTime(0.0001, t, rel/3);
    }catch(e){}
    v.oscs.forEach(function(o){ try{ o.stop(t+rel+0.1); }catch(e){} });
    if(voices[v.m]===v) delete voices[v.m];
    if(v.endTimer){ clearTimeout(v.endTimer); v.endTimer=null; }
    v.ended=true; // a killed voice must not touch highlight state later
  }

  // ---------- note state ----------
  var held={};       // midi -> count of holders (pointers/keys)
  var sustained={};  // midi -> token of the sustained voice that is still sounding
  function refreshActive(){
    keys.forEach(function(k){
      var m=baseMidi()+k.off;
      k.el.classList.toggle('down', !!(held[m]||sustained[m]));
    });
    var names=Object.keys(held).filter(function(m){return held[m]>0;}).map(Number).sort(function(a,b){return a-b;}).map(midiName);
    readout.textContent=names.join('  ');
  }
  function press(m){
    held[m]=(held[m]||0)+1;
    if(held[m]===1){ delete sustained[m]; startVoice(m); }
    refreshActive();
  }
  function release(m){
    if(!held[m]) return;
    held[m]--;
    if(held[m]<=0){
      delete held[m];
      var v=voices[m];
      if(sustain){
        // keep highlighted only while the note is still sounding
        if(v && !v.ended) sustained[m]=v.token;
      } else if(v){ killVoice(v, v.rel || DAMPER_REL); }
    }
    refreshActive();
  }
  function setSustain(on){
    sustain=on; susBtn.setAttribute('aria-pressed', on?'true':'false'); save();
    if(!on){
      Object.keys(sustained).forEach(function(m){ if(voices[m] && !held[m]) killVoice(voices[m], 0.15); });
      sustained={};
    }
    refreshActive();
  }
  function releaseAll(){
    Object.keys(held).forEach(function(m){ held[m]=1; release(+m); });
    pointers={};
    keyHeld={}; // v29: blur/hidden can swallow keyup; don't let a stale key block the next press
  }

  // ---------- pointer / multi-touch with glissando ----------
  var pointers={}; // pointerId -> midi
  function midiFromPoint(x,y){
    var el=document.elementFromPoint(x,y);
    while(el && el!==kb && !(el.dataset && el.dataset.off!==undefined)) el=el.parentNode;
    if(!el || el===kb || !el.dataset || el.dataset.off===undefined) return null;
    return baseMidi()+parseInt(el.dataset.off,10);
  }
  kb.addEventListener('pointerdown', function(e){
    e.preventDefault();
    unlock();
    var m=midiFromPoint(e.clientX,e.clientY);
    if(e.pointerId in pointers){ // v29: same pointerId reused after a missed release
      var pm0=pointers[e.pointerId]; if(pm0!==null) release(pm0); delete pointers[e.pointerId];
    }
    if(m===null) return;
    pointers[e.pointerId]=m; press(m);
  });
  kb.addEventListener('pointermove', function(e){
    if(!(e.pointerId in pointers)) return;
    var m=midiFromPoint(e.clientX,e.clientY);
    var prev=pointers[e.pointerId];
    if(m===prev) return;
    if(prev!==null) release(prev);          // slid off the keys (or onto another key): release old note
    pointers[e.pointerId]=m;
    if(m!==null) press(m);                 // sliding back onto a key plays it again
  });
  function endPointer(e){
    if(!(e.pointerId in pointers)) return;
    var pm=pointers[e.pointerId]; if(pm!==null) release(pm); delete pointers[e.pointerId];
  }
  // v29: release on window too, so lifting the finger outside #kb / off-screen never leaves a key stuck
  __on(window, 'pointerup', endPointer);
  __on(window, 'pointercancel', endPointer);
  kb.addEventListener('pointerleave', function(e){
    // touch pointers are implicitly captured by the target, so leaving #kb is not a release for touch
    if(e.pointerType==='touch') return;
    endPointer(e);
  });
  kb.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  // v32: iOS Safari / standalone PWA still shows the text-selection magnifier (loupe) on a long
  // press even with CSS user-select:none; cancelling the default of touchstart stops it.
  // Pointer events (pointerdown/move/up) still fire after touchstart is cancelled, so notes,
  // multi-touch chords, glissando and release are unaffected. Scoped to #kb (keys + row gaps),
  // so octave/sustain buttons and nav links keep their normal tap behaviour.
  function noLoupe(e){ if(e.cancelable) e.preventDefault(); if(window.getSelection){ try{ var sel=window.getSelection(); if(sel && sel.rangeCount && !sel.isCollapsed) sel.removeAllRanges(); }catch(x){} } }
  __on(kb, 'touchstart', noLoupe, {passive:false});
  __on(kb, 'touchmove', noLoupe, {passive:false});
  __on(kb, 'selectstart', noLoupe);
  __on(kb, 'contextmenu', noLoupe);
  // v32: SPA navigation keeps the <style> of the first loaded page, so when /piano/ is reached
  // from another tab the piano-only CSS in piano/index.html may be absent; add the same rules once.
  if(!document.getElementById('piano-nokeyselect')){
    var nks=document.createElement('style'); nks.id='piano-nokeyselect';
    nks.textContent='body[data-page="piano"] .kb-wrap .kb,body[data-page="piano"] .kb-wrap .key,body[data-page="piano"] .kb-wrap .key *{touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-user-drag:none}'
      // v33: key labels are CSS generated content (data-cname / data-kbd); include rules so SPA navigation from another tab shows them
      + 'html:has(body[data-page="piano"]){-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}'
      + 'body[data-page="piano"] .white[data-cname]::after{content:attr(data-cname);display:block;font-size:12px;color:#8a2a36;font-weight:700;pointer-events:none;line-height:1.3}'
      + 'body[data-page="piano"] .white.down[data-cname]::after{color:#04222a}'
      + 'body[data-page="piano"] .key[data-kbd]::before{content:attr(data-kbd);display:none;font-size:11px;color:#7a6a6e;pointer-events:none;line-height:1.3}'
      + 'body[data-page="piano"] .black[data-kbd]::before{color:rgba(255,255,255,.5);font-size:10px}'
      + '@media (min-width:700px){body[data-page="piano"] .key[data-kbd]::before{display:block}}';
    document.head.appendChild(nks);
  }

  // ---------- computer keyboard ----------
  var keyHeld={};
  __on(document, 'keydown', function(e){
    if(e.metaKey||e.ctrlKey||e.altKey) return;
    var k=e.key.length===1 ? e.key.toLowerCase() : e.key;
    if(k in KEYMAP){
      e.preventDefault();
      if(e.repeat || keyHeld[k]!==undefined) return;
      var m=baseMidi()+KEYMAP[k]; keyHeld[k]=m; press(m);
    } else if(k==='ArrowLeft'||k==='z'){ shiftOct(-1); }
      else if(k==='ArrowRight'||k==='x'){ shiftOct(1); }
      else if(k===' '){ e.preventDefault(); if(!e.repeat) setSustain(!sustain); }
  });
  __on(document, 'keyup', function(e){
    var k=e.key.length===1 ? e.key.toLowerCase() : e.key;
    if(keyHeld[k]!==undefined){ release(keyHeld[k]); delete keyHeld[k]; }
  });

  // ---------- octave ----------
  function shiftOct(d){
    var n=Math.min(maxOct(), Math.max(1, baseOct+d));
    if(n===baseOct) return;
    releaseAll();
    Object.keys(keyHeld).forEach(function(k){ delete keyHeld[k]; });
    if(!sustain){ Object.keys(voices).forEach(function(m){ killVoice(voices[m],0.2); }); }
    baseOct=n; save(); renderOct(); build();
  }
  function renderOct(){
    octLabel.textContent='C'+baseOct;
    octDown.disabled = baseOct<=1; octUp.disabled = baseOct>=maxOct();
  }
  octDown.addEventListener('click', function(){ shiftOct(-1); });
  octUp.addEventListener('click', function(){ shiftOct(1); });
  susBtn.addEventListener('click', function(){ setSustain(!sustain); });

  __on(window, 'resize', function(){
    if(layoutMode()!==layout){ releaseAll(); if(baseOct>maxOct()){ baseOct=maxOct(); save(); } renderOct(); build(); }
  });
  // Unlock on the very first gesture anywhere on the page (incl. buttons / nav)
  ['touchstart','pointerdown','mousedown','keydown'].forEach(function(ev){
    __on(document, ev, function(){ unlock(); decodeAll(); }, {capture:true, passive:true});
  });
  // iOS can interrupt audio (mic use, calls, app switching); recover when possible
  __on(document, 'visibilitychange', function(){
    if(document.hidden){ if(ctx) audioStale=true; return; }
    playbackSession();
    if(ctx && ctx.state==='interrupted') audioStale=true;
    if(ctx && !audioStale && ctx.state!=='running' && ctx.state!=='closed'){ try{ var p=ctx.resume(); if(p&&p.catch) p.catch(function(){}); }catch(e){} }
    decodeAll();
  });
  __on(window, 'pageshow', function(){
    playbackSession();
    if(ctx && ctx.state==='closed') ctx=null; // next gesture rebuilds/unlocks
  });
  __on(window, 'blur', releaseAll);
  __on(document, 'visibilitychange', function(){ if(document.hidden) releaseAll(); });

  // Real page unload: silence notes. (Tab switches are SPA transitions: see unmount below.)
  function leavePage(){
    releaseAll();
    Object.keys(voices).forEach(function(m){ killVoice(voices[m], 0.02); });
    sustained={};
  }
  __on(window, 'pagehide', leavePage);
  __on(window, 'beforeunload', leavePage);
  // prevent iOS double-tap zoom / gesture zoom
  __on(document, 'gesturestart', function(e){ e.preventDefault(); });

(function(){
  if(window.__pianoLoupeInline) return; window.__pianoLoupeInline=true;
  // v33: iOS "tap-and-a-half" (tap, then tap again and hold) loupe. WebKit bug 296492: on iOS this gesture shows the
  // loupe even over user-select:none content. Cancel touchstart/touchmove AND touchend/touchcancel of touches that
  // began on #kb, at document capture level, so iOS never treats the first tap as the start of that gesture.
  // Piano notes are driven by pointer events, which still fire when touch events are cancelled.
  var ids={};
  function isPiano(){ return document.body && document.body.getAttribute('data-page')==='piano'; }
  function inKb(t){ var kb=document.getElementById('kb'); if(!kb || !t) return false; if(t.nodeType!==1) t=t.parentNode; return !!(t && kb.contains(t)); }
  function clearSel(){ try{ var s=window.getSelection && window.getSelection(); if(s && s.rangeCount && !s.isCollapsed) s.removeAllRanges(); }catch(x){} }
  function any(){ for(var k in ids) return true; return false; }
  function each(e, fn){ var l=e.changedTouches || []; for(var i=0;i<l.length;i++) fn(l[i].identifier); }
  document.addEventListener('touchstart', function(e){
    if(!isPiano()){ ids={}; return; }
    // drop tracked ids that are no longer touching (e.g. a missed touchend), so later taps elsewhere are never cancelled
    var live={}; var tl=e.touches||[]; for(var i=0;i<tl.length;i++) live[tl[i].identifier]=1;
    for(var k in ids) if(!live[k]) delete ids[k];
    var hit=false; each(e, function(id){ if(inKb(e.target)){ ids[id]=1; hit=true; } });
    if(hit){ if(e.cancelable) e.preventDefault(); clearSel(); }   // only touches that began on #kb
  }, {capture:true, passive:false});
  ['touchmove','touchend','touchcancel'].forEach(function(type){
    document.addEventListener(type, function(e){
      if(!any()) return;
      var hit=false; each(e, function(id){ if(ids[id]) hit=true; });
      if(hit && isPiano()){ if(e.cancelable) e.preventDefault(); clearSel(); }
      if(type!=='touchmove') each(e, function(id){ delete ids[id]; });
    }, {capture:true, passive:false});
  });
  ['selectstart','contextmenu'].forEach(function(type){
    document.addEventListener(type, function(e){ if(isPiano() && inKb(e.target) && e.cancelable) e.preventDefault(); }, {capture:true});
  });
})();
  // v33: make <html> itself unselectable while /piano/ is shown (restored on unmount)
  var __htmlSelPrev=[document.documentElement.style.webkitUserSelect, document.documentElement.style.userSelect, document.documentElement.style.webkitTouchCallout];
  document.documentElement.style.webkitUserSelect='none'; document.documentElement.style.userSelect='none'; document.documentElement.style.webkitTouchCallout='none';
  susBtn.setAttribute('aria-pressed', sustain?'true':'false');
  renderOct(); build();
  if(Object.keys(buffers).length===SAMPLES.length) samplesReady=true; // cached from an earlier visit to /piano/
  setStatus(); decodeAll();
  A.onSwap(onAudioSwap);
  window.__piano={ get baseOct(){return baseOct;}, get sustain(){return sustain;}, get stacked(){return isStacked;}, get layout(){return layout;}, rows:function(){return kb.querySelectorAll('.kb').length;},
    held:function(){return Object.keys(held).map(Number);}, voices:function(){return Object.keys(voices).map(Number);},
    sustained:function(){return Object.keys(sustained).map(Number);},
    samples:function(){return {fetched:fetched, failed:fetchFailed, decoded:Object.keys(buffers).length, ready:samplesReady};},
    voiceKind:function(m){ return voices[m]?voices[m].kind:null; },
    get ctxState(){return ctx?ctx.state:null;}, get session(){ return ('audioSession' in navigator)?navigator.audioSession.type:null; }, get stale(){return audioStale;},
    press:press, release:release, setSustain:setSustain, ensureCtx:function(){ unlock(); return ctx; } };
  window.__capyPages.piano.unmount=function(){
    // Leaving /piano/ via the SPA router: release held notes, silence voices, drop listeners.
    try{ releaseAll(); }catch(e){}
    try{ Object.keys(voices).forEach(function(m){ killVoice(voices[m], 0.02); }); }catch(e){}
    sustained={};
    try{ A.offSwap(onAudioSwap); }catch(e){}
    __off.forEach(function(f){ try{ f(); }catch(e){} }); __off=[];
    try{ document.documentElement.style.webkitUserSelect=__htmlSelPrev[0]; document.documentElement.style.userSelect=__htmlSelPrev[1]; document.documentElement.style.webkitTouchCallout=__htmlSelPrev[2]; }catch(e){}
    window.__piano=null;
  };

  }};
})();

// v26: background piano preloader. capy-pages.js loads on every page, so shortly after the page
// has loaded (idle), fetch the 29 local Salamander samples (served instantly from the service
// worker cache) and decode them with an OfflineAudioContext, which needs no user gesture and no
// running AudioContext. Results go into window.__capyPianoCache, the same cache /piano/ uses, so
// even the very first key press plays real grand-piano samples instead of the synth fallback.
(function(){
  var FILES=['C1','Ds1','Fs1','A1','C2','Ds2','Fs2','A2','C3','Ds3','Fs3','A3','C4','Ds4','Fs4','A4',
             'C5','Ds5','Fs5','A5','C6','Ds6','Fs6','A6','C7','Ds7','Fs7','A7','C8'];
  var MIDIS=[24,27,30,33,36,39,42,45,48,51,54,57,60,63,66,69,72,75,78,81,84,87,90,93,96,99,102,105,108];
  var PC=window.__capyPianoCache || (window.__capyPianoCache={rawData:{}, fetched:0, fetchFailed:0, started:false, buffers:{}, buffersSampleRate:0});
  var oac=null, busy=false;
  function decodeOne(ab){
    var copy=ab.slice(0);
    return new Promise(function(resolve, reject){
      var ret;
      try{ ret=oac.decodeAudioData(copy, resolve, reject); }catch(e){ reject(e); return; }
      if(ret && ret.then) ret.then(resolve, reject);
    });
  }
  function decodePending(){
    if(busy) return;
    if(Object.keys(PC.buffers).length===FILES.length) return;
    if(!oac){
      var OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
      if(!OAC) return;
      try{ oac=new OAC(1, 1, 44100); }catch(e){ return; }
    }
    var pending=[];
    for(var i=0;i<FILES.length;i++){ var m=MIDIS[i]; if(PC.rawData[m] && !PC.buffers[m]) pending.push(m); }
    if(!pending.length) return;
    busy=true;
    var left=pending.length, before=Object.keys(PC.buffers).length;
    pending.forEach(function(m){
      decodeOne(PC.rawData[m]).then(function(buf){ if(buf && !PC.buffers[m]) PC.buffers[m]=buf; }, function(){})
        .then(function(){
          left--;
          if(left===0){
            busy=false;
            if(Object.keys(PC.buffers).length>before) decodePending(); // files fetched meanwhile
          }
        });
    });
  }
  function startFetch(){
    if(PC.started) return; // /piano/ already mounted and is fetching (same cache)
    PC.started=true;
    FILES.forEach(function(name, i){
      var m=MIDIS[i];
      fetch('/piano/samples/'+name+'.mp3').then(function(r){
        if(!r.ok) throw new Error('HTTP '+r.status);
        return r.arrayBuffer();
      }).then(function(ab){
        if(!PC.rawData[m]) PC.rawData[m]=ab;
        PC.fetched=PC.fetched+1; decodePending();
      }).catch(function(){ PC.fetchFailed=PC.fetchFailed+1; });
    });
  }
  function preload(){
    try{ startFetch(); decodePending(); }catch(e){}
  }
  function idle(){
    if(window.requestIdleCallback) requestIdleCallback(preload, {timeout:3000});
    else setTimeout(preload, 600);
  }
  if(document.readyState==='complete') setTimeout(idle, 500);
  else window.addEventListener('load', function(){ setTimeout(idle, 500); });
})();

(function(){
  window.__capyPages=window.__capyPages||{};
  window.__capyPages.metronome={mount:function(){

  // ---- SPA lifecycle: remember document/window listeners + observers so unmount() can remove them ----
  var __off=[], __ro=null;
  function __on(t, type, fn, opts){ t.addEventListener(type, fn, opts); __off.push(function(){ t.removeEventListener(type, fn, opts); }); }
  var MIN=30, MAX=300, KEY_BPM='capybara.metronome.bpm', KEY_TONE='capybara.metronome.tone';
  var bpmEl=document.getElementById('bpm'), rangeEl=document.getElementById('range'),
      toggleEl=document.getElementById('toggle'), pulseEl=document.getElementById('pulse'),
      minusEl=document.getElementById('minus'), plusEl=document.getElementById('plus'),
      toneEls=[].slice.call(document.querySelectorAll('.tone'));

  var bpm=80, tone='wood', playing=false;
  try{ var sb=parseInt(localStorage.getItem(KEY_BPM),10); if(sb>=MIN&&sb<=MAX) bpm=sb;
       var st=localStorage.getItem(KEY_TONE); if(['wood','mech','crisp','soft'].indexOf(st)>=0) tone=st; }catch(e){}

  function save(){ try{ localStorage.setItem(KEY_BPM,String(bpm)); localStorage.setItem(KEY_TONE,tone);}catch(e){} }
  function clamp(v){ return Math.min(MAX,Math.max(MIN,v)); }

  function renderBpm(skipInput){
    if(!skipInput) bpmEl.value=String(bpm); // always mirror, even while the field is being edited
    rangeEl.setAttribute('aria-valuenow', bpm);
    rangeEl.style.setProperty('--p', ((bpm-MIN)/(MAX-MIN)*100)+'%');
    rangeEl.style.setProperty('--pn', ((bpm-MIN)/(MAX-MIN)).toFixed(4));
    if(typeof renderMarks==='function') renderMarks();
  }
  function setBpm(v, skipInput){
    v=parseInt(v,10); if(isNaN(v)) return;
    var changed=(clamp(v)!==bpm);
    bpm=clamp(v); renderBpm(skipInput); save();
    if(changed) syncEngine(); // swaps the looping buffer (on the next beat, or promptly at slow tempos)
  }
  function renderTone(){ toneEls.forEach(function(b){ b.setAttribute('aria-pressed', b.dataset.tone===tone ? 'true':'false'); }); }

  // ---- Web Audio ----
  var A=window.__capyAudio;
  var ctx=null, master=null, graphCtx=null;
  // iOS: another app using the mic (playAndRecord) interrupts our AudioContext; resuming the old
  // one can stay silent. Mark it stale and rebuild a fresh context inside the next tap.
  var audioStale=false;
  function bounceSession(){
    if('audioSession' in navigator){ try{ navigator.audioSession.type='auto'; navigator.audioSession.type='playback'; }catch(e){} }
  }
  // v29: shared context atomically replaced by capy-audio.js (confirmed running): rebuild the graph on it
  function onAudioSwap(newCtx){
    if(!newCtx) return;
    if(pending){ clearTimeout(pending.timer); pending=null; }
    cur=null;
    ctx=newCtx; master=null; graphCtx=null; clickCache={}; loopCache={}; loopOrder=[]; audioStale=false;
    stopPulse();
    buildGraph();
    if(playing){ startLoop(); startPulse(); } // keep the beat going on the fresh engine
  }

  // iOS Safari: after microphone use (tuner) the audio session can stay in
  // play-and-record mode (routed to the earpiece / silenced by the ringer switch).
  // Switching back to 'playback' restores loudspeaker output.
  function playbackSession(){
    if('audioSession' in navigator){ try{ navigator.audioSession.type='playback'; }catch(e){} }
  }
  function buildGraph(){
    ctx=A.ensure();
    if(!ctx) return;
    var shared=window.__capyMetroGraph;
    if(!(shared && shared.ctx===ctx)){
      var m=ctx.createGain(); m.gain.value=1; m.connect(ctx.destination);
      shared=window.__capyMetroGraph={ctx:ctx, master:m};
      clickCache={}; loopCache={}; loopOrder=[];
    }
    master=shared.master; graphCtx=ctx;
    if(!shared.watched){
      shared.watched=true;
      try{ var cc=ctx; cc.addEventListener('statechange', function(){
        if(cc!==shared.ctx) return;
        var M=window.__capyMetroActive;
        // iOS interrupted us (another app's mic, calls, Siri): mark stale; the next tap rebuilds
        if(cc.state==='interrupted'){
          A.markStale();
          if(M){ M.stale(); if(M.playing()) M.stop(); } // show START again so the next tap rebuilds
          return;
        }
        // resume if we should be playing
        if(M && M.playing() && cc.state!=='running' && cc.state!=='closed' && !document.hidden){ try{ var p=cc.resume(); if(p&&p.catch) p.catch(function(){}); }catch(e){} }
      }); }catch(e){}
    }
  }
  // Synchronous unlock: must run inside the user gesture (pointerdown/touchstart/click/keydown).
  // Uses the ONE shared AudioContext (window.__capyAudio), normally already unlocked by the
  // top-nav tap that opened this tab, so the first START / tone tap sounds immediately.
  function unlock(){
    if(ctx && ctx.state==='closed'){ ctx=null; master=null; graphCtx=null; cur=null; }
    // v29: never close/rebuild on pointerdown/touchstart; the atomic swap happens on touchend/click (onSwap)
    A.unlock();
    var c=A.ctx;
    if(c && (c!==ctx || !master || graphCtx!==c)){ ctx=c; master=null; buildGraph(); }
    ctx=c;
    audioStale=false;
  }

  // =====================================================================
  // Click synthesis: pure mathematical PCM at ctx.sampleRate (no OfflineAudioContext,
  // no filters). Every click starts and ends at exactly 0, has zero DC offset and is
  // normalized to peak 0.42 (~ -7.5 dBFS headroom).
  // =====================================================================
  var PEAK=0.42;
  var clickCache={}, loopCache={}, loopOrder=[], LOOP_CACHE_MAX=20;
  function raisedCosAttack(t, a){ return t>=a ? 1 : 0.5-0.5*Math.cos(Math.PI*t/a); }
  function raisedCosRelease(t, dur, r){ var x=dur-t; return x>=r ? 1 : (x<=0 ? 0 : 0.5-0.5*Math.cos(Math.PI*x/r)); }
  function synthClick(name){
    var sr=ctx.sampleRate, dur, att;
    if(name==='soft'){ dur=0.24; att=0.005; }
    else if(name==='wood'){ dur=0.09; att=0.0025; }
    else { dur=0.08; att=0.0015; }
    var n=Math.ceil(sr*dur), out=new Float32Array(n), rel=0.006;
    var seed=0x2545F491; // deterministic pseudo-random noise for 'mech'
    function rnd(){ seed^=seed<<13; seed^=seed>>>17; seed^=seed<<5; return ((seed>>>0)/4294967296)*2-1; }
    var lp=0;
    for(var i=0;i<n;i++){
      var t=i/sr, s=0;
      if(name==='wood'){
        // warm acoustic woodblock: damped wood resonances + tiny soft mallet transient
        s = 1.00*Math.sin(2*Math.PI*780*t)*Math.exp(-t/0.022)
          + 0.34*Math.sin(2*Math.PI*1560*t)*Math.exp(-t/0.014)
          + 0.12*Math.sin(2*Math.PI*2350*t)*Math.exp(-t/0.008)
          + 0.10*Math.sin(2*Math.PI*3100*t)*Math.exp(-t/0.003);
      } else if(name==='mech'){
        var nz=rnd(); lp += 0.55*(nz-lp); // gently tamed noise burst
        s = 0.55*lp*Math.exp(-t/0.006)
          + 0.60*Math.sin(2*Math.PI*1800*t)*Math.exp(-t/0.012)
          + 0.35*Math.sin(2*Math.PI*620*t)*Math.exp(-t/0.020);
      } else if(name==='crisp'){
        s = 0.85*Math.sin(2*Math.PI*3200*t)*Math.exp(-t/0.014)
          + 0.20*Math.sin(2*Math.PI*6400*t)*Math.exp(-t/0.006);
      } else { // soft
        s = 1.00*Math.sin(2*Math.PI*330*t)*Math.exp(-t/0.060)
          + 0.14*Math.sin(2*Math.PI*660*t)*Math.exp(-t/0.040);
      }
      out[i]=s*raisedCosAttack(t, att)*raisedCosRelease(t, dur, rel);
    }
    out[0]=0; out[n-1]=0;
    finishBuffer(out);
    return out;
  }
  // remove DC offset and normalize peak to PEAK
  function finishBuffer(a){
    var n=a.length, mean=0, i;
    for(i=0;i<n;i++) mean+=a[i];
    mean/=n;
    for(i=0;i<n;i++) a[i]-=mean;
    a[0]=0; a[n-1]=0;
    var pk=0; for(i=0;i<n;i++) pk=Math.max(pk, Math.abs(a[i]));
    if(pk>0){ var k=PEAK/pk; for(i=0;i<n;i++) a[i]*=k; }
  }
  function getClick(name){
    var key=name+'@'+ctx.sampleRate;
    if(!clickCache[key]) clickCache[key]=synthClick(name);
    return clickCache[key];
  }
  // exact 1-beat loop; tails longer than one beat wrap around and add to the start
  function getLoop(name, b){
    var key=name+'@'+b+'@'+ctx.sampleRate;
    if(loopCache[key]){ var oi=loopOrder.indexOf(key); if(oi>=0){ loopOrder.splice(oi,1); loopOrder.push(key); } return loopCache[key]; }
    var sr=ctx.sampleRate, len=Math.max(1, Math.round(sr*60/b));
    var click=getClick(name);
    var buf=ctx.createBuffer(1, len, sr), out=buf.getChannelData(0);
    for(var i=0;i<click.length;i++) out[i%len]+=click[i];
    var pk=0; for(var j=0;j<len;j++) pk=Math.max(pk, Math.abs(out[j]));
    if(pk>PEAK){ var k=PEAK/pk; for(var q=0;q<len;q++) out[q]*=k; }
    var o={buf:buf, len:len, period:len/sr};
    loopCache[key]=o;
    loopOrder.push(key);
    while(loopOrder.length>LOOP_CACHE_MAX){ delete loopCache[loopOrder.shift()]; } // v29: small LRU cap
    return o;
  }

  // =====================================================================
  // Engine: native looping AudioBufferSourceNode (loop = true) -> master -> destination.
  // Runs entirely on the audio thread; no JS timers.
  // =====================================================================
  var engine='loop';
  var cur=null;            // {src, gain, start, period, bpm, tone}
  var pending=null;        // scheduled swap {timer, old, next}
  var liveSources=0;       // sources started and not yet ended (for diagnostics)
  var beatCount=0;

  function makeLoopSource(){
    var L=getLoop(tone, bpm);
    var src=ctx.createBufferSource(), g=ctx.createGain();
    src.buffer=L.buf; src.loop=true; src.loopStart=0; src.loopEnd=L.len/ctx.sampleRate;
    src.connect(g); g.connect(master);
    liveSources++;
    src.onended=function(){ liveSources--; try{ src.disconnect(); g.disconnect(); }catch(e){} };
    return {src:src, gain:g, start:0, period:L.period, bpm:bpm, tone:tone};
  }
  function killLater(v, when){
    try{ v.src.stop(when); }catch(e){}
  }
  function cancelPending(){
    if(!pending) return;
    clearTimeout(pending.timer);
    // v29: pending swap never happened. Drop the scheduled new source. pending.old already has
    // .stop(t) scheduled (cannot be cancelled), so never reuse it: fade it out and let swapLoop()
    // start a fresh loop for the latest BPM.
    try{ pending.next.src.stop(0); }catch(e){}
    try{ pending.next.gain.gain.cancelScheduledValues(0); pending.next.gain.gain.setValueAtTime(0, 0); }catch(e){}
    try{ pending.next.src.disconnect(); }catch(e){}
    try{ pending.next.gain.disconnect(); }catch(e){}
    try{
      var pn=ctx.currentTime, po=pending.old;
      po.gain.gain.cancelScheduledValues(pn);
      po.gain.gain.setValueAtTime(po.gain.gain.value, pn);
      po.gain.gain.linearRampToValueAtTime(0.0001, pn+0.008);
    }catch(e){}
    cur=null;
    pending=null;
  }
  function swapLoop(){
    if(!playing || !ctx) return;
    cancelPending();
    if(!cur){ startLoop(); return; }
    var now=ctx.currentTime, old=cur;
    var elapsed=Math.max(0, now-old.start);
    var toNext=old.period - (elapsed % old.period);
    if(toNext < 0.012) toNext += old.period; // too close to schedule reliably
    var next=makeLoopSource();
    if(toNext <= 0.3){
      // swap exactly on the next beat boundary
      var t=now+toNext;
      next.src.start(t); next.start=t;
      killLater(old, t);
      pending={old:old, next:next, timer:setTimeout(function(){ if(pending && pending.next===next){ cur=next; pending=null; } }, toNext*1000+30)};
      cur=next; // becomes audible at t
    } else {
      // slow tempo: respond promptly with a short fade-out of the old loop
      var t0=now+0.005;
      try{
        old.gain.gain.cancelScheduledValues(now);
        old.gain.gain.setValueAtTime(old.gain.gain.value, now);
        old.gain.gain.linearRampToValueAtTime(0.0001, now+0.008);
      }catch(e){}
      killLater(old, now+0.012);
      next.src.start(t0); next.start=t0;
      cur=next;
    }
  }
  function startLoop(){
    if(!ctx) return;
    var v=makeLoopSource();
    var t=ctx.currentTime+0.02;
    v.src.start(t); v.start=t;
    cur=v;
    startPulse();
  }
  function stopLoop(){
    if(pending){ clearTimeout(pending.timer); try{ pending.old.src.stop(0); }catch(e){} try{ pending.next.src.stop(0); }catch(e){} pending=null; }
    if(cur){
      var v=cur; cur=null;
      try{
        var now=ctx.currentTime;
        v.gain.gain.cancelScheduledValues(now);
        v.gain.gain.setValueAtTime(v.gain.gain.value, now);
        v.gain.gain.linearRampToValueAtTime(0.0001, now+0.008);
        v.src.stop(now+0.012);
      }catch(e){}
    }
    stopPulse();
  }
  // single preview click when stopped
  function previewClick(){
    if(!ctx) return;
    var data=getClick(tone);
    var b=ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.getChannelData(0).set(data);
    var s=ctx.createBufferSource(); s.buffer=b; s.loop=false; s.connect(master);
    s.onended=function(){ try{ s.disconnect(); }catch(e){} };
    s.start(ctx.currentTime+0.01);
  }

  // visual pulse from the audio clock via requestAnimationFrame (no timers)
  var pulseRaf=0;
  function pulseFrame(){
    pulseRaf=0;
    if(!playing || !ctx){ pulseEl.classList.remove('on'); return; }
    var v=cur;
    if(v){
      var el=ctx.currentTime - v.start;
      if(el>=0){
        var ph=el % v.period;
        var on = ph < Math.min(0.09, v.period*0.5);
        pulseEl.classList.toggle('on', on);
        var bn=Math.floor(el / v.period)+1;
        if(bn>beatCount) beatCount=bn;
      }
    }
    pulseRaf=requestAnimationFrame(pulseFrame);
  }
  function startPulse(){ if(!pulseRaf) pulseRaf=requestAnimationFrame(pulseFrame); }
  function stopPulse(){ if(pulseRaf) cancelAnimationFrame(pulseRaf); pulseRaf=0; pulseEl.classList.remove('on'); }

  // ---- lock-screen / media controls ----
  function updateMediaSession(){
    if(!('mediaSession' in navigator)) return;
    try{
      navigator.mediaSession.metadata=new MediaMetadata({title:'Metronome · '+bpm+' BPM', artist:'Capybara Lover', album:'capybaralover.com'});
      navigator.mediaSession.playbackState=playing?'playing':'paused';
    }catch(e){}
  }
  if('mediaSession' in navigator){
    try{
      navigator.mediaSession.setActionHandler('play', function(){ if(!playing) start(); });
      navigator.mediaSession.setActionHandler('pause', function(){ if(playing) stop(); });
      navigator.mediaSession.setActionHandler('stop', function(){ if(playing) stop(); });
    }catch(e){}
  }

  function start(){
    unlock();
    playing=true;
    beatCount=0;
    startLoop();
    toggleEl.textContent='STOP'; toggleEl.classList.add('playing'); toggleEl.setAttribute('aria-pressed','true');
    updateMediaSession();
  }
  function stop(){
    playing=false;
    stopLoop();
    toggleEl.textContent='START'; toggleEl.classList.remove('playing'); toggleEl.setAttribute('aria-pressed','false');
    updateMediaSession();
  }
  function toggle(){ playing ? stop() : start(); }
  function preview(){ unlock(); if(!playing) previewClick(); }

  function syncEngine(){
    if(playing) swapLoop();
    updateMediaSession();
  }

  toggleEl.addEventListener('click', toggle);

  // +/- : step immediately on pointerdown (a short tap always changes BPM by exactly 1,
  // even though preventDefault suppresses the synthetic click on iOS Safari).
  // Holding repeats with progressive acceleration. No click listener => no double-step.
  function holdRepeat(el, delta){
    var holdT=null, pid=null, holdStart=0;
    function stopRep(){ clearTimeout(holdT); holdT=null; pid=null; }
    function nextInterval(elapsed){
      if(elapsed<800) return 160;
      if(elapsed<1500) return 100;
      if(elapsed<2400) return 55;
      return 28;
    }
    function tick(){
      if(pid===null) return;
      setBpm(bpm+delta);
      holdT=setTimeout(tick, nextInterval(Date.now()-holdStart));
    }
    el.addEventListener('pointerdown', function(e){
      if(e.pointerType==='mouse' && e.button!==0) return;
      if(e.cancelable) e.preventDefault(); // keep bpmEl focused / keyboard open
      if(pid!==null && e.pointerId!==pid && e.isPrimary===false) return; // genuine extra finger while still held
      stopRep(); // v29: a new press always takes over (a missed pointerup can never lock the button)
      pid=e.pointerId; holdStart=Date.now();
      try{ el.setPointerCapture(e.pointerId); }catch(err){}
      clearTaps();
      setBpm(bpm+delta); // immediate step on press
      clearTimeout(holdT);
      holdT=setTimeout(tick, 350);
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(ev){
      el.addEventListener(ev, function(e){ if(pid===null || e.pointerId===pid) stopRep(); });
    });
    // without capture, leaving the button ends the hold
    el.addEventListener('pointerleave', function(e){ if(pid!==null && !el.hasPointerCapture(pid)) stopRep(); });
    __on(window, 'blur', stopRep);
    __on(window, 'pointerup', function(e){ if(pid!==null && e.pointerId===pid) stopRep(); });
    __on(window, 'pointercancel', function(e){ if(pid!==null && e.pointerId===pid) stopRep(); });
    __on(document, 'visibilitychange', function(){ if(document.hidden) stopRep(); });
    stopFns.push(stopRep);
    // keyboard activation (Enter / Space) on the focused button
    el.addEventListener('keydown', function(e){
      if(e.key==='Enter' || e.key===' ' || e.key==='Spacebar'){ e.preventDefault(); clearTaps(); setBpm(bpm+delta); }
    });
    el.addEventListener('contextmenu', function(e){ e.preventDefault(); });
    ['mousedown','touchstart'].forEach(function(ev){ el.addEventListener(ev, function(e){ if(e.cancelable) e.preventDefault(); }, {passive:false}); });
  }
  var stopFns=[];
  holdRepeat(minusEl,-1); holdRepeat(plusEl,1);

  // Custom slider via Pointer Events. preventDefault on pointerdown/mousedown/touchstart
  // stops the browser from moving focus, so bpmEl keeps focus and the iOS keyboard stays open.
  var THUMB=22, dragId=null;
  function keepFocus(e){ if(e.cancelable) e.preventDefault(); }
  function bpmFromX(x){
    var r=rangeEl.getBoundingClientRect(), span=Math.max(1, r.width-THUMB);
    var p=(x-r.left-THUMB/2)/span; p=Math.min(1,Math.max(0,p));
    return Math.round(MIN+p*(MAX-MIN));
  }
  rangeEl.addEventListener('pointerdown', function(e){
    if(e.button>0) return;
    keepFocus(e);
    dragId=e.pointerId;
    try{ rangeEl.setPointerCapture(e.pointerId); }catch(err){}
    clearTaps();
    setBpm(bpmFromX(e.clientX));
  });
  rangeEl.addEventListener('pointermove', function(e){
    if(dragId===null || e.pointerId!==dragId) return;
    keepFocus(e);
    setBpm(bpmFromX(e.clientX));
  });
  function endDrag(e){ if(dragId!==null && e.pointerId===dragId) dragId=null; }
  rangeEl.addEventListener('pointerup', endDrag);
  rangeEl.addEventListener('pointercancel', endDrag);
  rangeEl.addEventListener('lostpointercapture', endDrag);
  __on(window, 'pointerup', endDrag);
  __on(window, 'pointercancel', endDrag);
  __on(window, 'blur', function(){ dragId=null; });
  __on(document, 'visibilitychange', function(){ if(document.hidden) dragId=null; });
  ['mousedown','touchstart'].forEach(function(ev){ rangeEl.addEventListener(ev, keepFocus, {passive:false}); });
  rangeEl.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  // strict 3-digit maximum
  bpmEl.addEventListener('beforeinput', function(e){
    if(!e.data || !/\d/.test(e.data)) return;
    var sel=(bpmEl.selectionEnd||0)-(bpmEl.selectionStart||0);
    if(bpmEl.value.length - sel + e.data.replace(/\D/g,'').length > 3 && bpmEl.value.length - sel >= 3) e.preventDefault();
  });
  bpmEl.addEventListener('input', function(){
    var clean=bpmEl.value.replace(/\D/g,'').slice(0,3);
    if(bpmEl.value!==clean) bpmEl.value=clean;
    var v=parseInt(bpmEl.value,10);
    if(isNaN(v)) return;
    if(v>MAX){ bpmEl.value=String(MAX); setBpm(MAX); return; }  // too high: clamp immediately
    if(v>=MIN){ clearTaps(); setBpm(v, true); }                                   // below MIN: wait for Enter/blur (may be mid-typing)
  });
  function commitInput(){ clearTaps(); var v=parseInt(bpmEl.value,10); if(isNaN(v)) v=bpm; bpm=clamp(v); bpmEl.value=bpm; renderBpm(); save(); syncEngine(); }
  bpmEl.addEventListener('change', commitInput);
  bpmEl.addEventListener('blur', commitInput);
  bpmEl.addEventListener('keydown', function(e){
    if(e.key==='Enter'){ commitInput(); bpmEl.blur(); }
    else if(e.key==='ArrowUp' || e.key==='ArrowDown'){ // v29: keep the old number-input arrow stepping
      e.preventDefault(); commitInput(); clearTaps(); setBpm(bpm+(e.key==='ArrowUp'?1:-1));
    }
  });

  // Hidden tap tempo on the tone buttons (no visible UI change):
  //  - tapping a different tone switches tone as before and starts a fresh tap history (BPM unchanged)
  //  - tapping the same tone again within 2.2 s measures the tap interval and sets BPM from the
  //    average of up to the last 6 intervals; a longer gap just restarts the history
  var tapTone=null, tapTimes=[], TAP_WINDOW=2200, flashT=null;
  function clearTaps(){ tapTimes=[]; }
  function flashPulse(){ // one short LED flash while stopped
    if(playing) return;
    pulseEl.classList.add('on');
    clearTimeout(flashT);
    flashT=setTimeout(function(){ flashT=null; if(!playing) pulseEl.classList.remove('on'); }, 90);
  }
  function toneTap(clicked){
    unlock(); // synchronous, inside the gesture, before any preview sound (iOS recovery)
    var now=performance.now();
    if(clicked!==tone){
      tone=clicked; renderTone(); save(); syncEngine();
      if(!playing) previewClick(); // audition when stopped; while playing the loop swaps to the new tone
      tapTone=clicked; tapTimes=[now];
      return;
    }
    if(!playing){ previewClick(); flashPulse(); }
    if(tapTone===clicked && tapTimes.length>0 && (now-tapTimes[tapTimes.length-1])<=TAP_WINDOW){
      tapTimes.push(now);
      if(tapTimes.length>7) tapTimes.shift(); // keep at most the last 7 taps (6 intervals)
      var avgMs=(tapTimes[tapTimes.length-1]-tapTimes[0])/(tapTimes.length-1);
      if(avgMs>0) setBpm(Math.max(MIN, Math.min(MAX, Math.round(60000/avgMs)))); // syncs input, slider, marking, live loop
    } else {
      tapTone=clicked; tapTimes=[now];
    }
  }
  toneEls.forEach(function(b){
    b.addEventListener('pointerdown', function(e){
      if(e.pointerType==='mouse' && e.button!==0) return;
      if(e.isPrimary===false) return; // ignore extra fingers
      if(e.cancelable) e.preventDefault(); // no focus steal / synthetic mouse events
      toneTap(b.dataset.tone);
    });
    b.addEventListener('click', function(e){
      // pointer taps are handled on pointerdown; only keyboard (Enter/Space) or assistive-tech
      // activation arrives as a click with detail 0
      if(e.detail!==0) return;
      toneTap(b.dataset.tone);
    });
    b.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  });

  __on(document, 'keydown', function(e){
    if(e.code==='Space' || e.key===' '){
      var a=document.activeElement;
      if(a===bpmEl) return;
      if(a && a.tagName==='BUTTON' && a!==toggleEl) return; // +/- , tones, tempo markings handle their own keys
      if(a && a.tagName==='INPUT') return;
      e.preventDefault(); if(!e.repeat) toggle();
    } else if((e.key==='ArrowUp'||e.key==='ArrowRight') && document.activeElement!==bpmEl){ clearTaps(); setBpm(bpm+1); }
      else if((e.key==='ArrowDown'||e.key==='ArrowLeft') && document.activeElement!==bpmEl){ clearTaps(); setBpm(bpm-1); }
  });
  ['touchstart','pointerdown','mousedown','keydown'].forEach(function(ev){
    __on(document, ev, function(){ unlock(); }, {capture:true, passive:true});
  });
  __on(window, 'pageshow', function(){
    playbackSession();
    if(ctx && ctx.state==='closed') ctx=null; // next gesture rebuilds/unlocks
  });
  __on(document, 'visibilitychange', function(){
    // backgrounded while stopped: the context may be torn down by iOS -> rebuild on next tap.
    // While playing (e.g. screen locked) keep the loop running untouched.
    if(document.hidden){ if(!playing && ctx) audioStale=true; return; }
    playbackSession();
    if(playing && ctx && ctx.state==='interrupted'){ audioStale=true; stop(); }
    if(playing && ctx && ctx.state!=='running' && ctx.state!=='closed'){ try{ var p=ctx.resume(); if(p&&p.catch) p.catch(function(){}); }catch(e){} }
  });

  // Real page unload: stop playback. NOT tied to visibilitychange, so screen lock /
  // backgrounding keeps the native loop running. Tab switches use unmount() below.
  function leavePage(){
    if(playing) stop();
  }
  __on(window, 'pagehide', leavePage);
  __on(window, 'beforeunload', leavePage);


  // ---- classical tempo markings ----
  var MARKS=[
    {name:'Grave', lo:30, hi:39, bpm:36, en:'Solemn, very slow'},
    {name:'Largo', lo:40, hi:59, bpm:50, en:'Broad, very slow'},
    {name:'Lento', lo:60, hi:65, bpm:62, en:'Slowly'},
    {name:'Adagio', lo:66, hi:75, bpm:70, en:'Slow, at ease'},
    {name:'Andante', lo:76, hi:107, bpm:90, en:'Walking pace'},
    {name:'Moderato', lo:108, hi:119, bpm:112, en:'Moderate'},
    {name:'Allegro', lo:120, hi:155, bpm:132, en:'Fast, bright'},
    {name:'Vivace', lo:156, hi:175, bpm:164, en:'Lively, brisk'},
    {name:'Presto', lo:176, hi:199, bpm:184, en:'Very fast'},
    {name:'Prestissimo', lo:200, hi:300, bpm:220, en:'As fast as possible'}
  ];
  var tempoLiveEl=document.getElementById('tempoLive'), tempoMeaningEl=document.getElementById('tempoMeaning'),
      tempoGridEl=document.getElementById('tempoGrid');
  var markBtns=MARKS.map(function(mk,i){
    var b=document.createElement('button');
    b.type='button'; b.className='sq tmark'; b.dataset.idx=i;
    b.innerHTML='<span class="nm"></span><span class="rg"></span><span class="en"></span>';
    b.querySelector('.nm').textContent=mk.name.toUpperCase();
    b.querySelector('.rg').textContent=mk.lo+'\u2013'+mk.hi;
    b.querySelector('.en').textContent=mk.en;
    b.setAttribute('aria-label', mk.name+', '+mk.lo+' to '+mk.hi+' BPM, set '+mk.bpm+' BPM');
    tempoGridEl.appendChild(b);
    return b;
  });
  function markIndex(v){ for(var i=0;i<MARKS.length;i++) if(v<=MARKS[i].hi) return i; return MARKS.length-1; }
  function renderMarks(){
    var ai=markIndex(bpm), mk=MARKS[ai];
    tempoLiveEl.textContent=mk.name.toUpperCase()+' // '+mk.lo+'\u2013'+mk.hi+' BPM';
    markBtns.forEach(function(b,i){
      b.classList.toggle('active', i===ai);
      b.setAttribute('aria-pressed', i===ai ? 'true':'false');
    });
    // English meaning is always shown and follows the current marking
    tempoMeaningEl.textContent = mk.name.toUpperCase()+' \u00b7 '+mk.en.toUpperCase();
  }
  // activate on pointerdown (preventDefault keeps a focused BPM input focused, and suppresses
  // the synthetic click on iOS, so there is no click listener and no double activation)
  function tapActivate(el, fn){
    el.addEventListener('pointerdown', function(e){
      if(e.pointerType==='mouse' && e.button!==0) return;
      if(e.cancelable) e.preventDefault();
      fn();
    });
    el.addEventListener('keydown', function(e){
      if(e.key==='Enter' || e.key===' ' || e.key==='Spacebar'){ e.preventDefault(); if(!e.repeat) fn(); }
    });
    el.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  }
  markBtns.forEach(function(b,i){
    tapActivate(b, function(){
      clearTaps();
      setBpm(MARKS[i].bpm);
      renderMarks();
    });
  });
  renderBpm(); renderTone(); renderMarks();
  // expose for testing
  window.__metronome={ get bpm(){return bpm;}, get tone(){return tone;}, get playing(){return playing;}, get ctxState(){return ctx?ctx.state:null;}, get session(){ return ('audioSession' in navigator)?navigator.audioSession.type:null; },
    get engine(){return engine;}, get beats(){return beatCount;}, get liveSources(){return liveSources;}, get stale(){return audioStale;}, get sampleRate(){return ctx?ctx.sampleRate:null;},
    loopInfo:function(){ if(!cur) return null; return {loop:cur.src.loop, loopStart:cur.src.loopStart, loopEnd:cur.src.loopEnd, len:cur.src.buffer.length, bpm:cur.bpm, tone:cur.tone, pending:!!pending}; },
    loopData:function(name, b){ var L=getLoop(name,b); return Array.from(L.buf.getChannelData(0)); },
    clickData:function(name){ return Array.from(getClick(name)); },
    ensure:function(){ unlock(); return ctx; } };
  A.onSwap(onAudioSwap);
  window.__capyMetroActive={playing:function(){return playing;}, stop:function(){ stop(); }, stale:function(){ audioStale=true; }};
  window.__capyPages.metronome.unmount=function(){
    // Leaving /metronome/ via the SPA router: stop the scheduler/loop and drop listeners.
    try{ if(playing) stop(); }catch(e){}
    try{ stopLoop(); }catch(e){}
    try{ if(flashT){ clearTimeout(flashT); flashT=null; } }catch(e){}
    stopFns.forEach(function(f){ try{ f(); }catch(e){} }); // v29: never leave a hold-repeat timer running
    try{ A.offSwap(onAudioSwap); }catch(e){}
    window.__capyMetroActive=null;
    __off.forEach(function(f){ try{ f(); }catch(e){} }); __off=[];
    window.__metronome=null;
  };

  }};
})();

(function(){
  window.__capyPages=window.__capyPages||{};
  window.__capyPages.tuner={mount:function(){

  // ---- SPA lifecycle: remember document/window listeners so unmount() can remove them ----
  var __off=[];
  function __on(t, type, fn, opts){ t.addEventListener(type, fn, opts); __off.push(function(){ t.removeEventListener(type, fn, opts); }); }
  var KEY_REF='capybara.tuner.a4';
  var noteEl=document.getElementById('note'), nameEl=document.getElementById('noteName'), octEl=document.getElementById('noteOct'),
      needleEl=document.getElementById('needle'), centsEl=document.getElementById('cents'), hzEl=document.getElementById('hz'),
      msgEl=document.getElementById('msg'), toggleEl=document.getElementById('toggle');

  var REF_MIN=410, REF_MAX=480;
  var refInputEl=document.getElementById('refInput'), refRangeEl=document.getElementById('refRange'),
      refMinusEl=document.getElementById('refMinus'), refPlusEl=document.getElementById('refPlus');
  var refA=440;
  try{ var s=parseInt(localStorage.getItem(KEY_REF),10); if(s>=REF_MIN&&s<=REF_MAX) refA=s; }catch(e){}
  function clampRef(v){ return Math.min(REF_MAX,Math.max(REF_MIN,v)); }
  function renderRef(skipInput){
    if(!skipInput) refInputEl.value=String(refA); // always mirror, even while the field is being edited
    refRangeEl.setAttribute('aria-valuenow', refA);
    refRangeEl.style.setProperty('--p', ((refA-REF_MIN)/(REF_MAX-REF_MIN)*100)+'%');
    refRangeEl.style.setProperty('--pn', ((refA-REF_MIN)/(REF_MAX-REF_MIN)).toFixed(4));
  }
  function setRef(v, skipInput){
    v=parseInt(v,10); if(isNaN(v)) return;
    refA=clampRef(v); renderRef(skipInput);
    try{ localStorage.setItem(KEY_REF,String(refA)); }catch(e){}
    lastMidiFloat=null;
  }

  // -/+ : step immediately on pointerdown (short tap always changes by exactly 1),
  // hold to repeat with progressive acceleration. No click listener => no double-step.
  function refHoldRepeat(el, delta){
    var holdT=null, pid=null, holdStart=0;
    function stopRep(){ clearTimeout(holdT); holdT=null; pid=null; }
    function nextInterval(elapsed){
      if(elapsed<800) return 160;
      if(elapsed<1500) return 100;
      if(elapsed<2400) return 55;
      return 28;
    }
    function tick(){
      if(pid===null) return;
      setRef(refA+delta);
      holdT=setTimeout(tick, nextInterval(Date.now()-holdStart));
    }
    el.addEventListener('pointerdown', function(e){
      if(e.pointerType==='mouse' && e.button!==0) return;
      if(e.cancelable) e.preventDefault(); // keep refInput focused / keyboard open
      if(pid!==null && e.pointerId!==pid && e.isPrimary===false) return; // genuine extra finger while still held
      stopRep(); // v29: a new press always takes over
      pid=e.pointerId; holdStart=Date.now();
      try{ el.setPointerCapture(e.pointerId); }catch(err){}
      setRef(refA+delta);
      clearTimeout(holdT);
      holdT=setTimeout(tick, 350);
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(ev){
      el.addEventListener(ev, function(e){ if(pid===null || e.pointerId===pid) stopRep(); });
    });
    el.addEventListener('pointerleave', function(e){ if(pid!==null && !el.hasPointerCapture(pid)) stopRep(); });
    __on(window, 'blur', stopRep);
    __on(window, 'pointerup', function(e){ if(pid!==null && e.pointerId===pid) stopRep(); });
    __on(window, 'pointercancel', function(e){ if(pid!==null && e.pointerId===pid) stopRep(); });
    __on(document, 'visibilitychange', function(){ if(document.hidden) stopRep(); });
    refStopFns.push(stopRep);
    el.addEventListener('keydown', function(e){
      if(e.key==='Enter' || e.key===' ' || e.key==='Spacebar'){ e.preventDefault(); setRef(refA+delta); }
    });
    el.addEventListener('contextmenu', function(e){ e.preventDefault(); });
    ['mousedown','touchstart'].forEach(function(ev){ el.addEventListener(ev, function(e){ if(e.cancelable) e.preventDefault(); }, {passive:false}); });
  }
  var refStopFns=[];
  refHoldRepeat(refMinusEl,-1); refHoldRepeat(refPlusEl,1);

  // Custom slider via Pointer Events; never steals focus from the A4 input
  var RTHUMB=22, refDragId=null;
  function refKeepFocus(e){ if(e.cancelable) e.preventDefault(); }
  function refFromX(x){
    var r=refRangeEl.getBoundingClientRect(), span=Math.max(1, r.width-RTHUMB);
    var p=(x-r.left-RTHUMB/2)/span; p=Math.min(1,Math.max(0,p));
    return Math.round(REF_MIN+p*(REF_MAX-REF_MIN));
  }
  refRangeEl.addEventListener('pointerdown', function(e){
    if(e.pointerType==='mouse' && e.button!==0) return;
    refKeepFocus(e);
    refDragId=e.pointerId;
    try{ refRangeEl.setPointerCapture(e.pointerId); }catch(err){}
    setRef(refFromX(e.clientX));
  });
  refRangeEl.addEventListener('pointermove', function(e){
    if(refDragId===null || e.pointerId!==refDragId) return;
    refKeepFocus(e);
    setRef(refFromX(e.clientX));
  });
  function refEndDrag(e){ if(refDragId!==null && e.pointerId===refDragId) refDragId=null; }
  refRangeEl.addEventListener('pointerup', refEndDrag);
  refRangeEl.addEventListener('pointercancel', refEndDrag);
  refRangeEl.addEventListener('lostpointercapture', refEndDrag);
  __on(window, 'pointerup', refEndDrag);
  __on(window, 'pointercancel', refEndDrag);
  __on(window, 'blur', function(){ refDragId=null; });
  __on(document, 'visibilitychange', function(){ if(document.hidden) refDragId=null; });
  ['mousedown','touchstart'].forEach(function(ev){ refRangeEl.addEventListener(ev, refKeepFocus, {passive:false}); });
  refRangeEl.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  refRangeEl.addEventListener('keydown', function(e){
    if(e.key==='ArrowRight'||e.key==='ArrowUp'){ e.preventDefault(); setRef(refA+1); }
    else if(e.key==='ArrowLeft'||e.key==='ArrowDown'){ e.preventDefault(); setRef(refA-1); }
  });

  // editable A4 input: strict 3-digit maximum
  refInputEl.addEventListener('beforeinput', function(e){
    if(!e.data || !/\d/.test(e.data)) return;
    var sel=(refInputEl.selectionEnd||0)-(refInputEl.selectionStart||0);
    if(refInputEl.value.length - sel + e.data.replace(/\D/g,'').length > 3 && refInputEl.value.length - sel >= 3) e.preventDefault();
  });
  refInputEl.addEventListener('input', function(){
    var clean=refInputEl.value.replace(/\D/g,'').slice(0,3);
    if(refInputEl.value!==clean) refInputEl.value=clean;
    var v=parseInt(refInputEl.value,10);
    if(isNaN(v)) return;
    if(v>REF_MAX){ refInputEl.value=String(REF_MAX); setRef(REF_MAX); return; } // too high: clamp immediately
    if(v>=REF_MIN) setRef(v, true);                                           // below MIN: wait for Enter/blur (may be mid-typing)
  });
  function commitRefInput(){ var v=parseInt(refInputEl.value,10); if(isNaN(v)) v=refA; setRef(clampRef(v)); refInputEl.value=String(refA); }
  refInputEl.addEventListener('change', commitRefInput);
  refInputEl.addEventListener('blur', commitRefInput);
  refInputEl.addEventListener('keydown', function(e){
    if(e.key==='Enter'){ commitRefInput(); refInputEl.blur(); }
    else if(e.key==='ArrowUp' || e.key==='ArrowDown'){ // v29: keep the old number-input arrow stepping
      e.preventDefault(); commitRefInput(); setRef(refA+(e.key==='ArrowUp'?1:-1));
    }
  });
  renderRef();

  function setMsg(t, info){ msgEl.textContent=t||''; msgEl.className='msg'+(info?' info':''); }

  // ---- state ----
  var A=window.__capyAudio;
  var ctx=null, stream=null, source=null, hpFilter=null, analyser=null, buf=null, running=false, raf=0, starting=false;
  var NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  var lastMidiFloat=null, smoothCents=null, displayMidi=null, lastDetectTime=0, silentFrames=0;

  // ---- YIN pitch detection ----
  var yinBuf=null;
  function detectPitch(x, sr, tracking){
    var size=x.length, half=size>>1;
    if(!yinBuf || yinBuf.length!==half) yinBuf=new Float32Array(half);
    var tau, i;
    // remove any residual DC offset (HP filter upstream removes most of it)
    var mean=0;
    for(i=0;i<size;i++) mean+=x[i];
    mean/=size;
    if(mean!==0){ for(i=0;i<size;i++) x[i]-=mean; }
    for(tau=0;tau<half;tau++) yinBuf[tau]=0;
    for(tau=1;tau<half;tau++){
      var sum=0;
      for(i=0;i<half;i++){ var d=x[i]-x[i+tau]; sum+=d*d; }
      yinBuf[tau]=sum;
    }
    var runningSum=0;
    yinBuf[0]=1;
    for(tau=1;tau<half;tau++){ runningSum+=yinBuf[tau]; yinBuf[tau]= runningSum>0 ? yinBuf[tau]*tau/runningSum : 1; }
    var threshold=0.16; // slightly looser: sustained voice with vibrato/breathiness
    var minTau=Math.max(2, Math.floor(sr/1300)), maxTau=Math.min(half-1, Math.ceil(sr/55));
    var found=-1;
    for(tau=minTau;tau<=maxTau;tau++){
      if(yinBuf[tau]<threshold){
        while(tau+1<=maxTau && yinBuf[tau+1]<yinBuf[tau]) tau++;
        found=tau; break;
      }
    }
    if(found<0){
      // fallback: global minimum if reasonably periodic
      var best=minTau; for(tau=minTau;tau<=maxTau;tau++) if(yinBuf[tau]<yinBuf[best]) best=tau;
      var limit=0.42;
      if(tracking && lastMidiFloat!==null && yinBuf[best]<0.45){
        // while tracking, accept a slightly less periodic frame if it is the same note (+/-2 semitones)
        var cm=69+12*Math.log2((sr/best)/refA);
        if(Math.abs(cm-lastMidiFloat)<=2) limit=0.45;
      }
      if(yinBuf[best]<limit) found=best; else return -1;
    }
    // parabolic interpolation
    var better=found;
    if(found>0 && found<half-1){
      var s0=yinBuf[found-1], s1=yinBuf[found], s2=yinBuf[found+1];
      var denom=2*(2*s1-s2-s0);
      if(denom!==0) better=found + (s2-s0)/denom;
    }
    return sr/better;
  }

  function rms(x){ var s=0; for(var i=0;i<x.length;i++) s+=x[i]*x[i]; return Math.sqrt(s/x.length); }

  function showIdle(){
    noteEl.className='note idle'; nameEl.textContent='—'; octEl.textContent='';
    needleEl.className='needle'; centsEl.textContent=''; centsEl.className='cents'; hzEl.textContent='';
    lastMidiFloat=null; smoothCents=null; displayMidi=null;
  }

  function update(freq){
    var midiFloat=69+12*Math.log2(freq/refA);
    // gentle smoothing in log-frequency domain; jump immediately on note change
    if(lastMidiFloat===null || Math.abs(midiFloat-lastMidiFloat)>0.6) lastMidiFloat=midiFloat;
    else lastMidiFloat = lastMidiFloat*0.7 + midiFloat*0.3;

    var nearest=Math.round(lastMidiFloat);
    // hysteresis so a pitch hovering near the boundary doesn't flicker between notes
    if(displayMidi!==null && Math.abs(lastMidiFloat-displayMidi)<0.6) nearest=displayMidi;
    displayMidi=nearest;
    var cents=(lastMidiFloat-nearest)*100;
    if(smoothCents===null || Math.abs(cents-smoothCents)>15) smoothCents=cents;
    else smoothCents=smoothCents*0.6+cents*0.4;

    var pc=((nearest%12)+12)%12, oct=Math.floor(nearest/12)-1;
    nameEl.textContent=NAMES[pc]; octEl.textContent=String(oct);
    var rc=Math.round(smoothCents);
    var intune=Math.abs(smoothCents)<=3;
    noteEl.className='note'+(intune?' intune':'');
    needleEl.className='needle show'+(intune?' intune':'');
    var pos=50+Math.max(-50,Math.min(50,smoothCents));
    needleEl.style.left=pos+'%';
    centsEl.textContent=(rc>0?'+':'')+rc+'¢';
    centsEl.className='cents'+(intune?' intune':'');
    hzEl.textContent=freq.toFixed(1)+' Hz';
  }

  var lastProcess=0, HOLD_MS=1000;
  function loop(ts){
    if(!running) return;
    raf=requestAnimationFrame(loop);
    if(ts-lastProcess<40) return; // ~25 analyses/sec
    lastProcess=ts;
    analyser.getFloatTimeDomainData(buf);
    var level=rms(buf);
    // hysteresis: idle needs a clearer onset (0.003); while tracking, follow soft sustains /
    // decaying tails down to 0.0012
    var isTracking = lastDetectTime>0 && (ts-lastDetectTime<=HOLD_MS);
    var gate = isTracking ? 0.0012 : 0.003;
    var freq=-1;
    if(level>gate) freq=detectPitch(buf, ctx.sampleRate, isTracking);
    if(freq>50 && freq<1400){
      silentFrames=0; lastDetectTime=ts;
      update(freq);
    } else {
      silentFrames++;
      if(ts-lastDetectTime>HOLD_MS) showIdle(); // hold last reading briefly between plucks / short dips
    }
  }

  function micError(err){
    var n=err && err.name;
    if(n==='NotAllowedError' || n==='PermissionDeniedError' || n==='SecurityError')
      return 'Microphone permission denied. Allow microphone access in your browser\'s site settings and try again.';
    if(n==='NotFoundError' || n==='DevicesNotFoundError') return 'No microphone found.';
    if(n==='NotReadableError' || n==='TrackStartError') return 'Microphone is unavailable. It may be in use by another app.';
    if(n==='OverconstrainedError') return 'The microphone does not support the required audio settings.';
    return 'Could not enable microphone: '+(err && err.message ? err.message : 'unknown error');
  }

  function setSession(type){
    if('audioSession' in navigator){ try{ navigator.audioSession.type=type; }catch(e){} }
  }
  var setAudioSession=setSession;

  var micGen=0; // invalidates pending getUserMedia requests after stop/navigation
  function startMic(){
    if(starting || running) return;
    stopTone(true); // reference tone off + its playback context closed before switching to play-and-record
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      setMsg(window.isSecureContext ? 'This browser does not support microphone access.' : 'Microphone access requires an HTTPS connection.');
      return;
    }
    starting=true;
    A.setMicActive(true);
    var gen=++micGen;
    // iOS Safari: Piano/Metronome leave the audio session in 'playback', which blocks microphone
    // capture. 'play-and-record' re-enables the mic; must be set before getUserMedia / AudioContext.
    setSession('play-and-record');
    var AC=window.AudioContext||window.webkitAudioContext;
    // create/resume synchronously inside the tap handler (iOS Safari requirement)
    if(ctx && ctx.state!=='closed'){ var oc=ctx; ctx=null; try{ oc.close(); }catch(e){} }
    ctx=new AC(); // always a fresh recording context for this mic session
    if(ctx.state!=='running'){ var p=ctx.resume(); if(p&&p.catch) p.catch(function(){}); }
    setMsg('Enabling microphone…', true);
    var MIC_OPTS={ audio:{ echoCancellation:false, noiseSuppression:false, autoGainControl:false } };
    navigator.mediaDevices.getUserMedia(MIC_OPTS)
      .catch(function(err){
        var n=err && err.name;
        if(gen!==micGen || n==='NotAllowedError' || n==='PermissionDeniedError' || n==='SecurityError') throw err;
        // one retry with the default session in case 'play-and-record' is rejected
        setSession('auto');
        return navigator.mediaDevices.getUserMedia(MIC_OPTS);
      })
      .then(function(s){
        if(gen!==micGen || !starting){ // stopped or left the page while permission prompt was open
          s.getTracks().forEach(function(t){ t.stop(); });
          return;
        }
        stream=s;
        if(!ctx || ctx.state==='closed') ctx=new AC();
        if(ctx.state!=='running') ctx.resume();
        source=ctx.createMediaStreamSource(stream);
        analyser=ctx.createAnalyser();
        analyser.fftSize = ctx.sampleRate>50000 ? 8192 : 4096;
        buf=new Float32Array(analyser.fftSize);
        // 45 Hz high-pass: removes DC bias, breath rumble and handling noise;
        // leaves low bass voices (~55 Hz) and guitar low E2 (82.4 Hz) intact
        hpFilter=ctx.createBiquadFilter();
        hpFilter.type='highpass'; hpFilter.frequency.value=45; hpFilter.Q.value=0.707;
        source.connect(hpFilter);
        hpFilter.connect(analyser);
        running=true; starting=false; lastDetectTime=0; lastProcess=0;
        toggleEl.textContent='STOP MIC'; toggleEl.classList.add('on'); toggleEl.setAttribute('aria-pressed','true');
        setMsg('Play or sing a note', true);
        showIdle();
        raf=requestAnimationFrame(loop);
      })
      .catch(function(err){
        if(gen!==micGen) return;
        starting=false;
        A.setMicActive(false);
        closeCtx(); // v29: don't leak the recording AudioContext created before getUserMedia
        setSession('playback'); // v29: leave play-and-record so playback is routed to the loudspeaker
        setMsg(micError(err));
      });
  }
  function releaseStream(){
    if(source){ try{source.disconnect();}catch(e){} source=null; }
    if(hpFilter){ try{hpFilter.disconnect();}catch(e){} hpFilter=null; }
    if(analyser){ try{analyser.disconnect();}catch(e){} analyser=null; }
    if(stream){ stream.getTracks().forEach(function(t){ try{t.stop();}catch(e){} }); stream=null; }
  }
  function closeCtx(){
    if(ctx){ var c=ctx; ctx=null; if(c.state!=='closed'){ try{ var p=c.close(); if(p&&p.catch) p.catch(function(){}); }catch(e){} } }
  }
  // Stop the microphone, fully release it, close the recording AudioContext and
  // reset the iOS audio session to 'auto' (Piano/Metronome switch it to 'playback' themselves).
  function stopMic(keepMsg){
    micGen++; starting=false;
    running=false; if(raf) cancelAnimationFrame(raf); raf=0;
    releaseStream();
    closeCtx();
    A.setMicActive(false);
    setSession('playback'); // mic off: back to loudspeaker playback for reference tones
    A.markStale(); // v29: leaving play-and-record can detach the playback route; next touchend/click swaps safely
    A.resume();
    toggleEl.textContent='ENABLE MIC'; toggleEl.classList.remove('on'); toggleEl.setAttribute('aria-pressed','false');
    if(!keepMsg) setMsg('Tap ENABLE MIC to start', true);
    showIdle();
  }
  toggleEl.addEventListener('click', function(){ running ? stopMic() : startMic(); });
  function stopAllAudio(){
    if(running||starting||stream) stopMic(true);
    stopTone(true);
    A.setMicActive(false);
  }
  __on(window, 'pagehide', stopAllAudio);
  __on(window, 'beforeunload', stopAllAudio);
  __on(document, 'visibilitychange', function(){ if(document.hidden){ stopMic(); stopTone(true); setSession('auto'); toneStale=true; } });
  // returning via back/forward cache
  __on(window, 'pageshow', function(e){ if(e.persisted){ stopMic(); stopTone(true); } });


  // ---- universal reference tones: A4, Bb4, C4, E4, F4 (concert pitch for all instruments) ----
  var TONES=[
    {name:'A4', midi:69}, {name:'B\u266d4', midi:70}, {name:'C4', midi:60}, {name:'E4', midi:64}, {name:'F4', midi:65}
  ];
  var toneGridEl=document.getElementById('toneGrid'), toneNowEl=document.getElementById('toneNow');
  var toneBtns=TONES.map(function(tn,i){
    var b=document.createElement('button');
    b.type='button'; b.className='sq rtone'; b.dataset.idx=i;
    var n=document.createElement('span'); n.textContent=tn.name;
    b.appendChild(n);
    b.setAttribute('aria-pressed','false');
    b.setAttribute('aria-label','Play reference tone '+tn.name);
    toneGridEl.appendChild(b);
    return b;
  });
  var toneCtx=null, toneVoice=null, toneIdx=-1, toneSeq=0;
  function toneFreq(i){ return refA*Math.pow(2,(TONES[i].midi-69)/12); }
  function renderTones(){
    toneBtns.forEach(function(b,i){ b.setAttribute('aria-pressed', i===toneIdx ? 'true':'false'); });
    toneNowEl.textContent = toneIdx>=0 ? TONES[toneIdx].name+' \u00b7 '+toneFreq(toneIdx).toFixed(1)+' Hz' : '';
  }
  // iOS: another app using the mic interrupts our AudioContext; resuming it can stay silent.
  var toneStale=false;
  function bounceSession(type){
    if('audioSession' in navigator){ try{ navigator.audioSession.type='auto'; navigator.audioSession.type=type; }catch(e){} }
  }
  // Reference tones play on the ONE shared AudioContext (window.__capyAudio), normally already
  // unlocked by the top-nav tap that opened the tuner, so the first tone tap sounds immediately.
  function ensureToneCtx(){
    if(toneCtx && toneCtx.state==='closed') toneCtx=null;
    // v29: never destroy the shared context here; capy-audio.js atomically swaps it on touchend/click
    if(toneCtx && toneCtx.state==='closed') toneCtx=null;
    toneStale=false;
    A.unlock(); // session 'playback' + resume + silent tick, synchronously inside the gesture
    toneCtx=A.ctx;
    return toneCtx;
  }
  // warm steady tone: fundamental + gentle 2nd (~0.28) + subtle 3rd (~0.10) through a soft lowpass
  function startVoice(freq){
    var c=toneCtx, t=c.currentTime;
    var out=c.createGain(); out.gain.setValueAtTime(0.0001,t);
    out.gain.exponentialRampToValueAtTime(0.32, t+0.03); // 30ms fade-in
    var lp=c.createBiquadFilter(); lp.type='lowpass'; lp.Q.value=0.5;
    lp.frequency.setValueAtTime(Math.min(6000, Math.max(900, freq*6)), t);
    out.connect(lp); lp.connect(c.destination);
    var oscs=[], parts=[[1,1.0,'sine'],[2,0.28,'sine'],[3,0.10,'sine']];
    parts.forEach(function(pt){
      var o=c.createOscillator(), g=c.createGain();
      o.type=pt[2]; o.frequency.setValueAtTime(freq*pt[0], t);
      g.gain.value=pt[1];
      o.connect(g); g.connect(out); o.start(t); oscs.push(o);
    });
    return {out:out, lp:lp, oscs:oscs};
  }
  function fadeVoice(v, done){
    if(!v || !toneCtx) return;
    var t=toneCtx.currentTime;
    try{
      v.out.gain.cancelScheduledValues(t);
      v.out.gain.setValueAtTime(Math.max(0.0001, v.out.gain.value), t);
      v.out.gain.exponentialRampToValueAtTime(0.0001, t+0.04); // 40ms fade-out
    }catch(e){}
    v.oscs.forEach(function(o){ try{ o.stop(t+0.06); }catch(e){} });
    setTimeout(function(){ try{ v.out.disconnect(); v.lp.disconnect(); }catch(e){} if(done) done(); }, 120);
  }
  function retuneVoice(v, freq){
    if(!v || !toneCtx) return;
    var t=toneCtx.currentTime;
    v.oscs.forEach(function(o,k){ try{ o.frequency.setTargetAtTime(freq*(k+1), t, 0.015); }catch(e){} });
    try{ v.lp.frequency.setTargetAtTime(Math.min(6000, Math.max(900, freq*6)), t, 0.015); }catch(e){}
  }
  function playTone(i){
    // reference tone is playback: release the microphone first
    if(running || starting || stream) stopMic(true);
    bounceSession('playback');
    setSession('playback');
    ensureToneCtx();
    var old=toneVoice;
    toneVoice=startVoice(toneFreq(i));
    if(old) fadeVoice(old);
    toneIdx=i; renderTones();
  }
  function stopTone(closeCtxToo){
    toneSeq++;
    var v=toneVoice, c=toneCtx;
    toneVoice=null; toneIdx=-1;
    if(v) fadeVoice(v);
    if(closeCtxToo){
      toneCtx=null; // shared context stays open for the other tabs
    }
    renderTones();
  }
  function toggleTone(i){
    if(toneIdx===i){ stopTone(false); return; }
    playTone(i);
  }
  toneBtns.forEach(function(b,i){ b.addEventListener('click', function(){ toggleTone(i); }); });
  // live retune when A4 calibration changes
  var _setRef=setRef;
  setRef=function(v, skipInput){ _setRef(v, skipInput); if(toneVoice && toneIdx>=0) retuneVoice(toneVoice, toneFreq(toneIdx)); renderTones(); };
  renderTones();

  showIdle();
  function onAudioSwap(newCtx){
    if(!newCtx) return;
    var i=toneIdx, was=!!toneVoice;
    toneVoice=null; toneCtx=newCtx; toneStale=false;
    if(was && i>=0){ toneVoice=startVoice(toneFreq(i)); toneIdx=i; renderTones(); }
  }
  A.onSwap(onAudioSwap);
  window.__tuner={ detectPitch:detectPitch, get running(){return running;}, get starting(){return starting;}, get refA(){return refA;}, get ctxState(){return ctx?ctx.state:null;}, get streamLive(){return stream?stream.getTracks().some(function(t){return t.readyState==='live';}):false;},
    get toneIdx(){return toneIdx;}, get tonePlaying(){return !!toneVoice;}, get toneCtxState(){return toneCtx?toneCtx.state:null;}, get toneStale(){return toneStale;},
    get toneLevel(){ return toneVoice ? toneVoice.out.gain.value : 0; },
    toneFreqs:function(){ return toneVoice ? toneVoice.oscs.map(function(o){return +o.frequency.value.toFixed(2);}) : null; },
    get session(){ return ('audioSession' in navigator)?navigator.audioSession.type:null; } };
  window.__capyPages.tuner.unmount=function(){
    // Leaving /tuner/ via the SPA router: stop mic + analysis + reference tone, restore 'playback'
    // so the piano / metronome tabs immediately play at full speaker volume.
    try{ if(running||starting||stream) stopMic(true); }catch(e){}
    try{ stopTone(true); }catch(e){}
    A.setMicActive(false);
    A.markStale(); // v29
    setSession('playback');
    refStopFns.forEach(function(f){ try{ f(); }catch(e){} });
    try{ A.offSwap(onAudioSwap); }catch(e){}
    __off.forEach(function(f){ try{ f(); }catch(e){} }); __off=[];
    window.__tuner=null;
  };
  }};
})();
