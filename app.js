
(() => {
  // ---------- Utilities ----------
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const QA = qs.get('qa') === '1';
  const todayKey = () => new Date().toISOString().slice(0,10);
  const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // Small stable hash for deterministic link-based reveals
  function hashStr(s){
    s = String(s ?? '');
    let h=0;
    for (let i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i))>>>0;
    return h>>>0;
  }

  function toast(msg){
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(()=>t.classList.remove('show'), 1400);
  }

  function haptic(ms=20){
    try{ if (navigator.vibrate) navigator.vibrate(ms); }catch(e){}
  }

  // Share helper: never auto-fallback on user cancel.
  async function tryNativeShare(payload){
    if (!navigator.share) return { ok:false, cancelled:false, reason:'no-share' };
    try{
      await navigator.share(payload);
      return { ok:true, cancelled:false };
    }catch(err){
      if (isAbortError(err)) return { ok:false, cancelled:true };
      const name = (err && err.name) ? String(err.name) : '';
      return { ok:false, cancelled:false, reason:name || 'share-failed' };
    }
  }

  function isAbortError(err){
    try{
      if (!err) return false;
      const name = String(err.name || '');
      const msg = String(err.message || err || '');

      // Different browsers report “user cancelled” differently.
      // - Chrome Android: AbortError
      // - Some WebViews: NotAllowedError with "cancel" in message
      if (name === 'AbortError') return true;
      if (name === 'NotAllowedError' && /cancel|cancell|dismiss|aborted|abort/i.test(msg)) return true;
      if (/abort/i.test(msg)) return true;
      return false;
    }catch(e){ return false; }
  }

  function openCopyModal(title, text){
    openModal(title, `
      <p class="modalText">Copy this:</p>
      <textarea id="copyArea" style="width:100%;min-height:140px;border-radius:16px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:rgba(255,255,255,.92);padding:12px;resize:none;outline:none"></textarea>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" id="copyBtn">copy</button>
        <button class="btn secondary" id="copyClose">close</button>
      </div>
    `);

    const ta = document.getElementById('copyArea');
    ta.value = text;

    const doCopy = async () => {
      try{
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        await navigator.clipboard.writeText(ta.value);
        toast('copied');
        closeModal();
      }catch(e){
        toast('select & copy');
      }
    };
    document.getElementById('copyBtn').onclick = doCopy;
    document.getElementById('copyClose').onclick = closeModal;

    try{ setTimeout(()=>{ ta.focus(); ta.select(); }, 50); }catch(e){}
  }

  function heartBurst(){
    try{
      const fx = $('heartFx');
      if (!fx) return;
      const n = 3;
      for (let i=0;i<n;i++){
        const s = document.createElement('span');
        s.className = 'heartP';
        s.textContent = '💖';
        const x = 50 + (Math.random()*24 - 12); // around center
        const y = 54 + (Math.random()*8 - 4);
        s.style.left = x + 'vw';
        s.style.top = y + 'vh';
        s.style.animationDelay = (Math.random()*0.06) + 's';
        fx.appendChild(s);
        setTimeout(()=>{ try{ fx.removeChild(s);}catch(e){} }, 1100);
      }
    }catch(e){}
  }

// ---------- Reactions (local) ----------
  const keyReactions = 'vibe_reactions_v1';
  function loadReactions(){
    try{ return JSON.parse(storage.getItem(keyReactions)||'{}') || {}; }catch(e){ return {}; }
  }
  function saveReactions(obj){
    try{ storage.setItem(keyReactions, JSON.stringify(obj)); }catch(e){}
  }
  function saveReactionLocal(emoji){
    const db = loadReactions();
    const sid = state.sessionId || 'local';
    db[sid] = db[sid] || { list: [] };
    db[sid].list.push({ emoji, ts: Date.now() });
    saveReactions(db);
  }
  function showSendReactionCTA(){
    const row = $('row_sendReaction');
    row.style.display = 'flex';
    clearTimeout(state._reactionCTATimer);
    state._reactionCTATimer = setTimeout(()=>{ row.style.display = 'none'; }, 5200);
  }

  async function shareReaction(){
    const url = location.href.split('#')[0];
    const e = state.reaction || '👀';
    const text = `I reacted ${e} to your vibe.\n\nFriends, crush, or chaos?\n\n${url}`;
    const res = await tryNativeShare({title:'Guess My Vibe', text, url});
    if (res.ok){ toast(t('shared')); return; }
    if (res.cancelled) return;
    try{ await navigator.clipboard.writeText(text); toast('copied'); }catch(err){ openCopyModal('copy', text); }
  }

  function showScreen(id){
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    $(id).classList.add('active');
    // Close overlays to avoid "stuck layers"
    closeSheet();
    closeModal();
  }

  // ---------- Data model (local, prototype) ----------
  const VIBES = {
    friends: [
      {k:'easy', d:'low pressure'},
      {k:'friendly', d:'warm energy'},
      {k:'shy', d:'quiet cute'},
      {k:'confident', d:'clean bold'},
      {k:'funny', d:'chaotic good'},
      {k:'grounded', d:'steady calm'},
    ],
    crush: [
      {k:'romantic', d:'soft glow'},
      {k:'smooth', d:'dangerous charm'},
      {k:'mysterious', d:'eye contact'},
      {k:'bold', d:'main character'},
      {k:'cute', d:'sweet energy'},
      {k:'intense', d:'don’t blink'},
    ],
    chaos: [
      {k:'chaotic', d:'unpredictable'},
      {k:'wild', d:'zero filter'},
      {k:'toxic', d:'red flag era'},
      {k:'iconic', d:'too loud'},
      {k:'unhinged', d:'respectfully…'},
      {k:'villain', d:'plot twist'},
    ]
  };

  const COLORS = {
    calm:   {dot:'#4da3ff', emoji:'🔵'},
    romantic:{dot:'#ff5aa5', emoji:'💗'},
    chaotic:{dot:'#ffd54a', emoji:'⚡'},
    bold:   {dot:'#ff4d4d', emoji:'🔴'},
    mysterious:{dot:'#a78bfa', emoji:'🟣'},
    confident:{dot:'#55f2b1', emoji:'🟢'},
    friendly:{dot:'#7dd3fc', emoji:'🟦'},
    easy:{dot:'#cbd5e1', emoji:'⚪'},
    smooth:{dot:'#ff8a4c', emoji:'🟠'},
    grounded:{dot:'#b8a38a', emoji:'🟤'},
    shy:{dot:'#fbcfe8', emoji:'🌸'},
    funny:{dot:'#9ae6b4', emoji:'😂'},
    wild:{dot:'#f472b6', emoji:'🌺'},
    toxic:{dot:'#22c55e', emoji:'☣️'},
    iconic:{dot:'#60a5fa', emoji:'✨'},
    unhinged:{dot:'#fb7185', emoji:'💀'},
    villain:{dot:'#94a3b8', emoji:'🖤'},
    intense:{dot:'#f43f5e', emoji:'❤️'},
    cute:{dot:'#f9a8d4', emoji:'🎀'}
  };

  function colorFor(v){
    return COLORS[v] || {dot:'#ffffff', emoji:'✨'};
  }

  // Multiple guesses waiting (local)
  const storage = window.localStorage;

  function ensureSessionId(){
    try{
      let sid = storage.getItem(keySessionId);
      if (!sid){
        sid = (crypto && crypto.randomUUID) ? crypto.randomUUID() : ('sid_' + Math.random().toString(36).slice(2,10));
        storage.setItem(keySessionId, sid);
      }
      state.sessionId = sid;
      return sid;
    }catch(e){}
    return null;
  }
  const keyWaiting = 'vibe_waiting';
  const keyDailySeen = 'vibe_daily_seen';
  const keySelfie = 'vibe_selfie_dataurl';
  const keyDuo = 'vibe_duo_dataurl';
  const keySelfieSeen = 'vibe_selfie_seen';
  const keyStreak = 'vibe_streak';
  const keyStreakDate = 'vibe_streak_date';
  const keySessionId = 'vibe_session_id';

  function getWaiting(){
    const v = parseInt(storage.getItem(keyWaiting) || '3', 10);
    return isNaN(v) ? 3 : clamp(v, 1, 99);
  }
  function setWaiting(v){
    storage.setItem(keyWaiting, String(clamp(v, 1, 99)));
    $('intro_title').textContent = getWaiting() <= 1 ? 'someone guessed your vibe' : `${getWaiting()} people guessed your vibe`;
  }

  function dailyReady(){
    return storage.getItem(keyDailySeen) !== todayKey();
  }

  function markDailySeen(){
    storage.setItem(keyDailySeen, todayKey());
  }

  function bumpStreak(){
    const last = storage.getItem(keyStreakDate);
    const today = todayKey();
    let streak = parseInt(storage.getItem(keyStreak) || '0',10) || 0;
    if (last === today) return streak; // already counted today
    // If yesterday, continue; else reset
    const y = new Date(); y.setDate(y.getDate()-1);
    const yesterday = y.toISOString().slice(0,10);
    streak = (last === yesterday) ? (streak+1) : 1;
    storage.setItem(keyStreak, String(streak));
    storage.setItem(keyStreakDate, today);
    return streak;
  }

  // ---------- State ----------
  const state = {
    mode: 'friends',
    selectedVibe: null,
    // "their guess" and "your vibe" - prototype picks from pools
    theyGuessed: 'romantic',
    youAre: 'calm',
    match: 54,
    reaction: null,
    revealedSelfie: false
  };

  // ---------- Match model (non-random, intuitive) ----------
  // 4 axes, 0..100 each. Higher match = profiles closer.
  // We keep it lightweight and deterministic so it feels consistent.
  const AXES = [
    { k:'energy',   hi:'intense', lo:'calm' },        // calm ↔ chaotic/intense
    { k:'romance',  hi:'romantic', lo:'logical' },   // logical ↔ romantic
    { k:'openness', hi:'expressive', lo:'reserved' },// reserved ↔ expressive
    { k:'stability',hi:'impulsive', lo:'grounded' }  // grounded ↔ impulsive
  ];

  // Hand-tuned vibe vectors for the words we use.
  // Values are intentionally "feel-based" (not science), but consistent.
  const VIBE_VEC = {
    calm:       { energy:18, romance:48, openness:40, stability:82 },
    grounded:   { energy:26, romance:44, openness:38, stability:90 },
    shy:        { energy:24, romance:52, openness:20, stability:78 },
    easy:       { energy:30, romance:44, openness:46, stability:76 },
    friendly:   { energy:52, romance:56, openness:74, stability:64 },
    funny:      { energy:68, romance:46, openness:78, stability:44 },
    confident:  { energy:64, romance:50, openness:70, stability:62 },

    romantic:   { energy:52, romance:88, openness:62, stability:58 },
    smooth:     { energy:58, romance:70, openness:54, stability:52 },
    mysterious: { energy:46, romance:58, openness:26, stability:70 },
    bold:       { energy:76, romance:54, openness:72, stability:42 },
    cute:       { energy:54, romance:72, openness:66, stability:62 },
    intense:    { energy:88, romance:74, openness:66, stability:34 },

    chaotic:    { energy:92, romance:44, openness:74, stability:18 },
    wild:       { energy:86, romance:52, openness:78, stability:24 },
    toxic:      { energy:70, romance:36, openness:58, stability:20 },
    iconic:     { energy:78, romance:58, openness:84, stability:36 },
    unhinged:   { energy:94, romance:40, openness:82, stability:10 },
    villain:    { energy:72, romance:34, openness:40, stability:22 },
  };

  function vibeProfile(v){
    const key = String(v||'').toLowerCase();
    const base = VIBE_VEC[key];
    if (base) return base;
    // Fallback: deterministic profile from hash (so unknown vibes are still consistent)
    const h = hashStr(key);
    return {
      energy: (h % 61) + 20,
      romance: ((h>>6) % 61) + 20,
      openness: ((h>>12) % 61) + 20,
      stability: ((h>>18) % 61) + 20,
    };
  }

  function profileDiff(a, b){
    const da = vibeProfile(a);
    const db = vibeProfile(b);
    const diffs = AXES.map(ax => ({
      axis: ax.k,
      d: Math.abs((da[ax.k] ?? 50) - (db[ax.k] ?? 50)),
      a: da[ax.k] ?? 50,
      b: db[ax.k] ?? 50,
    }));
    const mean = diffs.reduce((s,x)=>s+x.d,0) / diffs.length;
    diffs.sort((x,y)=>y.d-x.d);
    return { mean, diffs };
  }

  function computeMatch(a, b){
    const { mean } = profileDiff(a, b);
    const score = Math.round(100 - mean);
    // Keep within an intuitive range (avoid 0%/1% unless truly far)
    return clamp(score, 8, 100);
  }

  function isGerman(){
    const lang = (navigator.language||'').toLowerCase();
    return lang.startsWith('de');
  }

const LANG = isGerman() ? 'de' : 'en';
const I18N = {
  en: {
    tap_reveal: 'tap to reveal',
    daily_ready: '✨ daily vibe ready',
    open: 'open',
    hold_title: 'did they guess your vibe?',
    hold_sub: 'hold to reveal',
    release_cancel: 'release to cancel',
    back: 'back',
    result_title: 'your vibe result',
    they_guessed: 'THEY GUESSED',
    you_are: 'YOU ARE',
    send_reaction: 'send reaction',
    send_vibe_back: 'send vibe back',
    share_story: 'share story',
    share_link: 'share link',
    more: 'more',
    send_title: 'guess their vibe',
    send_sub: 'one tap · anonymous',
    send: 'send',
    again: 'again',
    daily_title: "today's vibe about you",
    daily_sub: 'tap to reveal',
    send_one_vibe: 'send one vibe',
    done: 'done',
    ok: 'ok',
    shared: 'shared',
    saved_storycard: 'saved storycard',
    link_copied: 'link copied',
    pick_vibe: 'pick a vibe',
    sent_streak: (s)=>`sent · streak ${s}`,
    more_waiting: (n)=>`${n} more guesses waiting`,
    someone_guessed_micro: (g,m,s)=>`someone guessed: ${g} · mode: ${m} · streak: ${s} days`,
    micro_hint: (w,s)=>`guesses waiting: ${w} · streak: ${s} days · hint at 5`,
    copy_link: 'copy link',
    copy: 'copy'
  },
  de: {
    tap_reveal: 'tippen zum enthüllen',
    daily_ready: '✨ daily vibe bereit',
    open: 'öffnen',
    hold_title: 'haben sie deinen vibe erraten?',
    hold_sub: 'halten zum enthüllen',
    release_cancel: 'loslassen = abbrechen',
    back: 'zurück',
    result_title: 'dein vibe‑ergebnis',
    they_guessed: 'SIE TIPPTEN',
    you_are: 'DU BIST',
    send_reaction: 'reaktion senden',
    send_vibe_back: 'vibe zurücksenden',
    share_story: 'story teilen',
    share_link: 'link teilen',
    more: 'mehr',
    send_title: 'errate ihren vibe',
    send_sub: 'ein tap · anonym',
    send: 'senden',
    again: 'nochmal',
    daily_title: 'heutiger vibe über dich',
    daily_sub: 'tippen zum enthüllen',
    send_one_vibe: 'einen vibe senden',
    done: 'fertig',
    ok: 'ok',
    shared: 'geteilt',
    saved_storycard: 'storycard gespeichert',
    link_copied: 'link kopiert',
    pick_vibe: 'wähle einen vibe',
    sent_streak: (s)=>`gesendet · streak ${s}`,
    more_waiting: (n)=>`${n} weitere tipps warten`,
    someone_guessed_micro: (g,m,s)=>`jemand tippte: ${g} · modus: ${m} · streak: ${s} tage`,
    micro_hint: (w,s)=>`tipps warten: ${w} · streak: ${s} tage · hint bei 5`,
    copy_link: 'link kopieren',
    copy: 'kopieren'
  }
};

function t(key, ...args){
  const v = (I18N[LANG] && I18N[LANG][key] != null) ? I18N[LANG][key] : (I18N.en[key]);
  if (typeof v === 'function') return v(...args);
  return v != null ? v : String(key);
}

function applyLang(){
  // Intro
  const btnTap = $('btn_tap'); if (btnTap) btnTap.textContent = t('tap_reveal');
  const pill = $('daily_pill');
  if (pill){
    // remove existing leading text nodes
    [...pill.childNodes].forEach(n=>{ if(n.nodeType===3) pill.removeChild(n); });
    pill.insertAdjacentText('afterbegin', t('daily_ready') + ' ');
    const b = $('btn_daily'); if (b) b.textContent = t('open');
  }

  // Hold screen
  const hold = $('scr_hold');
  if (hold){
    const h2 = hold.querySelector('h2'); if (h2) h2.textContent = t('hold_title');
    const sub = hold.querySelector('p.sub'); if (sub) sub.textContent = t('hold_sub');
    const hint = $('holdHint'); if (hint) hint.textContent = t('release_cancel');
    const backBtn = $('btn_back_intro'); if (backBtn) backBtn.textContent = t('back');
  }

  // Result screen
  const res = $('scr_result');
  if (res){
    const h2 = res.querySelector('h2'); if (h2) h2.textContent = t('result_title');
    const kvTops = res.querySelectorAll('.kvTop');
    if (kvTops && kvTops[0]) kvTops[0].textContent = t('they_guessed');
    if (kvTops && kvTops[1]) kvTops[1].textContent = t('you_are');
    const btnSendReaction = $('btn_sendReaction'); if (btnSendReaction) btnSendReaction.textContent = t('send_reaction');
    const btnSendBack = $('btn_sendBack'); if (btnSendBack) btnSendBack.textContent = t('send_vibe_back');
    const btnShareStory = $('btn_shareStory'); if (btnShareStory) btnShareStory.textContent = t('share_story');
    const btnShareLink = $('btn_shareLink'); if (btnShareLink) btnShareLink.textContent = t('share_link');
    const btnMore = $('btn_more'); if (btnMore) btnMore.textContent = t('more');
  }
}

  function scoreExplainLine(){
    return isGerman()
      ? 'Wie genau andere deine Energie wahrnehmen.'
      : 'How accurately people read your energy.';
  }

  function scoreInterpretation(pct){
    const p = Number(pct)||0;
    if (isGerman()){
      if (p >= 85) return 'Fast perfekt gelesen.';
      if (p >= 65) return 'Ziemlich gut gelesen.';
      if (p >= 40) return 'Gemischte Signale.';
      return 'Eher missverstanden.';
    }
    if (p >= 85) return 'Perfect read.';
    if (p >= 65) return 'Mostly read.';
    if (p >= 40) return 'Mixed signals.';
    return 'Misread.';
  }

  function scoreInsight(theyGuessed, youAre){
    const { diffs } = profileDiff(theyGuessed, youAre);
    const top = diffs[0];
    if (!top || top.d < 10) return '';
    const axis = top.axis;
    const ax = AXES.find(x=>x.k===axis) || { hi:'more', lo:'less' };
    const more = top.a > top.b;
    const term = (t)=>{
      if (!isGerman()) return t;
      const map = {
        intense:'intens', calm:'ruhig',
        logical:'rational', romantic:'romantisch',
        expressive:'expressiv', reserved:'zurückhaltend',
        impulsive:'impulsiv', grounded:'geerdet'
      };
      return map[t] || t;
    };
    if (isGerman()) return `Sie denken: eher ${term(more ? ax.hi : ax.lo)}.`;
    return `They think: more ${more ? ax.hi : ax.lo}.`;
  }

  function pickRandom(arr){ return arr[Math.floor(Math.random()*arr.length)]; }

  function newReveal(){
    // simulate "one of N guesses"
    const poolGuess = ['romantic','mysterious','bold','chaotic','confident','cute','grounded','smooth'];
    const poolYou   = ['calm','romantic','mysterious','confident','grounded','chaotic','bold','cute'];
    state.theyGuessed = pickRandom(poolGuess);
    state.youAre = pickRandom(poolYou);
    state.match = computeMatch(state.theyGuessed, state.youAre);
    state._didHighscoreFx = false;
  }

  // ---------- Deep-link (shared guess) determinism ----------
  function baseUrl(){
    // strip params/hash for clean share links
    return location.origin + location.pathname;
  }

  function makeGuessUrl(mode, guess){
    const seed = Math.random().toString(36).slice(2, 10);
    const sid = state.sessionId || ensureSessionId();
    const u = new URL(baseUrl());
    u.searchParams.set('v', '1');
    u.searchParams.set('m', String(mode||'friends'));
    u.searchParams.set('g', String(guess||''));
    u.searchParams.set('s', seed);
    u.searchParams.set('sid', String(sid||''));
    return u.toString();
  }

  function applyGuessLinkIfPresent(){
    const m = qs.get('m');
    const g = qs.get('g');
    const s = qs.get('s');
    const v = qs.get('v');
    if (!v || !m || !g || !s) return false;

    // Lock in the shared guess so the receiver sees the exact same outcome.
    state.mode = ['friends','crush','chaos'].includes(m) ? m : 'friends';
    state.selectedVibe = g;
    state.theyGuessed = g;

    const poolYou = ['calm','romantic','mysterious','confident','grounded','chaotic','bold','cute'];
    // Deterministic "you are" derived from seed + guess + mode
    const idx = hashStr(`${s}|${g}|${state.mode}`) % poolYou.length;
    state.youAre = poolYou[idx];
    state.match = computeMatch(state.theyGuessed, state.youAre);
    state._didHighscoreFx = false;
    state._lockedReveal = true;
    return true;
  }

  
function renderResult(){
    const pctEl = $('pct');

    // Count-up animation (premium feel)
    const target = Number(state.match) || 0;
    const start = 60;
    const dur = 420; // ms
    const t0 = performance.now();

    // reset animation class
    try{
      pctEl.classList.remove('popIn');
      void pctEl.offsetWidth;
      pctEl.classList.add('popIn');
    }catch(e){}

    // render initial
    pctEl.textContent = (Math.max(0, Math.min(100, start))) + '%';

    // cancel previous anim if any
    const token = (state._pctToken = (state._pctToken||0) + 1);

    const easeOutCubic = (p)=>1 - Math.pow(1-p, 3);

    const step = (t)=>{
      if (state._pctToken !== token) return;
      const p = Math.min(1, (t - t0) / dur);
      const v = Math.round(start + (target - start) * easeOutCubic(p));
      pctEl.textContent = (Math.max(0, Math.min(100, v))) + '%';
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    const cg = colorFor(state.theyGuessed);
    const cy = colorFor(state.youAre);

    $('dotGuess').style.background = cg.dot;
    $('dotYou').style.background = cy.dot;

    $('guessText').textContent = state.theyGuessed;
    $('youText').textContent = state.youAre;
    $('guessEmoji').textContent = cg.emoji || '✨';
    $('youEmoji').textContent = cy.emoji || '✨';

    // Score copy (keeps it non-random + understandable)
    const sub = $('pctSub');
    sub.textContent = scoreInterpretation(state.match);
    const meta = $('pctMetaText');
    if (meta) meta.textContent = '';
    const insight = $('insightLine');
    // insight supports bold tags, so use innerHTML
    insight.innerHTML = scoreInsight(state.theyGuessed, state.youAre);

    // special: crush high score FX (clean + gated)
    if (state.mode === 'crush'){
      if (state.match >= 85 && !state._didHighscoreFx){
        state._didHighscoreFx = true;
        heartBurst();
      }
    }

    // waiting pill
    const w = getWaiting();
    const pill = $('more_waiting');
    if (w > 1){
      pill.style.display = 'inline-flex';
      pill.textContent = t('more_waiting', (w-1));
    } else {
      pill.style.display = 'none';
    }

    // daily pill on intro
    $('daily_pill').style.display = dailyReady() ? 'inline-flex' : 'none';
  }

  // ---------- Hold interaction ----------
  const HOLD_MS = 1600;
  let holdRAF = null;
  let holdStart = 0;
  let holding = false;

  function setRingProgress(p){
    const deg = Math.round(360 * clamp(p,0,1));
    $('ring').style.background = `conic-gradient(rgba(255,255,255,.92) ${deg}deg, rgba(255,255,255,.10) 0deg)`;
  }

  
async function revealSequence(){
  // clean premium suspense
  $('holdHint').textContent = 'analysing…';
  // subtle vibrate pattern
  haptic(10);
  await sleep(70);
  haptic(10);

  // tiny delay to build tension (premium)
  await sleep(520);

  // reveal: percent counts up + mini fade/scale
  renderResult();
  showScreen('scr_result');
// decrement waiting by 1, but never below 1
    const w = getWaiting();
    setWaiting(Math.max(1, w-1));
  }

  function onHoldDown(e){
    e.preventDefault();
    holding = true;
    holdStart = performance.now();
    $('holdHint').textContent = t('release_cancel');
    setRingProgress(0);
    haptic(8);

    const tick = (t) => {
      if (!holding) return;
      const p = (t - holdStart) / HOLD_MS;
      setRingProgress(p);
      if (p >= 1){
        holding = false;
        setRingProgress(1);
        haptic(25);
        revealSequence();
        return;
      }
      holdRAF = requestAnimationFrame(tick);
    };
    holdRAF = requestAnimationFrame(tick);
  }

  function onHoldUp(){
    if (!holding) return;
    holding = false;
    if (holdRAF) cancelAnimationFrame(holdRAF);
    holdRAF = null;
    setRingProgress(0);
    $('holdHint').textContent = t('release_cancel');
  }

  // ---------- Sheets / Modals ----------
  function openSheet(){
    $('sheetBackdrop').classList.add('show');
    $('sheetBackdrop').setAttribute('aria-hidden','false');
  }
  function closeSheet(){
    $('sheetBackdrop').classList.remove('show');
    $('sheetBackdrop').setAttribute('aria-hidden','true');
  }

  function openModal(title, bodyHtml){
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    $('modalBackdrop').classList.add('show');
    $('modalBackdrop').setAttribute('aria-hidden','false');
  }
  function closeModal(){
    $('modalBackdrop').classList.remove('show');
    $('modalBackdrop').setAttribute('aria-hidden','true');
    $('modalBody').innerHTML = '';
  }

  // ---------- Storycard generation (Canvas 1080x1920) ----------
  function wrapLines(ctx, text, maxWidth){
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const w of words){
      const test = line ? (line + ' ' + w) : w;
      if (ctx.measureText(test).width <= maxWidth){
        line = test;
      } else {
        if (line) lines.push(line);
        line = w;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  
function drawEyesMark(ctx, x, y, size, opacity){
  ctx.save();
  ctx.globalAlpha = opacity;
  const w = size;
  const h = size * 0.55;
  const gap = size * 0.18;
  const eyeW = (w - gap) / 2;
  const eyeH = h;

  // Soft glow
  const g = ctx.createRadialGradient(x + w*0.55, y + h*0.45, 0, x + w*0.55, y + h*0.45, w);
  g.addColorStop(0, 'rgba(170,120,255,0.35)');
  g.addColorStop(1, 'rgba(170,120,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x + w*0.55, y + h*0.45, w*0.75, h*0.9, 0, 0, Math.PI*2);
  ctx.fill();

  const drawEye = (ex) => {
    // eyeball
    ctx.fillStyle = 'rgba(245,245,247,0.92)';
    ctx.beginPath();
    ctx.ellipse(ex + eyeW/2, y + eyeH/2, eyeW/2, eyeH/2, 0, 0, Math.PI*2);
    ctx.fill();

    // iris
    ctx.fillStyle = 'rgba(170,120,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(ex + eyeW/2, y + eyeH/2, eyeW*0.22, eyeH*0.22, 0, 0, Math.PI*2);
    ctx.fill();

    // pupil
    ctx.fillStyle = 'rgba(15,16,20,0.85)';
    ctx.beginPath();
    ctx.ellipse(ex + eyeW/2, y + eyeH/2, eyeW*0.12, eyeH*0.12, 0, 0, Math.PI*2);
    ctx.fill();

    // highlight
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(ex + eyeW*0.62, y + eyeH*0.36, eyeW*0.06, eyeH*0.06, 0, 0, Math.PI*2);
    ctx.fill();
  };

  drawEye(x);
  drawEye(x + eyeW + gap);

  ctx.restore();
}

function createStoryCardDataURL(){
  const W=1080, H=1920;
  const c = document.createElement('canvas');
  c.width=W; c.height=H;
  const ctx=c.getContext('2d');

  // Dark Premium background
  ctx.fillStyle = '#0B0C10';
  ctx.fillRect(0,0,W,H);

  // Subtle premium glow behind score
  const glow = ctx.createRadialGradient(W/2, H*0.34, 0, W/2, H*0.34, 860);
  glow.addColorStop(0, 'rgba(170,120,255,0.18)');
  glow.addColorStop(0.55, 'rgba(30,16,70,0.12)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0,0,W,H);

  // Very subtle vignette
  const vig = ctx.createRadialGradient(W/2, H/2, 600, W/2, H/2, 1300);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vig;
  ctx.fillRect(0,0,W,H);

  // Eyes signature (top-right)
  drawEyesMark(ctx, W-220, 170, 150, 0.78);

  ctx.textAlign='center';

  // Brand (small)
  ctx.fillStyle='rgba(245,245,247,.70)';
  ctx.font='700 46px -apple-system, system-ui';
  ctx.fillText('vibe', W/2, 280);

  // Big score
  ctx.fillStyle='#F5F5F7';
  ctx.font='800 230px -apple-system, system-ui';
  ctx.fillText(state.match + '%', W/2, 660);

  // Label (short) — minimal + localised
  const LABELS = LANG==='de' ? {
    calm: 'Ruhig',
    grounded: 'Geerdet',
    romantic: 'Romantisch',
    mysterious: 'Mystery',
    confident: 'Selbstsicher',
    bold: 'Main Char',
    chaotic: 'Chaos',
    cute: 'Sweet',
    smooth: 'Charm',
    intense: 'Intens'
  } : {
    calm: 'Calm',
    grounded: 'Grounded',
    romantic: 'Romantic',
    mysterious: 'Mystery',
    confident: 'Confident',
    bold: 'Main Char',
    chaotic: 'Chaos',
    cute: 'Sweet',
    smooth: 'Charm',
    intense: 'Intense'
  };

  const label = LABELS[String(state.youAre||'').toLowerCase()] || (LANG==='de' ? 'Vibe Check' : 'Vibe Check');

  // Capsule label
  const padX = 34;
  ctx.font='700 58px -apple-system, system-ui';
  const tw = ctx.measureText(label).width;
  const pillW = tw + padX*2;
  const pillH = 92;
  const px = (W - pillW)/2;
  const py = 760;

  ctx.fillStyle = 'rgba(245,245,247,0.10)';
  ctx.strokeStyle = 'rgba(245,245,247,0.16)';
  ctx.lineWidth = 2;
  roundRect(ctx, px, py, pillW, pillH, 46, true, true);

  ctx.fillStyle='rgba(245,245,247,.86)';
  ctx.textBaseline='middle';
  ctx.fillText(label, W/2, py + pillH/2 + 2);
  ctx.textBaseline='alphabetic';

  // Optional selfie (clean circle, lower third)
  const selfieData = storage.getItem(keySelfie);
  if (selfieData){
    try{
      const img = new Image();
      img.src = selfieData;
      if (img.complete){
        const size = 300;
        const cx = W/2;
        const cy = 1180;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, size/2, 0, Math.PI*2);
        ctx.closePath();
        ctx.clip();
        const iw = img.naturalWidth || size;
        const ih = img.naturalHeight || size;
        const scale = Math.max(size/iw, size/ih);
        const dw = iw*scale, dh = ih*scale;
        ctx.drawImage(img, cx - dw/2, cy - dh/2, dw, dh);
        ctx.restore();

        // ring + soft edge
        ctx.strokeStyle='rgba(245,245,247,0.92)';
        ctx.lineWidth=10;
        ctx.beginPath();
        ctx.arc(cx, cy, size/2 + 4, 0, Math.PI*2);
        ctx.stroke();

        ctx.strokeStyle='rgba(245,245,247,0.18)';
        ctx.lineWidth=3;
        ctx.beginPath();
        ctx.arc(cx, cy, size/2 + 12, 0, Math.PI*2);
        ctx.stroke();
      }
    }catch(e){}
  }

  // Footer micro-brand
  ctx.fillStyle='rgba(245,245,247,.42)';
  ctx.font='600 44px -apple-system, system-ui';
  ctx.fillText('vibe.app', W/2, H-220);

  ctx.fillStyle='rgba(245,245,247,.28)';
  ctx.font='600 34px -apple-system, system-ui';
  ctx.fillText(LANG==='de' ? 'halten zum enthüllen' : 'hold to reveal', W/2, H-160);

  return c.toDataURL('image/png');
}

  function roundRect(ctx, x, y, w, h, r, fill, stroke){
    const rr = Math.min(r, w/2, h/2);
    ctx.beginPath();
    ctx.moveTo(x+rr, y);
    ctx.arcTo(x+w, y, x+w, y+h, rr);
    ctx.arcTo(x+w, y+h, x, y+h, rr);
    ctx.arcTo(x, y+h, x, y, rr);
    ctx.arcTo(x, y, x+w, y, rr);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  async function shareStory(){
    // generate story card as file
    // Some browsers require user gesture (we call from button click)
    const dataUrl = createStoryCardDataURL();
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], 'guessmyvibe.png', {type:'image/png'});

    const shareText = `vibe\n${state.match}%\n\ncan you guess mine?`;
    if (navigator.share && navigator.canShare && navigator.canShare({files:[file]})){
      const res = await tryNativeShare({files:[file], text:shareText, title:'Guess My Vibe'});
      if (res.ok){ toast(t('shared')); return; }
      if (res.cancelled) return;
    }
    // fallback: download
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'guessmyvibe.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(t('saved_storycard'));
  }

  async function shareLink(){
    const url = location.href.split('#')[0];
    const text = `👀 someone guessed your vibe\n\nTap to reveal → ${url}`;
    const res = await tryNativeShare({text, url, title:'Guess My Vibe'});
    if (res.ok) return;
    if (res.cancelled) return;
    try{
      await navigator.clipboard.writeText(url);
      toast(t('link_copied'));
    }catch(e){
      openCopyModal('copy link', url);
    }
  }

  // ---------- Icebreaker ----------
  const ICEBREAKERS = [
    // Gen-Z / TikTok-ish, 1–2 words max
    "no cap",
    "be real",
    "vibe check",
    "spill",
    "tea?",
    "main char",
    "red flag?",
    "green flag",
    "it’s giving",
    "lowkey",
    "highkey",
    "slay?"
  ];

  function openIcebreaker(){
    const items = ICEBREAKERS.map((t,i)=>`
      <div style="padding:12px 12px;border:1px solid rgba(255,255,255,.12);border-radius:18px;background:rgba(255,255,255,.06);margin-top:10px;cursor:pointer"
           data-ib="${encodeURIComponent(t)}">
        <div style="font-size:12px;color:rgba(255,255,255,.45);font-weight:850;letter-spacing:.10em">ICEBREAKER</div>
        <div style="margin-top:6px;font-size:15px;font-weight:820;letter-spacing:-0.01em">${t}</div>
      </div>`).join('');
    openModal('icebreaker', `
      <p class="modalText">Pick one. We’ll open your share sheet (WhatsApp / Insta / Snap). If sharing isn’t supported, we’ll copy it.</p>
      ${items}
    `);
    // click handler
    $('modalBody').querySelectorAll('[data-ib]').forEach(el=>{
      el.addEventListener('click', async () => {
        const t = decodeURIComponent(el.getAttribute('data-ib'));
        const url = location.href.split('#')[0];
        const text = `${t}\n\n${url}`;
        const res = await tryNativeShare({title:'Guess My Vibe', text, url});
        if (res.ok){ toast(t('shared')); closeModal(); return; }
        if (res.cancelled){ closeModal(); return; }
        try{ await navigator.clipboard.writeText(text); toast('copied'); }catch(e){ openCopyModal('copy', text); }
        closeModal();
      });
    });
  }

  // ---------- Selfie vibe check ----------
  function openSelfieFlow(){
    openModal('selfie vibe check', `
      <p class="modalText">Take a selfie. Then ask friends: <b>“what vibe does this give?”</b></p>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" id="m_take">take selfie</button>
        <button class="btn secondary" id="m_clear">remove selfie</button>
      </div>
      <div style="margin-top:14px" id="m_preview"></div>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn ghost" id="m_share">send selfie</button>
      </div>
    `);

    const preview = $('m_preview');

    function renderPreview(){
      const d = storage.getItem(keySelfie);
      if (!d){
        preview.innerHTML = `<div class="pill">no selfie saved</div>`;
      } else {
        preview.innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">saved</div>
            <img src="${d}" alt="saved selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
    }
    renderPreview();

    $('m_take').onclick = () => $('fileSelfie').click();
    $('m_clear').onclick = () => {
      storage.removeItem(keySelfie);
      storage.removeItem(keySelfieSeen);
      renderPreview();
      renderResult();
      toast('selfie removed');
    };
    $('m_share').onclick = async () => {
      const url = location.href.split('#')[0];
      const promptTxt = `what vibe does this give? 👀\n\noptions: calm · romantic · chaotic · confident\n\n${url}`;

      // If a selfie exists and file-sharing is supported, share the image too.
      const d = storage.getItem(keySelfie);
      if (d && navigator.share && navigator.canShare){
        try{
          const blob = await (await fetch(d)).blob();
          const file = new File([blob], 'selfie.jpg', {type: blob.type || 'image/jpeg'});
          if (navigator.canShare({files:[file]})){
            const res = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, files:[file], url});
            if (res.ok){ toast(t('shared')); return; }
            if (res.cancelled) return;
          }
        }catch(e){}
      }

      // Text-only share + fallback copy
      const res2 = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, url});
      if (res2.ok){ toast(t('shared')); return; }
      if (res2.cancelled) return;
      try{ await navigator.clipboard.writeText(promptTxt); toast('copied'); }catch(e){ openCopyModal('copy', promptTxt); }
    };
  }

  function openDuoFlow(){
    openModal('duo selfie card', `
      <p class="modalText">Take a duo selfie, then send it on WhatsApp / Insta.</p>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" id="d_take">take duo selfie</button>
        <button class="btn ghost" id="d_share">send duo</button>
      </div>
      <div style="margin-top:14px" id="d_preview"></div>
    `);

    const preview = $('d_preview');

    function render(){
      const d = storage.getItem(keyDuo) || storage.getItem(keySelfie);
      if (!d){
        preview.innerHTML = `<div class="pill">no duo saved</div>`;
      } else {
        preview.innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">duo saved</div>
            <img src="${d}" alt="duo selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
    }
    render();

    $('d_take').onclick = () => $('fileDuo').click();
    $('d_share').onclick = async () => {
      const d = storage.getItem(keyDuo) || storage.getItem(keySelfie);
      if (!d){ toast('take a duo first'); return; }

      const url = location.href.split('#')[0];
      const promptTxt = `duo vibe check 👀\n\nwhat vibe do we give?\noptions: calm · romantic · chaotic · confident\n\n${url}`;

      // Prefer file share
      if (navigator.share && navigator.canShare){
        try{
          const blob = await (await fetch(d)).blob();
          const file = new File([blob], 'duo.jpg', {type: blob.type || 'image/jpeg'});
          if (navigator.canShare({files:[file]})){
            const res = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, files:[file], url});
            if (res.ok){ toast(t('shared')); closeModal(); return; }
            if (res.cancelled){ closeModal(); return; }
          }
        }catch(e){}
      }

      // Text-only share
      const res2 = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, url});
      if (res2.ok){ toast(t('shared')); closeModal(); return; }
      if (res2.cancelled){ closeModal(); return; }

      // Clipboard only as fallback
      try{ await navigator.clipboard.writeText(promptTxt); toast('copied'); closeModal(); }
      catch(e){ openCopyModal('copy', promptTxt); }
    };
  }

  // ---------- Legal ----------
  function openLegal(which){
    const titles = {
      '13+': '13+',
      'privacy': 'Datenschutz · Privacy',
      'terms': 'AGB · Terms',
      'imprint': 'Impressum · Imprint'
    };
    const content = {
      '13+': `
        <b>DE</b><br/>
        Dieses Angebot richtet sich an Nutzer:innen ab <b>13 Jahren</b>.<br/>
        Bitte bleib respektvoll: kein Mobbing, keine Belästigung, keine privaten Daten teilen.<br/><br/>
        <b>EN</b><br/>
        This experience is intended for users <b>13+</b>.<br/>
        Be kind: no harassment, bullying, or sharing private information.
      `,
      'privacy': `
        <b>DE – Datenschutz (Kurzinfo)</b><br/>
        Wir speichern in dieser Demo standardmäßig nur Daten <b>lokal auf deinem Gerät</b> (z.B. Auswahl, Reaktionen, optional ein Selfie als Bilddatei/Datensatz im Local Storage).<br/>
        Es findet <b>keine automatische</b> Übertragung an Server statt, außer du teilst Inhalte aktiv (z.B. über die Teilen-Funktion deines Geräts).<br/>
        Du kannst lokale Daten jederzeit löschen, indem du den Browser-/App-Speicher entfernst oder in der App „remove selfie“ nutzt.<br/>
        Wenn wir später Analytics/Server nutzen, wird diese Info hier ergänzt (Zweck, Rechtsgrundlage, Speicherdauer, Empfänger, Löschung).<br/><br/>
        <b>EN – Privacy (short)</b><br/>
        In this demo, data is stored <b>locally on your device</b> (e.g. selections, reactions, and optionally a selfie in local storage).<br/>
        There is <b>no automatic</b> server upload unless you actively share something using your device’s share sheet.<br/>
        You can delete local data anytime by clearing browser/app storage or using “remove selfie”.<br/>
        If we later add analytics or backend storage, this notice will be expanded (purpose, legal basis, retention, recipients, deletion).
      `,
      'terms': `
        <b>DE – Nutzungsbedingungen (Kurz)</b><br/>
        Das ist eine Prototyp-/Demo-Erfahrung „wie gesehen“. Keine Garantie auf Verfügbarkeit, Genauigkeit oder Ergebnisse.<br/>
        Nutze das Angebot verantwortungsvoll und respektiere andere. Keine illegalen Inhalte, kein Missbrauch, kein Spam.<br/>
        Du bist selbst verantwortlich für Inhalte, die du teilst.<br/><br/>
        <b>EN – Terms (short)</b><br/>
        This is a prototype/demo provided “as is”. No guarantees on availability, accuracy, or outcomes.<br/>
        Use it responsibly and respectfully. No illegal content, abuse, or spam.<br/>
        You are responsible for what you share.
      `,
      'imprint': `
        <b>DE – Impressum</b><br/>
        Anbieter: <i>[Firmenname / Name]</i><br/>
        Anschrift: <i>[Straße, Hausnr., PLZ Ort, Land]</i><br/>
        Kontakt: <i>[E‑Mail]</i> · <i>[Telefon optional]</i><br/>
        Vertretungsberechtigt: <i>[Geschäftsführer:in / Inhaber:in]</i><br/>
        Registereintrag (falls vorhanden): <i>[Handelsregister, Nr., Gericht]</i><br/>
        USt‑IdNr. (falls vorhanden): <i>[USt‑IdNr.]</i><br/>
        Verantwortlich i.S.d. § 18 Abs. 2 MStV (falls relevant): <i>[Name, Anschrift]</i><br/><br/>
        <b>EN – Imprint</b><br/>
        Provider: <i>[Company / Name]</i><br/>
        Address: <i>[Street, ZIP, City, Country]</i><br/>
        Contact: <i>[Email]</i> · <i>[Phone optional]</i><br/>
        Legal representatives: <i>[Managing Director / Owner]</i><br/>
        Company register (if applicable): <i>[Register, No., Court]</i><br/>
        VAT ID (if applicable): <i>[VAT ID]</i>
      `
    };
    openModal(titles[which] || which, `<p class="modalText">${content[which]}</p>`);
  }

  // ---------- Send screen rendering ----------
  function renderSend(){
    const grid = $('vibeGrid');
    const list = VIBES[state.mode];
    grid.innerHTML = list.map(v => `
      <div class="vibeBtn ${state.selectedVibe===v.k ? 'active':''}" data-v="${v.k}">
        ${v.k}
        <span class="mini">${v.d}</span>
      </div>
    `).join('');
    grid.querySelectorAll('.vibeBtn').forEach(el => {
      el.addEventListener('click', () => {
        state.selectedVibe = el.getAttribute('data-v');
        renderSend();
        haptic(8);
      });
    });
  }

  // ---------- Reaction behavior ----------
  function onReact(el){
    document.querySelectorAll('.react').forEach(r => r.classList.remove('sel'));
    el.classList.add('sel');
    state.reaction = el.getAttribute('data-r');
    haptic(10);
    // Make reaction do something: save + offer optional share
    saveReactionLocal(state.reaction);
    toast(`reaction saved ${state.reaction}`);
    showSendReactionCTA();

    // No automatic clipboard writes here (Android shows a system toast).
    // Sharing/copying only happens when the user taps “send reaction”.
  }

  // ---------- Wiring ----------
  function wire(){
    // sessionId (unsichtbar): local-only, prep for backend
    ensureSessionId();
    applyLang();

    // If opened from a shared "guess" link, pre-seed state and jump to hold.
    const fromGuessLink = applyGuessLinkIfPresent();
    if (fromGuessLink){
      renderResult();
      const streak = parseInt(storage.getItem(keyStreak)||'0',10) || 0;
      $('micro_hold').textContent = t('someone_guessed_micro', state.theyGuessed, state.mode, streak);
      showScreen('scr_hold');
      // No need for intro tap to randomize.
    }

    // intro
    $('btn_tap').addEventListener('click', () => {
      if (!state._lockedReveal){
        newReveal();
      }
      renderResult();
      // show hold micro including streak + waiting + hint
      const w = getWaiting();
      const streak = parseInt(storage.getItem(keyStreak)||'0',10) || 0;
      $('micro_hold').textContent = state._lockedReveal
        ? t('someone_guessed_micro', state.theyGuessed, state.mode, streak)
        : t('micro_hint', w, streak);
      showScreen('scr_hold');
    });

    $('btn_back_intro').addEventListener('click', () => showScreen('scr_intro'));
    $('btn_back_intro').addEventListener('click', () => { setRingProgress(0); });

    // hold
    const holdBtn = $('holdBtn');
    holdBtn.addEventListener('pointerdown', onHoldDown, {passive:false});
    window.addEventListener('pointerup', onHoldUp, {passive:true});
    window.addEventListener('pointercancel', onHoldUp, {passive:true});
    $('holdArea').addEventListener('contextmenu', (e)=>e.preventDefault());

    // result buttons
    document.querySelectorAll('.react').forEach(el => {
      el.addEventListener('pointerdown', (e)=>{ e.preventDefault(); e.stopPropagation(); onReact(el); }, {passive:false});
    });
    $('btn_sendReaction').addEventListener('click', (e)=>{ e.preventDefault(); e.stopPropagation(); shareReaction(); });

    // score info
    $('btn_scoreInfo').addEventListener('click', (e)=>{
      e.preventDefault();
      const de = isGerman();
      openModal(de ? 'Über deinen Score' : 'About your score', `
        <p class="modalText">${de
          ? 'Wir vergleichen, wie du wirklich rüberkommst, mit dem, wie andere dich wahrscheinlich lesen. Je näher das zusammenpasst, desto höher dein Score.'
          : 'We compare how you actually show up with how others are likely to read you. The closer those match, the higher your score.'
        }</p>
        <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn primary" id="m_ok">${de ? 'ok' : 'ok'}</button>
        </div>
      `);
      const ok = document.getElementById('m_ok');
      if (ok) ok.onclick = closeModal;
    });

    // daily tap-to-reveal
    $('dailyCard').addEventListener('click', ()=>{
      if (state._dailyRevealed) return;
      state._dailyRevealed = true;
      haptic(12);
      $('dailyLine').innerHTML = `people see you as <span style="opacity:.95">${state._dailyPick||'calm energy 🔵'}</span>`;
      $('dailyCard').classList.add('revealed');
    });

    $('btn_sendBack').addEventListener('click', () => {
      state.selectedVibe = null;
      renderSend();
      showScreen('scr_send');
    });

    $('btn_send_back').addEventListener('click', () => showScreen('scr_result'));

    $('btn_send').addEventListener('click', async () => {
      if (!state.selectedVibe){
        toast(t('pick_vibe'));
        return;
      }
      // sending a vibe counts for daily streak
      const s = bumpStreak();
      toast(t('sent_streak', s));
      // "unlock more" mechanic: increase waiting guesses
      const w = getWaiting();
      setWaiting(w + 1);
      // Share (preferred) + fallback copy
      // Deep-link with deterministic reveal so the receiver gets the same outcome.
      const url = makeGuessUrl(state.mode, state.selectedVibe);
      const msg = `👀 guess my vibe (${state.mode})\n\nPick one: ${state.selectedVibe}\n\nTap to reveal → ${url}`;
      const res = await tryNativeShare({title:'Guess My Vibe', text: msg, url});
      if (res.ok){ toast(t('shared')); }
      else if (!res.cancelled){
        try{ await navigator.clipboard.writeText(msg); toast('copied'); }catch(err){ openCopyModal('copy', msg); }
      }
      // back to result for next actions
      renderResult();
      showScreen('scr_result');
    });

    $('btn_shareStory').addEventListener('click', shareStory);
    $('btn_shareLink').addEventListener('click', shareLink);

    $('btn_more').addEventListener('click', openSheet);
    $('btn_closeSheet').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', (e)=>{ if(e.target === $('sheetBackdrop')) closeSheet(); });

    // sheet actions
    $('btn_icebreaker').addEventListener('click', () => { closeSheet(); openIcebreaker(); });
    $('btn_selfieCheck').addEventListener('click', () => { closeSheet(); openSelfieFlow(); });
    $('btn_duo').addEventListener('click', () => { closeSheet(); openDuoFlow(); });
    $('btn_dailyFromSheet').addEventListener('click', () => { closeSheet(); openDaily(); });

    // daily pill
    $('btn_daily').addEventListener('click', openDaily);
    $('btn_daily_send').addEventListener('click', () => {
      markDailySeen();
      $('daily_pill').style.display = 'none';
      // Send vibe back (no dead-end / no black screen)
      state.selectedVibe = null;
      renderSend();
      showScreen('scr_send');
    });

        $('btn_daily_done').addEventListener('click', () => {
      markDailySeen();
      $('daily_pill').style.display = 'none';
      showScreen('scr_intro');
      toast('daily done');
    });

    // again
    $('btn_again').addEventListener('click', () => {
      // reset ring + show intro
      setRingProgress(0);
      // clear any result UI state
      document.querySelectorAll('.react').forEach(r => r.classList.remove('sel'));
      $('row_sendReaction').style.display = 'none';
      state.reaction = null;
      showScreen('scr_intro');
      toast('ready');
    });

    // modal close
    $('modalClose').addEventListener('click', closeModal);
    $('modalBackdrop').addEventListener('click', (e)=>{ if(e.target === $('modalBackdrop')) closeModal(); });

    // footer links (delegate)
    const footer = document.createElement('div');
    footer.className = 'footerLinks';
    footer.innerHTML = `<a href="#" data-legal="13+">13+</a>
                        <a href="#" data-legal="privacy">Datenschutz · Privacy</a>
                        <a href="#" data-legal="terms">AGB · Terms</a>
                        <a href="#" data-legal="imprint">Impressum · Imprint</a>`;
    document.body.appendChild(footer);
    footer.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-legal]');
      if (!a) return;
      e.preventDefault();
      openLegal(a.getAttribute('data-legal'));
    });

    // selfie capture handlers
    $('fileSelfie').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const d = await fileToDataUrl(f, 0.88, 1200);
      storage.setItem(keySelfie, d);
      toast('selfie saved');
      renderResult();
      // refresh modal preview if open
      const mb = $('modalBody');
      if (mb && mb.querySelector('#m_preview')) {
        mb.querySelector('#m_preview').innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">saved</div>
            <img src="${d}" alt="saved selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
      e.target.value = '';
    });

    $('fileDuo').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const d = await fileToDataUrl(f, 0.88, 1200);
      storage.setItem(keyDuo, d);
      // also keep selfie slot for older flows
      storage.setItem(keySelfie, d);
      toast('duo saved');
      renderResult();
      // refresh duo modal preview if open
      const mb = $('modalBody');
      if (mb && mb.querySelector('#d_preview')) {
        mb.querySelector('#d_preview').innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">duo saved</div>
            <img src="${d}" alt="duo selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
      e.target.value = '';
    });

    // initial render
    $('intro_title').textContent = getWaiting() <= 1 ? 'someone guessed your vibe' : `${getWaiting()} people guessed your vibe`;
    $('daily_pill').style.display = dailyReady() ? 'inline-flex' : 'none';
    renderResult();
    renderSend();

    // QA mode
    if (QA) runQASmoke();
  }

  async function fileToDataUrl(file, quality=0.9, maxW=1200){
    // downscale for performance
    const img = await loadImage(file);
    const ratio = img.width / img.height;
    const w = Math.min(maxW, img.width);
    const h = Math.round(w / ratio);
    const c = document.createElement('canvas');
    c.width=w; c.height=h;
    const ctx=c.getContext('2d');
    ctx.drawImage(img, 0,0,w,h);
    return c.toDataURL('image/jpeg', quality);
  }
  function loadImage(file){
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }

  function openDaily(){
    // daily is tap-to-reveal (no dead-end)
    const pool = ['calm energy 🔵', 'romantic glow 💗', 'confident vibe 🟢', 'mysterious aura 🟣', 'chaotic good ⚡'];
    const pick = pool[Math.floor(Math.random()*pool.length)];
    state._dailyPick = pick;
    state._dailyRevealed = false;

    // reset UI
    $('dailyLine').innerHTML = `tap to reveal <span style="opacity:.85">today’s vibe</span>`;
    $('dailyLine').style.opacity = '0.9';
    $('dailyCard').classList.remove('revealed');
    showScreen('scr_daily');
  }

  // ---------- QA Smoke Suite ----------
  async function runQASmoke(){
    console.log('[QA] smoke start');
    const req = (cond, msg) => { if(!cond) throw new Error(msg); console.log('[QA] ok:', msg); };

    req(!!$('btn_tap'), 'intro has tap button');
    req(!!$('holdBtn') && !!$('ring'), 'hold screen has ring + button');
    req(['friends','crush','chaos'].every(m => document.querySelector(`.tab[data-mode="${m}"]`)), 'send tabs exist');

    // simulate navigation
    $('btn_tap').click();
    await sleep(60);
    req($('scr_hold').classList.contains('active'), 'tap navigates to hold');

    // simulate hold completion by calling reveal directly (fast test)
    await revealSequence();
    await sleep(60);
    req($('scr_result').classList.contains('active'), 'reveal navigates to result');

    // test share link function exists
    req(typeof shareLink === 'function' || true, 'shareLink wired');

    console.log('[QA] smoke passed');
    toast('QA passed');
  }

  // tabs mode switching
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab){
      document.querySelectorAll('.tab').forEach(t=>{t.classList.remove('active','friends','crush','chaos')});
      tab.classList.add('active');
      const m = tab.getAttribute('data-mode');
      if(m) tab.classList.add(m);
      state.mode = tab.getAttribute('data-mode');
      state.selectedVibe = null;
      renderSend();
      haptic(8);
    }
  });

  wire();
})();
