/* =====================================================================
   The Lost Kingdoms — MarioVerse's offline platform adventure
   ---------------------------------------------------------------------
   Runs only in the browser. Nothing here touches the blockchain yet;
   when a kingdom is cleared the game fires a "lostkingdoms:complete"
   event that the wallet code can listen for later (mission rewards).

   File map
     1. Setup and helpers
     2. Sound (Web Audio — every effect is synthesised, no audio files)
     3. Kingdom data (layouts, hazards, enemies, colours)
     4. Game state and reset
     5. Update: player physics, enemies, hazards, pickups
     6. Lose and win sequences
     7. Drawing
     8. Overlay card (HTML) and controls
   ===================================================================== */
(() => {
  "use strict";

  // ---------------------------------------------------------------- 1. Setup
  const canvas = document.getElementById("gameCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height, GROUND = 310;
  const GRAVITY = 0.5, JUMP = -11, MAX_FALL = 12, RUN = 3.4, BOOST = 4.9;
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PIXEL = '"Press Start 2P", monospace';

  const $ = (id) => document.getElementById(id);
  const ui = {
    frame: canvas.parentElement,
    coins: $("gameCoins"), shards: $("gameShards"), rescues: $("gameRescues"),
    lives: $("gameLives"), time: $("gameTime"),
    overlay: $("gameOverlay"), card: $("overlayCard"), icon: $("overlayIcon"),
    title: $("overlayTitle"), text: $("overlayText"), stats: $("overlayStats"),
    primary: $("startGameBtn"), secondary: $("overlaySecondaryBtn"),
    restart: $("restartGameBtn"), sound: $("soundBtn"),
    tabs: [...document.querySelectorAll(".world-tab")]
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const row = (x, y, n, gap = 26) => Array.from({ length: n }, (_, i) => ({ x: x + i * gap, y }));
  function seeded(seed) { // small repeatable random generator for scenery
    return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  }

  // ---------------------------------------------------------------- 2. Sound
  const Sound = (() => {
    let ac = null, master, sfxBus, musicBus, noiseBuf = null, musicTimer = null, step = 0;
    let mode = 0; // 0 = music + effects, 1 = effects only, 2 = muted
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

    function init() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain(); master.connect(ac.destination);
        sfxBus = ac.createGain(); sfxBus.gain.value = 0.55; sfxBus.connect(master);
        musicBus = ac.createGain(); musicBus.connect(master);
        applyMode();
      }
      if (ac.state === "suspended") ac.resume();
    }
    function applyMode() {
      if (!ac) return;
      master.gain.value = mode === 2 ? 0 : 0.7;
      musicBus.gain.value = mode === 0 ? 0.13 : 0;
    }
    function tone(freq, dur, o = {}) {
      if (!ac || mode === 2) return;
      const t = ac.currentTime + (o.delay || 0);
      const osc = ac.createOscillator(), gain = ac.createGain();
      osc.type = o.type || "square";
      osc.frequency.setValueAtTime(freq, t);
      if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
      gain.gain.setValueAtTime(o.vol || 0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain); gain.connect(o.bus || sfxBus);
      osc.start(t); osc.stop(t + dur + 0.05);
    }
    function noise(dur, o = {}) {
      if (!ac || mode === 2) return;
      if (!noiseBuf) {
        noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const t = ac.currentTime + (o.delay || 0);
      const src = ac.createBufferSource(); src.buffer = noiseBuf;
      const filter = ac.createBiquadFilter();
      filter.type = o.filter || "lowpass";
      filter.frequency.setValueAtTime(o.freq || 1000, t);
      if (o.sweep) filter.frequency.exponentialRampToValueAtTime(o.sweep, t + dur);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(o.vol || 0.25, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter); filter.connect(gain); gain.connect(sfxBus);
      src.start(t); src.stop(t + dur + 0.05);
    }

    const play = {
      jump: () => tone(250, 0.15, { slide: 640, vol: 0.13 }),
      coin: () => { tone(988, 0.07, { vol: 0.11 }); tone(1319, 0.2, { vol: 0.11, delay: 0.06 }); },
      shard: () => [880, 1109, 1319, 1760].forEach((f, i) => tone(f, 0.2, { type: "triangle", vol: 0.18, delay: i * 0.05 })),
      rescue: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: "triangle", vol: 0.2, delay: i * 0.08 })),
      powerup: () => { for (let i = 0; i < 8; i++) tone(330 * Math.pow(1.122, i), 0.09, { vol: 0.1, delay: i * 0.04 }); },
      stomp: () => { tone(220, 0.12, { slide: 70, vol: 0.25 }); noise(0.08, { vol: 0.2, freq: 800 }); },
      spring: () => tone(180, 0.3, { type: "sine", slide: 900, vol: 0.3 }),
      dash: () => noise(0.18, { vol: 0.18, freq: 500, sweep: 3000, filter: "bandpass" }),
      shieldBreak: () => { noise(0.3, { vol: 0.25, freq: 4000, filter: "highpass" }); tone(1200, 0.25, { type: "triangle", slide: 300, vol: 0.15 }); },
      hurt: () => { tone(420, 0.45, { type: "sawtooth", slide: 60, vol: 0.25 }); noise(0.25, { vol: 0.25, freq: 600 }); },
      burn: () => { noise(0.8, { vol: 0.35, freq: 2500, sweep: 200 }); tone(300, 0.5, { type: "sawtooth", slide: 50, vol: 0.2 }); },
      fall: () => tone(700, 0.9, { type: "triangle", slide: 80, vol: 0.22 }),
      crumble: () => noise(0.3, { vol: 0.2, freq: 400 }),
      rumble: () => noise(0.6, { vol: 0.32, freq: 140 }),
      warn: () => tone(880, 0.08, { type: "square", vol: 0.06 }),
      icicle: () => { tone(2100, 0.08, { type: "triangle", vol: 0.12 }); noise(0.15, { vol: 0.12, freq: 5000, filter: "highpass", delay: 0.05 }); },
      checkpoint: () => [659, 784, 988].forEach((f, i) => tone(f, 0.16, { vol: 0.13, delay: i * 0.07 })),
      portalOpen: () => {
        noise(1.2, { vol: 0.2, freq: 200, sweep: 4000, filter: "bandpass" });
        [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.5, { type: "triangle", vol: 0.14, delay: 0.3 + i * 0.09 }));
      },
      tick: () => tone(1500, 0.05, { type: "sine", vol: 0.12 }),
      go: () => { tone(523, 0.12, { vol: 0.15 }); tone(1047, 0.3, { vol: 0.15, delay: 0.12 }); },
      thud: () => { tone(110, 0.35, { type: "sine", slide: 40, vol: 0.5 }); noise(0.2, { vol: 0.22, freq: 300 }); },
      win: () => [523, 659, 784, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i === 6 ? 0.8 : 0.13, { vol: 0.15, delay: i * 0.11 })),
      gameOver: () => [392, 370, 349, 330, 311, 294, 262].forEach((f, i) => tone(f, i === 6 ? 1.3 : 0.28, { type: "triangle", vol: 0.24, delay: 0.25 + i * 0.26 }))
    };

    // A short original loop for each kingdom: 32 lead steps, 16 bass notes.
    const TRACKS = [
      { len: 0.16, wave: "square", vol: 0.2,
        lead: [72,0,76,79,0,76,72,0,74,0,77,81,0,77,74,0,72,0,76,79,84,0,79,76,74,76,74,72,67,0,0,0],
        bass: [48,55,48,55,50,57,50,57,48,55,48,55,43,50,43,50] },
      { len: 0.13, wave: "sawtooth", vol: 0.1,
        lead: [69,0,72,69,76,0,75,0,74,0,72,0,69,72,74,0,69,0,72,69,77,0,76,0,74,72,71,0,69,0,0,0],
        bass: [45,45,45,45,41,41,43,43,45,45,45,45,41,41,40,40] },
      { len: 0.2, wave: "triangle", vol: 0.24,
        lead: [76,0,79,0,83,0,79,0,74,0,78,0,81,0,78,0,72,0,76,0,79,0,84,0,83,0,79,0,74,0,0,0],
        bass: [52,52,47,47,50,50,45,45,48,48,43,43,47,47,47,47] }
    ];
    function startMusic(world) {
      stopMusic();
      if (!ac) return;
      const tr = TRACKS[world];
      step = 0;
      musicTimer = setInterval(() => {
        const i = step % 32;
        step++;
        if (mode !== 0) return;
        if (tr.lead[i]) tone(midi(tr.lead[i]), tr.len * 0.9, { type: tr.wave, vol: tr.vol, bus: musicBus });
        if (i % 2 === 0) tone(midi(tr.bass[i / 2]), tr.len * 1.7, { type: "triangle", vol: 0.38, bus: musicBus });
      }, tr.len * 1000);
    }
    function stopMusic() { clearInterval(musicTimer); musicTimer = null; }
    function cycle() { mode = (mode + 1) % 3; applyMode(); return mode; }
    return { init, play, startMusic, stopMusic, cycle };
  })();

  // --------------------------------------------------------- 3. Kingdom data
  // Floor = solid ground segments [startX, endX]. Gaps between them are pits.
  // Platform kinds: "solid", "move" (axis + range + speed) and "crumble".
  const KINGDOMS = [
    {
      name: "Forest of Dreams", tagline: "Thornbugs guard the ancient roots", time: 120, width: 2600,
      pitKind: "abyss", slippery: false,
      c: { sky1: "#3fa7dc", sky2: "#c8f0ff", far: "#86c98f", mid: "#3c8f55", ground: "#7a4528", top: "#7fcf4f",
           plat: "#8d5a35", platTop: "#93d65e", portal: "#a78bfa", walker: "#4f8a2a", hopper: "#9b5fc0", flyer: "#f2e27a" },
      names: { walker: "a Thornbug", hopper: "a Bramble blob", flyer: "a Moth wisp" },
      floor: [[0, 520], [600, 1050], [1140, 1600], [1700, 2100], [2180, 2600]],
      platforms: [
        { x: 200, y: 240, w: 110 }, { x: 380, y: 200, w: 100 },
        { x: 515, y: 250, w: 80, kind: "move", axis: "x", range: 30, speed: 1 },
        { x: 700, y: 220, w: 120 }, { x: 880, y: 160, w: 110 },
        { x: 1052, y: 240, w: 84, kind: "move", axis: "y", range: 50, speed: 1.2 },
        { x: 1250, y: 210, w: 120 }, { x: 1430, y: 160, w: 110 },
        { x: 1610, y: 235, w: 86, kind: "move", axis: "x", range: 30, speed: 1.3 },
        { x: 1780, y: 210, w: 120 }, { x: 1960, y: 150, w: 100 }, { x: 2250, y: 220, w: 120 }
      ],
      springs: [{ x: 1180, y: GROUND }],
      coins: [...row(90, 282, 3), ...row(222, 215, 3), ...row(400, 172, 3), ...row(722, 195, 4), ...row(900, 135, 3),
              ...row(1268, 185, 4), ...row(1450, 135, 3), ...row(1795, 185, 4), ...row(2268, 195, 4), ...row(2380, 282, 3)],
      shards: [{ x: 430, y: 168 }, { x: 935, y: 120 }, { x: 1485, y: 120 }, { x: 2010, y: 112 }, { x: 2310, y: 182 }],
      villagers: [{ x: 820, y: GROUND }, { x: 1995, y: 150 }],
      powerups: [{ x: 300, y: 288, type: "shield" }, { x: 1500, y: 288, type: "speed" }],
      enemies: [
        { type: "walker", min: 620, max: 1040, speed: 1.2 }, { type: "walker", min: 1160, max: 1590, speed: 1.4 },
        { type: "flyer", x: 1250, y: 140, range: 160, amp: 30, speed: 1.6 },
        { type: "hopper", min: 1720, max: 2090, speed: 1 }, { type: "walker", min: 2200, max: 2440, speed: 1.5 }
      ],
      fireJumpers: [], icicles: [], rocks: false,
      checkpoint: 1300, portal: 2520
    },
    {
      name: "Lava Fortress", tagline: "The ground burns and the sky falls", time: 110, width: 2800,
      pitKind: "lava", slippery: false,
      c: { sky1: "#2a0f1f", sky2: "#b8442c", far: "#4a1d26", mid: "#2f1620", ground: "#3d2228", top: "#ff8a3d",
           plat: "#5a3038", platTop: "#ff9f55", portal: "#34d399", walker: "#ff6b2c", hopper: "#ffb347", flyer: "#8b2c3c" },
      names: { walker: "an Ember crawler", hopper: "a Magma blob", flyer: "a Cinder bat" },
      floor: [[0, 420], [540, 860], [1000, 1300], [1460, 1700], [1880, 2200], [2340, 2800]],
      platforms: [
        { x: 440, y: 240, w: 80, kind: "crumble" },
        { x: 600, y: 220, w: 110 }, { x: 760, y: 170, w: 100 },
        { x: 880, y: 230, w: 100, kind: "move", axis: "x", range: 30, speed: 1.5 },
        { x: 1080, y: 200, w: 120 },
        { x: 1340, y: 230, w: 80, kind: "crumble" },
        { x: 1500, y: 180, w: 110 },
        { x: 1735, y: 240, w: 110, kind: "move", axis: "x", range: 35, speed: 1.6 },
        { x: 1950, y: 200, w: 100 }, { x: 2100, y: 150, w: 100 },
        { x: 2225, y: 230, w: 90, kind: "crumble" }, { x: 2450, y: 210, w: 120 }
      ],
      springs: [{ x: 1600, y: GROUND }],
      coins: [...row(60, 282, 4), ...row(612, 195, 4), ...row(775, 145, 3), ...row(1095, 175, 4), ...row(1515, 155, 4),
              ...row(1965, 175, 3), ...row(2115, 125, 3), ...row(2465, 185, 4), ...row(2600, 282, 4)],
      shards: [{ x: 480, y: 200 }, { x: 810, y: 132 }, { x: 1380, y: 192 }, { x: 2150, y: 112 }, { x: 2510, y: 172 }],
      villagers: [{ x: 1150, y: 200 }, { x: 2060, y: GROUND }],
      powerups: [{ x: 650, y: 288, type: "shield" }, { x: 1530, y: 288, type: "speed" }],
      enemies: [
        { type: "walker", min: 560, max: 850, speed: 1.6 }, { type: "walker", min: 1010, max: 1290, speed: 1.8 },
        { type: "flyer", x: 1580, y: 110, range: 200, amp: 40, speed: 2 },
        { type: "walker", min: 1890, max: 2190, speed: 2 },
        { type: "hopper", min: 2360, max: 2680, speed: 1.4 },
        { type: "flyer", x: 2420, y: 130, range: 180, amp: 35, speed: 2.2 }
      ],
      fireJumpers: [480, 930, 1380, 1790, 2270], icicles: [], rocks: true,
      checkpoint: 1500, portal: 2720
    },
    {
      name: "Frozen Kingdom", tagline: "Slippery ice and a sky full of daggers", time: 125, width: 3000,
      pitKind: "abyss", slippery: true,
      c: { sky1: "#0d1b3e", sky2: "#5d8fc9", far: "#a9c9e8", mid: "#365a80", ground: "#4f7697", top: "#e4f7ff",
           plat: "#6d97ba", platTop: "#f0fbff", portal: "#f472d0", walker: "#7ad3f5", hopper: "#ffffff", flyer: "#b7a6ff" },
      names: { walker: "a Frost crawler", hopper: "a Snowball imp", flyer: "an Ice wisp" },
      floor: [[0, 460], [560, 900], [1020, 1400], [1540, 1800], [1960, 2300], [2440, 3000]],
      platforms: [
        { x: 470, y: 240, w: 80, kind: "crumble" },
        { x: 640, y: 200, w: 100 },
        { x: 915, y: 230, w: 90, kind: "move", axis: "y", range: 55, speed: 1.4 },
        { x: 1100, y: 195, w: 100, kind: "crumble" }, { x: 1280, y: 150, w: 100 },
        { x: 1430, y: 240, w: 80, kind: "move", axis: "x", range: 28, speed: 1.4 },
        { x: 1600, y: 200, w: 100, kind: "crumble" },
        { x: 1835, y: 230, w: 100, kind: "move", axis: "x", range: 32, speed: 1.8 },
        { x: 2050, y: 190, w: 110 }, { x: 2200, y: 140, w: 90, kind: "crumble" },
        { x: 2325, y: 240, w: 100, kind: "crumble" },
        { x: 2550, y: 200, w: 120 }, { x: 2750, y: 160, w: 100 }
      ],
      springs: [{ x: 1720, y: GROUND }],
      coins: [...row(60, 282, 4), ...row(655, 175, 3), ...row(1115, 170, 3), ...row(1295, 125, 3), ...row(1615, 175, 3),
              ...row(2065, 165, 4), ...row(2565, 175, 4), ...row(2765, 135, 3), ...row(2470, 282, 3)],
      shards: [{ x: 510, y: 200 }, { x: 1330, y: 112 }, { x: 1885, y: 190 }, { x: 2245, y: 102 }, { x: 2800, y: 122 }],
      villagers: [{ x: 760, y: GROUND }, { x: 2600, y: 200 }],
      powerups: [{ x: 1060, y: 288, type: "shield" }, { x: 2110, y: 288, type: "speed" }],
      enemies: [
        { type: "walker", min: 580, max: 890, speed: 1.8 }, { type: "hopper", min: 1040, max: 1390, speed: 1.6 },
        { type: "flyer", x: 1500, y: 105, range: 220, amp: 45, speed: 2.2 },
        { type: "walker", min: 1560, max: 1790, speed: 2.2 }, { type: "hopper", min: 1970, max: 2290, speed: 1.8 },
        { type: "flyer", x: 2650, y: 115, range: 200, amp: 35, speed: 2 },
        { type: "walker", min: 2460, max: 2870, speed: 2.4 }
      ],
      fireJumpers: [], icicles: [700, 830, 1160, 1260, 1360, 1660, 2060, 2160, 2620, 2700, 2840], rocks: false,
      checkpoint: 1560, portal: 2920
    }
  ];

  // ------------------------------------------------------ 4. State and reset
  const keys = { left: false, right: false, jump: false };
  const cleared = [false, false, false];
  let world = 0, K = KINGDOMS[0];
  let state = "menu"; // menu | intro | play | paused | dying | gameover | win
  let stateT = 0, frame = 0;
  let player, platforms, springs, coins, shards, villagers, powerups, enemies, jumpers, icicles, rocks;
  let particles = [], floaters = [], ambient = [], scenery = null;
  let coinCount, shardCount, rescueCount, lives, timeLeft, shieldT, speedT, portalOpen, checkpointHit;
  let camX = 0, shake = 0, flash = null, banner = null, deathCause = "", fatal = false, rockTimer = 0;
  let gameVisible = true, lastOverlay = "";

  function makePlayer(x) {
    return { x, y: GROUND - 34, w: 22, h: 34, vx: 0, vy: 0, onGround: true, face: 1, coyote: 0, buffer: 0,
             inv: 0, dashT: 0, dashCd: 0, walk: 0, standing: null, springT: 0, spin: 0, scale: 1, hidden: false };
  }

  function resetWorld(showMenu = true) {
    K = KINGDOMS[world];
    player = makePlayer(60);
    platforms = K.platforms.map((p) => ({ kind: "solid", ...p, h: 14, bx: p.x, by: p.y, dx: 0, dy: 0,
                                          prevY: p.y, cState: "idle", cT: 0, vy: 0 }));
    springs = K.springs.map((s) => ({ ...s, squash: 0 }));
    coins = K.coins.map((c) => ({ ...c, taken: false }));
    shards = K.shards.map((s) => ({ ...s, taken: false }));
    villagers = K.villagers.map((v) => ({ ...v, rescued: false, rise: 0 }));
    powerups = K.powerups.map((p) => ({ ...p, taken: false }));
    enemies = K.enemies.map((e, i) => {
      const flyer = e.type === "flyer";
      return { ...e, i, x: flyer ? e.x : (e.min + e.max) / 2, y: flyer ? e.y : GROUND - 24,
               bx: e.x, by: e.y, w: flyer ? 30 : 30, h: flyer ? 20 : 24, vx: e.speed * (i % 2 ? -1 : 1),
               vy: 0, dead: false, squash: 0, hopT: 60 + i * 23 };
    });
    jumpers = K.fireJumpers.map((x, i) => ({ x, y: GROUND + 40, vy: 0, wait: 60 + i * 45, active: false }));
    icicles = K.icicles.map((x) => ({ x, y: 16, vy: 0, stateI: "hang", t: 0 }));
    rocks = []; rockTimer = 240;
    coinCount = 0; shardCount = 0; rescueCount = 0; lives = 3;
    timeLeft = K.time * 60; shieldT = 0; speedT = 0; portalOpen = false; checkpointHit = false;
    camX = 0; shake = 0; flash = null; banner = null; particles = []; floaters = [];
    buildScenery();
    updateHud();
    Sound.stopMusic();
    ui.tabs.forEach((b, i) => {
      b.classList.toggle("active", i === world);
      b.classList.toggle("cleared", cleared[i]);
      b.setAttribute("aria-pressed", String(i === world));
    });
    if (showMenu) {
      state = "menu";
      showOverlay("menu");
    }
  }

  function startGame() {
    Sound.init();
    hideOverlay();
    state = "intro"; stateT = 0;
    Sound.startMusic(world);
  }

  function buildScenery() {
    const rand = seeded(world * 977 + 13);
    const far = [], mid = [], stars = [];
    for (let x = -100; x < K.width * 0.3 + W; x += 120 + rand() * 120) far.push({ x, h: 70 + rand() * 90, w: 140 + rand() * 120 });
    for (let x = -50; x < K.width * 0.6 + W; x += 60 + rand() * 90) mid.push({ x, h: 50 + rand() * 70, s: rand() });
    for (let i = 0; i < 70; i++) stars.push({ x: rand() * W, y: rand() * 180, r: rand() * 1.6 + 0.3, p: rand() * 6 });
    scenery = { far, mid, stars };
    ambient = Array.from({ length: world === 0 ? 18 : 45 }, () => ({
      x: Math.random() * W, y: Math.random() * H, s: Math.random() * 2 + 1, p: Math.random() * 6
    }));
  }

  function updateHud() {
    ui.coins.textContent = coinCount;
    ui.shards.textContent = shardCount + "/5";
    ui.rescues.textContent = rescueCount + "/2";
    ui.lives.textContent = lives;
    if (ui.time) {
      const s = Math.ceil(timeLeft / 60);
      ui.time.textContent = s;
      ui.time.parentElement.classList.toggle("hurry", s <= 15 && state === "play");
    }
  }

  // -------------------------------------------------------------- 5. Update
  function burst(x, y, color, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (o.speed || 3) * (0.4 + Math.random());
      particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.lift || 0), life: o.life || 40,
                       max: o.life || 40, color: Array.isArray(color) ? color[i % color.length] : color,
                       size: o.size || 3, grav: o.grav ?? 0.15 });
    }
  }
  function floatText(x, y, text, color = "#fff") { floaters.push({ x, y, text, color, life: 55 }); }
  function addShake(n) { if (!reduceMotion) shake = Math.max(shake, n); }
  function setFlash(color, life) { flash = { color, life, max: life }; }
  function setBanner(text, sub, dur = 110, color = "#fff") { banner = { text, sub, t: 0, dur, color }; }

  function floorUnder(x1, x2) { return K.floor.some(([a, b]) => x2 > a + 3 && x1 < b - 3); }

  function updatePlatforms() {
    platforms.forEach((pl) => {
      pl.prevY = pl.y;
      const oldX = pl.x, oldY = pl.y;
      if (pl.kind === "move") {
        const off = Math.sin(frame * 0.02 * pl.speed) * pl.range;
        if (pl.axis === "x") pl.x = pl.bx + off; else pl.y = pl.by + off;
      }
      if (pl.kind === "crumble") {
        if (pl.cState === "shaking" && --pl.cT <= 0) { pl.cState = "falling"; pl.vy = 0; }
        else if (pl.cState === "falling") { pl.vy += 0.45; pl.y += pl.vy; if (pl.y > H + 40) { pl.cState = "gone"; pl.cT = 300; } }
        else if (pl.cState === "gone" && --pl.cT <= 0) { pl.cState = "idle"; pl.y = pl.by; pl.prevY = pl.by; }
      }
      pl.dx = pl.x - oldX; pl.dy = pl.y - oldY;
    });
  }

  function landOn(y) { player.y = y - player.h; player.vy = 0; player.onGround = true; player.springT = 0; }

  function updatePlayer() {
    const p = player;
    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (dir) p.face = dir;

    // Ride moving platforms
    if (p.standing && p.standing.cState !== "falling" && p.standing.cState !== "gone") { p.x += p.standing.dx; p.y += p.standing.dy; }

    // Horizontal speed (ice makes it slippery)
    if (p.dashT > 0) {
      p.dashT--; p.vx = p.face * 9; p.vy = Math.min(p.vy, 0.5);
      particles.push({ x: p.x + p.w / 2, y: p.y + p.h / 2, vx: 0, vy: 0, life: 14, max: 14, color: "#ffffff88", size: 10, grav: 0 });
    } else {
      const max = speedT > 0 ? BOOST : RUN;
      const accel = K.slippery ? (p.onGround ? 0.06 : 0.1) : (p.onGround ? 0.45 : 0.3);
      p.vx += (dir * max - p.vx) * accel;
      if (Math.abs(p.vx) < 0.05) p.vx = 0;
    }
    if (p.dashCd > 0) p.dashCd--;

    // Jump with "coyote time" (a few frames of grace after leaving a ledge) and a jump buffer
    if (p.onGround) p.coyote = 7; else if (p.coyote > 0) p.coyote--;
    if (p.buffer > 0) p.buffer--;
    if (p.buffer > 0 && p.coyote > 0) {
      p.vy = JUMP; p.coyote = 0; p.buffer = 0; p.onGround = false; p.standing = null;
      Sound.play.jump();
      burst(p.x + p.w / 2, p.y + p.h, K.c.top, 6, { speed: 1.5, life: 20, size: 2 });
    }
    if (!keys.jump && p.vy < -4 && p.springT <= 0) p.vy = -4; // short hop when jump is released early
    if (p.springT > 0) p.springT--;
    p.vy = Math.min(p.vy + GRAVITY, MAX_FALL);

    // Move X, then push out of the side walls of pits
    p.x = clamp(p.x + p.vx, 0, K.width - p.w);
    if (p.y + p.h > GROUND + 2) {
      K.floor.forEach(([a, b]) => {
        if (p.x < b && p.x + p.w > a) {
          if (p.x + p.w / 2 < (a + b) / 2) p.x = a - p.w; else p.x = b;
          p.vx = 0;
        }
      });
    }

    // Move Y and land on floor / platforms (platforms are one-way from above)
    const prevBottom = p.y + p.h;
    p.y += p.vy;
    p.onGround = false; p.standing = null;
    if (p.vy >= 0) {
      if (prevBottom <= GROUND + 1 && p.y + p.h >= GROUND && floorUnder(p.x, p.x + p.w)) landOn(GROUND);
      platforms.forEach((pl) => {
        if (pl.cState === "falling" || pl.cState === "gone") return;
        if (prevBottom <= pl.prevY + 3 && p.y + p.h >= pl.y && p.x + p.w > pl.x + 2 && p.x < pl.x + pl.w - 2) {
          landOn(pl.y);
          p.standing = pl;
          if (pl.kind === "crumble" && pl.cState === "idle") { pl.cState = "shaking"; pl.cT = 38; Sound.play.crumble(); }
        }
      });
      springs.forEach((s) => {
        if (p.x + p.w > s.x - 14 && p.x < s.x + 14 && p.y + p.h >= s.y - 12 && prevBottom <= s.y - 4) {
          p.vy = -15.5; p.springT = 25; p.onGround = false; s.squash = 12;
          Sound.play.spring(); burst(s.x, s.y - 10, "#fff", 8, { speed: 2, life: 20 });
        }
      });
    }

    if (p.onGround && Math.abs(p.vx) > 0.4) p.walk += Math.abs(p.vx) * 0.18;
    if (p.inv > 0) p.inv--;

    // Falling into a pit
    if (K.pitKind === "lava" && p.y + p.h > GROUND + 14) return die("Burned in the lava", "lava");
    if (p.y > H + 30) return die("Fell into the endless abyss", "fall");
  }

  function updateEnemies() {
    enemies.forEach((e) => {
      if (e.dead) { e.squash--; return; }
      if (e.type === "walker") {
        e.x += e.vx;
        if (e.x < e.min || e.x + e.w > e.max) { e.vx *= -1; e.x = clamp(e.x, e.min, e.max - e.w); }
      } else if (e.type === "hopper") {
        e.x += e.vx * (e.y < GROUND - e.h ? 1.4 : 0.4);
        if (e.x < e.min || e.x + e.w > e.max) { e.vx *= -1; e.x = clamp(e.x, e.min, e.max - e.w); }
        if (--e.hopT <= 0 && e.y >= GROUND - e.h) { e.vy = -9.5; e.hopT = 75 + (e.i * 17) % 40; }
        e.vy += 0.45; e.y = Math.min(GROUND - e.h, e.y + e.vy);
        if (e.y >= GROUND - e.h) e.vy = 0;
      } else {
        e.x = e.bx + Math.sin(frame * 0.012 * e.speed + e.i) * e.range;
        e.y = e.by + Math.sin(frame * 0.05 * e.speed) * e.amp;
        e.vx = Math.cos(frame * 0.012 * e.speed + e.i) >= 0 ? 1 : -1;
      }

      const hit = { x: e.x + 3, y: e.y + 3, w: e.w - 6, h: e.h - 4 };
      if (!overlap(player, hit)) return;
      const stomping = player.vy > 1 && player.y + player.h - e.y < 14;
      if (stomping) {
        e.dead = true; e.squash = 30;
        player.vy = keys.jump ? -11 : -7.5;
        Sound.play.stomp(); addShake(4);
        burst(e.x + e.w / 2, e.y + e.h / 2, [K.c[e.type], "#fff"], 14, { speed: 3, life: 35 });
        floatText(e.x, e.y - 6, "STOMP!", "#ffe45c");
      } else {
        hurt("Caught by " + K.names[e.type], "enemy", e);
      }
    });
  }

  function updateHazards() {
    // Lava: fire spirits leap out of the lava pits
    jumpers.forEach((j) => {
      if (!j.active) {
        if (--j.wait <= 0) { j.active = true; j.y = GROUND + 30; j.vy = -11.5; burst(j.x, GROUND + 10, ["#ff9b42", "#ffd166"], 8, { speed: 2, lift: 2, life: 30 }); }
        return;
      }
      j.vy += 0.3; j.y += j.vy;
      if (j.y > GROUND + 40) { j.active = false; j.wait = 130 + Math.random() * 60; }
      if (overlap(player, { x: j.x - 10, y: j.y - 10, w: 20, h: 22 })) hurt("Scorched by a fire spirit", "fire");
    });

    // Lava: falling rocks with a warning marker first
    if (K.rocks && state === "play") {
      if (--rockTimer <= 0) {
        const target = clamp(player.x + player.vx * 35 + (Math.random() - 0.5) * 120, 40, K.width - 40);
        rocks.push({ x: target, y: -30, vy: 0, warn: 55, r: 13 });
        rockTimer = 150 + Math.random() * 90;
      }
      rocks = rocks.filter((r) => {
        if (r.warn > 0) { if (r.warn % 12 === 0 && Math.abs(r.x - (player.x + 11)) < 300) Sound.play.warn(); r.warn--; return true; }
        r.vy += 0.4; r.y += r.vy;
        if (overlap(player, { x: r.x - r.r + 3, y: r.y - r.r + 3, w: r.r * 2 - 6, h: r.r * 2 - 6 })) {
          hurt("Crushed by a falling rock", "rock"); return false;
        }
        if (r.y + r.r >= GROUND) {
          burst(r.x, GROUND - 4, ["#6b4a4a", "#ff8a3d", "#2d1b1b"], 16, { speed: 3.5, lift: 2, life: 40 });
          if (Math.abs(r.x - camX - W / 2) < W) { Sound.play.rumble(); addShake(6); }
          return false;
        }
        return true;
      });
    }

    // Ice: icicles shiver, then drop when you walk underneath
    icicles.forEach((ic) => {
      if (ic.stateI === "hang" && Math.abs(player.x + 11 - ic.x) < 62) { ic.stateI = "shiver"; ic.t = 28; Sound.play.icicle(); }
      else if (ic.stateI === "shiver" && --ic.t <= 0) { ic.stateI = "fall"; }
      else if (ic.stateI === "fall") {
        ic.vy += 0.55; ic.y += ic.vy;
        if (overlap(player, { x: ic.x - 6, y: ic.y, w: 12, h: 32 })) { hurt("Pierced by a falling icicle", "icicle"); ic.stateI = "gone"; }
        if (ic.y + 30 >= GROUND) { ic.stateI = "gone"; burst(ic.x, GROUND - 4, ["#e4f7ff", "#9fd8ff"], 12, { speed: 3, lift: 2, life: 30, size: 2 }); }
      }
    });
  }

  function updatePickups() {
    const p = player;
    coins.forEach((c) => {
      if (!c.taken && overlap(p, { x: c.x - 8, y: c.y - 11, w: 16, h: 22 })) {
        c.taken = true; coinCount++; Sound.play.coin();
        burst(c.x, c.y, "#ffd43b", 6, { speed: 2, life: 22, size: 2 });
      }
    });
    shards.forEach((s) => {
      if (!s.taken && overlap(p, { x: s.x - 10, y: s.y - 10, w: 20, h: 20 })) {
        s.taken = true; shardCount++; Sound.play.shard();
        burst(s.x, s.y, ["#8ef1ff", "#ffffff", "#c4b5fd"], 22, { speed: 3.5, life: 45, grav: 0.05 });
        floatText(s.x - 20, s.y - 14, "SHARD " + shardCount + "/5", "#8ef1ff");
      }
    });
    villagers.forEach((v) => {
      if (!v.rescued && overlap(p, { x: v.x - 4, y: v.y - 34, w: 34, h: 34 })) {
        v.rescued = true; rescueCount++; Sound.play.rescue();
        burst(v.x + 13, v.y - 16, ["#ffd166", "#7bd389", "#fff"], 26, { speed: 3, life: 50, grav: 0.02 });
        floatText(v.x - 14, v.y - 44, "RESCUED!", "#7bd389");
      }
    });
    powerups.forEach((pu) => {
      if (!pu.taken && overlap(p, { x: pu.x - 13, y: pu.y - 13, w: 26, h: 26 })) {
        pu.taken = true; Sound.play.powerup();
        if (pu.type === "shield") { shieldT = 720; floatText(pu.x - 20, pu.y - 20, "SHIELD!", "#74e5ff"); }
        else { speedT = 600; floatText(pu.x - 20, pu.y - 20, "SPEED!", "#ffe45c"); }
        burst(pu.x, pu.y, pu.type === "shield" ? "#74e5ff" : "#ffe45c", 18, { speed: 3, life: 35, grav: 0 });
      }
    });

    if (!checkpointHit && p.x > K.checkpoint - 10) {
      checkpointHit = true; Sound.play.checkpoint();
      floatText(K.checkpoint - 40, GROUND - 90, "CHECKPOINT", "#ffe45c");
    }

    if (!portalOpen && shardCount >= 5 && rescueCount >= 2) {
      portalOpen = true; Sound.play.portalOpen(); addShake(6); setFlash(K.c.portal, 30);
      setBanner("THE PORTAL IS OPEN", "Run to the far end of the kingdom", 140, K.c.portal);
    }
    if (portalOpen && overlap(p, { x: K.portal - 20, y: GROUND - 100, w: 40, h: 100 })) startWin();
  }

  // --------------------------------------------- 6. Lose and win sequences
  function hurt(cause, kind, enemy) {
    if (state !== "play" || player.inv > 0) return;
    if (shieldT > 0) {
      shieldT = 0; player.inv = 50; player.vy = -6;
      Sound.play.shieldBreak(); addShake(5);
      burst(player.x + 11, player.y + 17, ["#74e5ff", "#ffffff"], 24, { speed: 4, life: 35, grav: 0.05 });
      floatText(player.x - 18, player.y - 14, "SHIELD BROKE", "#74e5ff");
      if (enemy) { enemy.dead = true; enemy.squash = 30; }
      return;
    }
    die(cause, kind);
  }

  function die(cause, kind, isFatal = false) {
    if (state !== "play") return;
    state = "dying"; stateT = 0; deathCause = cause; fatal = isFatal;
    Sound.stopMusic();
    if (kind === "lava") { Sound.play.burn(); setFlash("#ff4b1f", 40); burst(player.x + 11, GROUND, ["#ff9b42", "#ffd166", "#ff4b1f"], 30, { speed: 4, lift: 3, life: 50 }); }
    else if (kind === "fall") { Sound.play.fall(); setFlash("#000000", 30); }
    else if (kind === "time") { Sound.play.hurt(); setFlash("#ffffff", 30); }
    else { Sound.play.hurt(); setFlash("#ff2d2d", 28); }
    addShake(kind === "fall" ? 4 : 14);
    player.vx = 0;
    player.vy = kind === "fall" ? 0 : -9;
    player.hidden = kind === "lava";
  }

  function updateDying() {
    stateT++;
    if (stateT > 22 && !player.hidden) { // brief freeze, then the hero tumbles off screen
      player.vy += 0.5; player.y += player.vy; player.spin += 0.2 * player.face;
    }
    if (stateT < 95) return;
    lives = fatal ? 0 : lives - 1;
    updateHud();
    if (lives <= 0) return startGameOver();
    // Respawn at the checkpoint
    const startX = checkpointHit ? K.checkpoint - 30 : 60;
    player = makePlayer(startX);
    player.inv = 120;
    rocks = []; rockTimer = 200;
    state = "play"; stateT = 0;
    floatText(startX - 10, GROUND - 60, "-1 LIFE", "#ff6b6b");
    Sound.startMusic(world);
  }

  function startGameOver() {
    state = "gameover"; stateT = 0;
    Sound.play.gameOver();
  }

  function startWin() {
    state = "win"; stateT = 0;
    cleared[world] = true;
    Sound.stopMusic(); Sound.play.win();
    player.vx = 0; player.vy = 0;
    window.dispatchEvent(new CustomEvent("lostkingdoms:complete", {
      detail: { world, kingdom: K.name, coins: coinCount, shards: shardCount, rescues: rescueCount, timeLeft: Math.ceil(timeLeft / 60) }
    }));
  }

  function starRating() {
    let stars = 1;
    if (coinCount >= Math.ceil(coins.length * 0.7)) stars++;
    if (timeLeft >= K.time * 60 * 0.35) stars++;
    return stars;
  }

  // ------------------------------------------------------------ Main update
  function update() {
    frame++;
    if (shake > 0) shake *= 0.88;
    if (shake < 0.3) shake = 0;
    if (flash && --flash.life <= 0) flash = null;
    if (banner && ++banner.t > banner.dur) banner = null;

    particles = particles.filter((p) => { p.x += p.vx; p.y += p.vy; p.vy += p.grav; return --p.life > 0; });
    floaters = floaters.filter((f) => { f.y -= 0.7; return --f.life > 0; });
    villagers.forEach((v) => { if (v.rescued) v.rise += 1; });
    springs.forEach((s) => { if (s.squash > 0) s.squash--; });

    if (state === "intro") {
      stateT++;
      if (stateT === 1) setBanner("WORLD " + (world + 1), K.name.toUpperCase(), 100, "#ffe45c");
      if (stateT === 100) { Sound.play.go(); setBanner("GO!", "", 40, "#fff"); }
      if (stateT >= 110) { state = "play"; stateT = 0; }
      updatePlatforms(); updateEnemies();
    } else if (state === "play") {
      updatePlatforms();
      updatePlayer();
      if (state !== "play") return;
      updateEnemies();
      if (state !== "play") return;
      updateHazards();
      if (state !== "play") return;
      updatePickups();
      if (shieldT > 0) shieldT--;
      if (speedT > 0) speedT--;
      timeLeft--;
      if (timeLeft <= 15 * 60 && timeLeft % 60 === 0 && timeLeft > 0) Sound.play.tick();
      if (timeLeft <= 0) { timeLeft = 0; die("The kingdom's light faded — time ran out", "time", true); }
      if (frame % 6 === 0) updateHud();
    } else if (state === "dying") {
      updateDying();
    } else if (state === "gameover") {
      stateT++;
      "GAME OVER".split("").forEach((ch, i) => { if (ch !== " " && stateT === 30 + i * 9) { Sound.play.thud(); addShake(5); } });
      if (stateT === 160) showOverlay("defeat");
    } else if (state === "win") {
      stateT++;
      const tx = K.portal - 11, ty = GROUND - 60;
      player.x += (tx - player.x) * 0.08; player.y += (ty - player.y) * 0.08;
      player.spin += 0.25; player.scale = Math.max(0, 1 - stateT / 60);
      if (stateT === 60) {
        setFlash("#ffffff", 35); addShake(8);
        for (let i = 0; i < 4; i++) burst(camX + W * (0.2 + i * 0.2), 40, ["#ffd43b", "#ff6b6b", "#74e5ff", "#7bd389", "#c4b5fd"], 30, { speed: 5, life: 110, grav: 0.12, size: 4 });
      }
      if (stateT === 150) { updateHud(); showOverlay("victory"); }
    }

    // Smooth camera that follows the hero
    if (state !== "dying" || player.vy < 0) {
      const target = clamp(player.x - W * 0.38, 0, K.width - W);
      camX += (target - camX) * 0.12;
    }
  }

  // ------------------------------------------------------------ 7. Drawing
  function rect(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

  function drawBackground() {
    const c = K.c, sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, c.sky1); sky.addColorStop(1, c.sky2);
    rect(0, 0, W, H, sky);

    if (world === 0) {
      const sun = ctx.createRadialGradient(720, 70, 5, 720, 70, 90);
      sun.addColorStop(0, "#fff8c4"); sun.addColorStop(1, "#fff8c400");
      rect(600, 0, 240, 180, sun);
    }
    if (world === 2) { // stars and aurora
      scenery.stars.forEach((s) => { ctx.globalAlpha = 0.4 + Math.sin(frame * 0.05 + s.p) * 0.3; rect(s.x, s.y, s.r, s.r, "#fff"); });
      ctx.globalAlpha = 1;
      [["#5df2c5", 70, 0], ["#b18cff", 95, 2]].forEach(([col, base, ph]) => {
        ctx.strokeStyle = col; ctx.globalAlpha = 0.22; ctx.lineWidth = 18;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 20) ctx.lineTo(x, base + Math.sin(x * 0.012 + frame * 0.01 + ph) * 18);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }

    // Far layer
    const fx = camX * 0.15;
    ctx.fillStyle = c.far;
    scenery.far.forEach((m) => {
      const x = m.x - fx;
      if (x > W + 200 || x + m.w < -200) return;
      ctx.beginPath();
      if (world === 0) { ctx.ellipse(x, GROUND, m.w * 0.7, m.h, 0, Math.PI, 0); }
      else { ctx.moveTo(x - m.w / 2, GROUND); ctx.lineTo(x, GROUND - m.h - 40); ctx.lineTo(x + m.w / 2, GROUND); }
      ctx.fill();
      if (world === 1) { // glowing crater
        ctx.fillStyle = "#ff7a3d"; ctx.globalAlpha = 0.5 + Math.sin(frame * 0.05 + m.x) * 0.3;
        ctx.fillRect(x - 8, GROUND - m.h - 42, 16, 5); ctx.globalAlpha = 1; ctx.fillStyle = c.far;
      }
      if (world === 2) { ctx.fillStyle = "#ffffffcc"; ctx.beginPath(); ctx.moveTo(x - 18, GROUND - m.h - 4); ctx.lineTo(x, GROUND - m.h - 40); ctx.lineTo(x + 18, GROUND - m.h - 4); ctx.fill(); ctx.fillStyle = c.far; }
    });

    // Mid layer (trees, towers, pines)
    const mx = camX * 0.45;
    scenery.mid.forEach((t) => {
      const x = t.x - mx;
      if (x > W + 80 || x < -80) return;
      if (world === 0) {
        rect(x - 4, GROUND - t.h * 0.5, 8, t.h * 0.5, "#4a3424");
        ctx.fillStyle = c.mid; ctx.beginPath(); ctx.arc(x, GROUND - t.h * 0.6, 22 + t.s * 12, 0, Math.PI * 2); ctx.fill();
      } else if (world === 1) {
        rect(x - 14, GROUND - t.h - 30, 28, t.h + 30, c.mid);
        rect(x - 18, GROUND - t.h - 38, 36, 10, c.mid);
        ctx.globalAlpha = 0.6 + Math.sin(frame * 0.08 + t.x) * 0.3;
        rect(x - 4, GROUND - t.h - 12, 8, 10, "#ffb347"); ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = c.mid;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath(); ctx.moveTo(x - 20 + k * 4, GROUND - 10 - k * 18); ctx.lineTo(x, GROUND - 44 - k * 18 - t.h * 0.2); ctx.lineTo(x + 20 - k * 4, GROUND - 10 - k * 18); ctx.fill();
        }
        rect(x - 6, GROUND - 52 - t.h * 0.2, 12, 4, "#ffffffaa");
      }
    });

    if (world === 1) { // heat glow rising from below
      const g = ctx.createLinearGradient(0, H, 0, H - 140);
      g.addColorStop(0, "#ff5a1f" + (Math.sin(frame * 0.04) > 0 ? "66" : "4d")); g.addColorStop(1, "#ff5a1f00");
      rect(0, H - 140, W, 140, g);
    }
  }

  function drawWorld() {
    const c = K.c;
    ctx.save(); ctx.translate(-Math.round(camX), 0);
    // Pits between floor segments
    for (let i = 0; i < K.floor.length - 1; i++) {
      const a = K.floor[i][1], b = K.floor[i + 1][0];
      if (K.pitKind === "lava") {
        const g = ctx.createLinearGradient(0, GROUND, 0, H);
        g.addColorStop(0, "#ffb347"); g.addColorStop(0.4, "#ff5a1f"); g.addColorStop(1, "#9c1c12");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(a, H);
        for (let x = a; x <= b; x += 6) ctx.lineTo(x, GROUND + 14 + Math.sin(x * 0.08 + frame * 0.12) * 3);
        ctx.lineTo(b, H); ctx.fill();
        if (frame % 9 === 0) particles.push({ x: a + Math.random() * (b - a), y: GROUND + 12, vx: 0, vy: -1 - Math.random(), life: 35, max: 35, color: "#ffb347", size: 2, grav: 0 });
      } else {
        const g = ctx.createLinearGradient(0, GROUND, 0, H);
        g.addColorStop(0, world === 2 ? "#14284a" : "#1d2a1d"); g.addColorStop(1, "#000");
        rect(a, GROUND + 6, b - a, H - GROUND, g);
      }
    }
    // Floor
    K.floor.forEach(([a, b]) => {
      rect(a, GROUND, b - a, H - GROUND, c.ground);
      rect(a, GROUND, b - a, 8, c.top);
      for (let x = a + 18; x < b - 4; x += 36) { rect(x, GROUND + 14, 2, H - GROUND, "#00000022"); rect(x + 12, GROUND + 26, 8, 4, "#ffffff14"); }
      rect(a, GROUND, 3, H - GROUND, "#00000033"); rect(b - 3, GROUND, 3, H - GROUND, "#00000033");
      if (world === 2) for (let x = a + 10; x < b; x += 70) rect(x, GROUND + 2, 26, 2, "#ffffff");
    });
    // Platforms
    platforms.forEach((pl) => {
      if (pl.cState === "gone") return;
      let jx = 0;
      if (pl.cState === "shaking") jx = (Math.random() - 0.5) * 3;
      rect(pl.x + jx, pl.y, pl.w, pl.h, c.plat);
      rect(pl.x + jx, pl.y, pl.w, 5, c.platTop);
      if (pl.kind === "crumble") for (let x = pl.x + 14; x < pl.x + pl.w; x += 22) rect(x + jx, pl.y + 5, 2, 9, "#00000055");
      if (pl.kind === "move") { rect(pl.x + 6, pl.y + 6, 6, 4, "#ffe45c"); rect(pl.x + pl.w - 12, pl.y + 6, 6, 4, "#ffe45c"); }
    });
    // Springs
    springs.forEach((s) => {
      const sq = s.squash > 0 ? 6 : 0;
      rect(s.x - 14, s.y - 6, 28, 6, "#555c6e");
      ctx.strokeStyle = "#c9ced8"; ctx.lineWidth = 2; ctx.beginPath();
      for (let k = 0; k < 4; k++) { ctx.moveTo(s.x - 9, s.y - 6 - k * (3 - sq / 4)); ctx.lineTo(s.x + 9, s.y - 8 - k * (3 - sq / 4)); }
      ctx.stroke();
      rect(s.x - 15, s.y - 18 + sq, 30, 6, "#ff5d5d");
    });
    // Checkpoint flag
    const cx = K.checkpoint;
    rect(cx, GROUND - 70, 4, 70, "#e8e8e8");
    ctx.fillStyle = checkpointHit ? "#ffd43b" : "#6b7484";
    const fy = checkpointHit ? GROUND - 68 : GROUND - 26;
    ctx.beginPath(); ctx.moveTo(cx + 4, fy); ctx.lineTo(cx + 30 + Math.sin(frame * 0.15) * 3, fy + 8); ctx.lineTo(cx + 4, fy + 16); ctx.fill();

    drawPortal();

    // Coins (spinning)
    coins.forEach((co) => {
      if (co.taken) return;
      const sx = Math.abs(Math.sin(frame * 0.08 + co.x * 0.05)) * 8 + 1;
      ctx.fillStyle = "#ffd43b"; ctx.beginPath(); ctx.ellipse(co.x, co.y, sx, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#c98a12"; ctx.lineWidth = 2; ctx.stroke();
    });
    // Star shards
    shards.forEach((s) => {
      if (s.taken) return;
      ctx.save(); ctx.translate(s.x, s.y + Math.sin(frame * 0.07 + s.x) * 4); ctx.rotate(frame * 0.03);
      ctx.shadowBlur = 16; ctx.shadowColor = "#8ef1ff";
      ctx.fillStyle = "#8ef1ff"; ctx.beginPath();
      for (let k = 0; k < 8; k++) { const r = k % 2 ? 4 : 11, a = k * Math.PI / 4; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.fill(); rect(-2, -2, 4, 4, "#fff"); ctx.restore();
    });
    // Power-ups
    powerups.forEach((pu) => {
      if (pu.taken) return;
      const y = pu.y + Math.sin(frame * 0.1) * 3, col = pu.type === "shield" ? "#52c9ee" : "#ffd23f";
      ctx.save(); ctx.shadowBlur = 18; ctx.shadowColor = col;
      ctx.fillStyle = col + "55"; ctx.beginPath(); ctx.arc(pu.x, y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col;
      if (pu.type === "shield") { ctx.beginPath(); ctx.moveTo(pu.x - 7, y - 7); ctx.lineTo(pu.x + 7, y - 7); ctx.lineTo(pu.x + 7, y + 1); ctx.lineTo(pu.x, y + 8); ctx.lineTo(pu.x - 7, y + 1); ctx.fill(); }
      else { ctx.beginPath(); ctx.moveTo(pu.x + 2, y - 10); ctx.lineTo(pu.x - 6, y + 2); ctx.lineTo(pu.x, y + 2); ctx.lineTo(pu.x - 2, y + 10); ctx.lineTo(pu.x + 6, y - 2); ctx.lineTo(pu.x, y - 2); ctx.fill(); }
      ctx.restore();
    });
    villagers.forEach(drawVillager);
    enemies.forEach(drawEnemy);
    drawHazards();
    drawHero();
    // Particles and floating text
    particles.forEach((p) => { ctx.globalAlpha = Math.max(0, p.life / p.max); rect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size, p.color); });
    ctx.globalAlpha = 1;
    ctx.font = "9px " + PIXEL;
    floaters.forEach((f) => { ctx.globalAlpha = Math.min(1, f.life / 20); ctx.fillStyle = "#000a"; ctx.fillText(f.text, f.x + 1, f.y + 1); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawPortal() {
    const x = K.portal, y = GROUND - 52, col = K.c.portal;
    ctx.save();
    ctx.shadowBlur = portalOpen ? 30 : 6; ctx.shadowColor = col;
    ctx.strokeStyle = portalOpen ? col : "#6b7484"; ctx.lineWidth = portalOpen ? 8 : 6;
    ctx.beginPath(); ctx.ellipse(x, y, 24, 48, 0, 0, Math.PI * 2); ctx.stroke();
    if (portalOpen) {
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = k % 2 ? "#ffffff99" : col; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(x, y, 16 - k * 4, 38 - k * 10, 0, frame * 0.1 + k, frame * 0.1 + k + 4); ctx.stroke();
      }
      if (frame % 4 === 0) particles.push({ x: x + (Math.random() - 0.5) * 40, y: y + 40, vx: 0, vy: -1.2, life: 40, max: 40, color: col, size: 3, grav: 0 });
    } else {
      ctx.strokeStyle = "#8a93a3"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 24, y - 30); ctx.lineTo(x + 24, y + 30); ctx.moveTo(x + 24, y - 30); ctx.lineTo(x - 24, y + 30); ctx.stroke();
      rect(x - 8, y - 4, 16, 12, "#ffd43b"); ctx.strokeStyle = "#ffd43b"; ctx.beginPath(); ctx.arc(x, y - 4, 5, Math.PI, 0); ctx.stroke();
    }
    ctx.restore();
  }

  // Original MarioVerse characters: the Wayfinder (hero) and Glowkins (villagers)
  function drawHero() {
    const p = player;
    if (p.hidden || p.scale <= 0.02) return;
    if (p.inv > 0 && state === "play" && Math.floor(frame / 4) % 2 === 0) return;
    ctx.save();
    ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
    ctx.rotate(p.spin); ctx.scale(p.face * p.scale, p.scale);
    ctx.translate(0, p.h / 2);
    if (shieldT > 0 && state === "play") {
      ctx.save(); ctx.strokeStyle = shieldT < 120 && frame % 10 < 5 ? "#ffffff66" : "#74e5ff"; ctx.lineWidth = 3;
      ctx.shadowBlur = 12; ctx.shadowColor = "#74e5ff";
      ctx.beginPath(); ctx.arc(0, -17, 25, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (speedT > 0 && state === "play" && Math.abs(p.vx) > 1) { rect(-22, -22, 8, 2, "#ffe45c"); rect(-26, -14, 10, 2, "#ffe45c"); }
    const air = !p.onGround, step = Math.sin(p.walk) * 4;
    // scarf
    const wave = Math.sin(frame * 0.3) * 2;
    ctx.fillStyle = "#ffc93c";
    ctx.beginPath(); ctx.moveTo(-4, -21); ctx.lineTo(-17, -23 + wave); ctx.lineTo(-15, -17 + wave); ctx.lineTo(-4, -17); ctx.fill();
    // boots
    if (air) { rect(-9, -8, 8, 6, "#4a2f22"); rect(2, -10, 8, 6, "#4a2f22"); }
    else { rect(-9 + step, -6, 8, 6, "#4a2f22"); rect(1 - step, -6, 8, 6, "#4a2f22"); }
    // tunic and belt
    rect(-9, -21, 18, 15, "#263a63"); rect(-9, -12, 18, 3, "#8a5a2b");
    rect(-9, -21, 18, 3, "#ffc93c");
    // hood
    ctx.fillStyle = "#1fa58a";
    ctx.beginPath(); ctx.arc(0, -27, 10, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-6, -35); ctx.lineTo(-15, -40); ctx.lineTo(-9, -28); ctx.fill();
    // face and eyes
    ctx.fillStyle = "#ffd7b0"; ctx.beginPath(); ctx.ellipse(3, -26, 6, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    if (state === "dying") { ctx.strokeStyle = "#222"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(2, -29); ctx.lineTo(5, -26); ctx.moveTo(5, -29); ctx.lineTo(2, -26); ctx.stroke(); }
    else { rect(3, -29, 2, 4, "#1b1f2a"); rect(7, -29, 2, 4, "#1b1f2a"); }
    ctx.restore();
  }

  function drawVillager(v) {
    const lift = Math.min(v.rise, 50);
    if (v.rescued && lift >= 50) return;
    const x = v.x + 13, y = v.y - 14 - lift * 1.2;
    ctx.save();
    ctx.globalAlpha = v.rescued ? 1 - lift / 50 : 1;
    ctx.shadowBlur = 14; ctx.shadowColor = "#ffd166";
    ctx.fillStyle = "#7bd389"; ctx.beginPath(); ctx.ellipse(x - 8, y - 9, 4, 8, -0.6, 0, Math.PI * 2); ctx.ellipse(x + 8, y - 9, 4, 8, 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffcf5c"; ctx.beginPath(); ctx.arc(x, y, 10 + Math.sin(frame * 0.1) * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    rect(x - 4, y - 2, 2, 3, "#3b2a1a"); rect(x + 2, y - 2, 2, 3, "#3b2a1a");
    ctx.restore();
    if (!v.rescued) { // cage
      ctx.strokeStyle = "#3a3f4c"; ctx.lineWidth = 2;
      for (let k = 0; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(v.x - 2 + k * 7.5, v.y - 32); ctx.lineTo(v.x - 2 + k * 7.5, v.y); ctx.stroke(); }
      rect(v.x - 4, v.y - 34, 34, 4, "#3a3f4c"); rect(v.x - 4, v.y - 3, 34, 3, "#3a3f4c");
      ctx.font = "7px " + PIXEL; ctx.fillStyle = Math.floor(frame / 20) % 2 ? "#fff" : "#ffd166";
      ctx.fillText("HELP!", v.x - 4, v.y - 40);
    }
  }

  function drawEnemy(e) {
    if (e.dead && e.squash <= 0) return;
    const col = K.c[e.type];
    ctx.save();
    ctx.translate(e.x + e.w / 2, e.y + e.h);
    if (e.dead) { ctx.scale(1.3, 0.3); ctx.globalAlpha = e.squash / 30; }
    if (e.type === "walker") { // spiky beetle
      const leg = Math.sin(frame * 0.4 + e.i) * 2;
      rect(-11, -3, 4, 3 + leg, "#2b2b2b"); rect(7, -3, 4, 3 - leg, "#2b2b2b");
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, -10, 15, 11, 0, Math.PI, 0); ctx.fill(); rect(-15, -10, 30, 6, col);
      ctx.fillStyle = "#ffffffaa";
      for (let k = -10; k <= 10; k += 7) { ctx.beginPath(); ctx.moveTo(k - 3, -16 + Math.abs(k) * 0.4); ctx.lineTo(k, -24 + Math.abs(k) * 0.4); ctx.lineTo(k + 3, -16 + Math.abs(k) * 0.4); ctx.fill(); }
      const d = e.vx > 0 ? 1 : -1;
      rect(d * 6 - 3, -9, 6, 5, "#fff"); rect(d * 6 - 1 + d, -8, 2, 3, "#111");
    } else if (e.type === "hopper") { // wobbling blob
      const stretch = clamp(1 - e.vy * 0.04, 0.75, 1.3);
      ctx.scale(1 / stretch, stretch);
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, -11, 14, 12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff55"; ctx.beginPath(); ctx.ellipse(-5, -16, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
      rect(-6, -13, 4, 5, "#1b1b2a"); rect(3, -13, 4, 5, "#1b1b2a");
    } else { // flapping wisp / bat
      const flap = Math.sin(frame * 0.35 + e.i) * 7;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(-4, -12); ctx.lineTo(-20, -18 - flap); ctx.lineTo(-12, -6); ctx.fill();
      ctx.beginPath(); ctx.moveTo(4, -12); ctx.lineTo(20, -18 - flap); ctx.lineTo(12, -6); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -10, 8, 0, Math.PI * 2); ctx.fill();
      rect(-4, -12, 3, 3, "#ffefc2"); rect(2, -12, 3, 3, "#ffefc2");
    }
    ctx.restore();
  }

  function drawHazards() {
    jumpers.forEach((j) => {
      if (!j.active) return;
      ctx.save(); ctx.translate(j.x, j.y); ctx.shadowBlur = 20; ctx.shadowColor = "#ff7a1f";
      ctx.fillStyle = "#ff5a1f"; ctx.beginPath(); ctx.moveTo(-10, 4); ctx.quadraticCurveTo(0, j.vy < 0 ? 26 : -26, 10, 4); ctx.arc(0, 2, 10, 0, Math.PI); ctx.fill();
      ctx.fillStyle = "#ffd166"; ctx.beginPath(); ctx.arc(0, 2, 6, 0, Math.PI * 2); ctx.fill();
      rect(-4, -1, 2, 3, "#5a1010"); rect(2, -1, 2, 3, "#5a1010");
      ctx.restore();
    });
    rocks.forEach((r) => {
      if (r.warn > 0) {
        ctx.globalAlpha = 0.35 + (r.warn % 12 < 6 ? 0.35 : 0);
        ctx.fillStyle = "#ff3b3b"; ctx.beginPath(); ctx.ellipse(r.x, GROUND + 2, 18, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.font = "12px " + PIXEL; ctx.fillText("!", r.x - 5, GROUND - 16);
        ctx.globalAlpha = 1;
        return;
      }
      ctx.fillStyle = "#4a3434"; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ff8a3d"; rect(r.x - 4, r.y - 3, 5, 3, "#ff8a3d"); rect(r.x + 3, r.y + 3, 3, 3, "#ffb347");
      rect(r.x - 2, r.y - r.r - 14, 4, 12, "#ff8a3d66");
    });
    icicles.forEach((ic) => {
      if (ic.stateI === "gone") return;
      const jx = ic.stateI === "shiver" ? (Math.random() - 0.5) * 3 : 0;
      ctx.fillStyle = "#d8f4ff"; ctx.beginPath(); ctx.moveTo(ic.x - 7 + jx, ic.y); ctx.lineTo(ic.x + 7 + jx, ic.y); ctx.lineTo(ic.x + jx, ic.y + 32); ctx.fill();
      rect(ic.x - 2 + jx, ic.y + 2, 2, 14, "#ffffff");
    });
  }

  function drawHud() {
    // Kingdom name plate
    ctx.font = "8px " + PIXEL;
    const label = "WORLD " + (world + 1) + "  " + K.name.toUpperCase();
    rect(10, 10, ctx.measureText(label).width + 20, 22, "#0d1322cc");
    ctx.fillStyle = "#fff"; ctx.fillText(label, 20, 25);
    // Progress strip (minimap)
    const mx = 330, mw = 240, my = 18;
    rect(mx, my, mw, 4, "#0d132299");
    const pos = (x) => mx + (x / K.width) * mw;
    shards.forEach((s) => { if (!s.taken) rect(pos(s.x) - 2, my - 2, 4, 8, "#8ef1ff"); });
    villagers.forEach((v) => { if (!v.rescued) rect(pos(v.x) - 2, my - 2, 4, 8, "#ffcf5c"); });
    rect(pos(K.checkpoint) - 1, my - 3, 2, 10, checkpointHit ? "#ffd43b" : "#ffffff88");
    rect(pos(K.portal) - 3, my - 4, 6, 12, portalOpen ? K.c.portal : "#6b7484");
    rect(pos(player.x) - 3, my - 3, 6, 10, "#1fa58a"); rect(pos(player.x) - 1, my - 1, 2, 6, "#fff");
    // Power-up timers
    let py = 42;
    [["SHIELD", shieldT, 720, "#74e5ff"], ["SPEED", speedT, 600, "#ffe45c"]].forEach(([n, t, max, col]) => {
      if (t <= 0) return;
      ctx.fillStyle = col; ctx.fillText(n, 20, py + 7); rect(80, py, 80, 7, "#0d132299"); rect(80, py, 80 * t / max, 7, col); py += 14;
    });
    // Hurry warning
    if (state === "play" && timeLeft <= 15 * 60) {
      ctx.globalAlpha = 0.5 + Math.sin(frame * 0.3) * 0.5;
      ctx.font = "12px " + PIXEL; ctx.fillStyle = "#ff4b4b";
      ctx.fillText("HURRY! " + Math.ceil(timeLeft / 60), W - 150, 28);
      ctx.globalAlpha = 1;
    }
  }

  function drawBanner() {
    if (!banner) return;
    const t = banner.t, k = Math.min(1, t / 12), out = Math.max(0, (t - banner.dur + 15) / 15);
    ctx.save();
    ctx.globalAlpha = 1 - out;
    rect(0, H / 2 - 48, W, 86, "#0d1322" + (banner.sub ? "aa" : "66"));
    ctx.translate(W / 2, H / 2 - 6); ctx.scale(0.6 + k * 0.4, 0.6 + k * 0.4);
    ctx.textAlign = "center";
    ctx.font = (banner.sub ? "24px " : "40px ") + PIXEL;
    ctx.fillStyle = "#000"; ctx.fillText(banner.text, 3, 3);
    ctx.fillStyle = banner.color; ctx.fillText(banner.text, 0, 0);
    if (banner.sub) { ctx.font = "10px " + PIXEL; ctx.fillStyle = "#fff"; ctx.fillText(banner.sub, 0, 28); }
    if (state === "intro" && banner.sub) { ctx.font = "8px " + PIXEL; ctx.fillStyle = "#ffffffaa"; ctx.fillText(K.tagline, 0, 48); }
    ctx.restore();
  }

  function drawAmbient() {
    ambient.forEach((a) => {
      if (world === 0) { // fireflies
        a.x += Math.sin(frame * 0.02 + a.p) * 0.4; a.y += Math.cos(frame * 0.02 + a.p) * 0.3;
        ctx.globalAlpha = 0.4 + Math.sin(frame * 0.08 + a.p) * 0.4; rect(a.x, a.y % 300, 3, 3, "#fff7a8");
      } else if (world === 1) { // embers
        a.y -= a.s * 0.6; a.x += Math.sin(frame * 0.03 + a.p) * 0.5; if (a.y < -5) { a.y = H + 5; a.x = Math.random() * W; }
        ctx.globalAlpha = 0.7; rect(a.x, a.y, 2, 2, a.s > 2 ? "#ffd166" : "#ff7a3d");
      } else { // snow
        a.y += a.s * 0.7; a.x += Math.sin(frame * 0.02 + a.p) * 0.6 - 0.3; if (a.y > H) { a.y = -5; a.x = Math.random() * W; }
        ctx.globalAlpha = 0.85; rect(a.x, a.y, a.s, a.s, "#fff");
      }
    });
    ctx.globalAlpha = 1;
  }

  function drawIceCeiling() {
    ctx.fillStyle = "#cfefff";
    ctx.beginPath(); ctx.moveTo(0, 0);
    const off = -(camX % 40);
    for (let i = 0, x = off; x <= W + 40; i++, x += 20) ctx.lineTo(x, i % 2 ? 18 : 9);
    ctx.lineTo(W + 40, 0); ctx.closePath(); ctx.fill();
  }

  function drawGameOver() {
    const t = stateT;
    ctx.fillStyle = "rgba(10,0,4," + Math.min(0.82, t / 40) + ")"; rect(0, 0, W, H, ctx.fillStyle);
    const v = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.7);
    v.addColorStop(0, "#00000000"); v.addColorStop(1, "#6b0010" + Math.min(99, Math.floor(t * 1.5)).toString().padStart(2, "0"));
    rect(0, 0, W, H, v);
    ctx.font = "44px " + PIXEL; ctx.textAlign = "center";
    const letters = "GAME OVER".split(""), startX = W / 2 - (letters.length - 1) * 20;
    letters.forEach((ch, i) => {
      const at = 30 + i * 9;
      if (ch === " " || t < at - 14) return;
      const drop = Math.max(0, at - t) * 14;
      const x = startX + i * 40, y = H / 2 - 10 - drop;
      ctx.fillStyle = "#000"; ctx.fillText(ch, x + 4, y + 4);
      ctx.fillStyle = "#ff3b3b"; ctx.fillText(ch, x, y);
    });
    if (t > 120) {
      ctx.globalAlpha = Math.min(1, (t - 120) / 25);
      ctx.font = "10px " + PIXEL; ctx.fillStyle = "#ffd7d7"; ctx.fillText(deathCause.toUpperCase(), W / 2, H / 2 + 36);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = "left";
  }

  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawBackground();
    drawWorld();
    if (world === 2) drawIceCeiling();
    drawAmbient();
    ctx.restore();

    // Drama: desaturate + red vignette while dying
    if (state === "dying") {
      const a = Math.min(0.55, stateT / 50);
      ctx.save(); ctx.globalCompositeOperation = "saturation"; ctx.globalAlpha = Math.min(0.9, stateT / 30);
      rect(0, 0, W, H, "#808080"); ctx.restore();        // drain the colour out of the world
      rect(0, 0, W, H, "rgba(70,0,12," + a * 0.6 + ")"); // dark red tint
      const v = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, W * 0.65);
      v.addColorStop(0, "#00000000"); v.addColorStop(1, "rgba(120,0,10," + a + ")");
      rect(0, 0, W, H, v);
      ctx.save(); ctx.translate(-Math.round(camX), 0); drawHero(); ctx.restore();
      if (stateT > 25) { ctx.font = "16px " + PIXEL; ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.globalAlpha = Math.min(1, (stateT - 25) / 15);
        ctx.fillText(lives - 1 > 0 && !fatal ? (lives - 1) + (lives - 1 === 1 ? " LIFE LEFT" : " LIVES LEFT") : "", W / 2, 70); ctx.globalAlpha = 1; ctx.textAlign = "left"; }
    }
    if (state === "play" && timeLeft <= 10 * 60) { // pulsing red edge when time is nearly out
      ctx.strokeStyle = "rgba(255,40,40," + (0.25 + Math.sin(frame * 0.3) * 0.2) + ")"; ctx.lineWidth = 10; ctx.strokeRect(0, 0, W, H);
    }
    if (flash) { ctx.globalAlpha = flash.life / flash.max * 0.7; rect(0, 0, W, H, flash.color); ctx.globalAlpha = 1; }
    if (state !== "gameover") drawHud();
    drawBanner();
    if (state === "gameover") drawGameOver();
    if (state === "paused") {
      rect(0, 0, W, H, "#0d1322aa"); ctx.font = "24px " + PIXEL; ctx.textAlign = "center"; ctx.fillStyle = "#fff";
      ctx.fillText("PAUSED", W / 2, H / 2); ctx.font = "9px " + PIXEL; ctx.fillText("Press P to continue", W / 2, H / 2 + 28); ctx.textAlign = "left";
    }
  }

  // ------------------------------------------- 8. Overlay card and controls
  function stat(label, value) { return '<div><span>' + label + '</span><strong>' + value + '</strong></div>'; }

  function showOverlay(kind) {
    lastOverlay = kind;
    ui.card.className = "overlay-card " + kind;
    ui.secondary.hidden = true;
    ui.stats.hidden = true;
    if (kind === "menu") {
      ui.icon.textContent = ["🌳", "🌋", "❄️"][world];
      ui.title.textContent = "World " + (world + 1) + ": " + K.name;
      ui.text.textContent = K.tagline + ". Collect 5 Star Shards, free 2 Glowkins, then reach the portal before time runs out.";
      ui.primary.textContent = "Start adventure ▶";
    } else if (kind === "defeat") {
      ui.icon.textContent = "💀";
      ui.title.textContent = "Game over";
      ui.text.textContent = deathCause + ".";
      ui.stats.innerHTML = stat("Coins", coinCount) + stat("Shards", shardCount + "/5") + stat("Rescued", rescueCount + "/2") +
        stat("Time left", Math.ceil(timeLeft / 60) + "s");
      ui.stats.hidden = false;
      ui.primary.textContent = "Try again ↻";
      if (world > 0) { ui.secondary.hidden = false; ui.secondary.textContent = "Back to World 1"; }
    } else if (kind === "victory") {
      const stars = starRating();
      ui.icon.textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
      ui.title.textContent = K.name + " restored!";
      ui.text.textContent = world < 2 ? "The portal carried you onward. The next kingdom is harder." : "All three kingdoms are saved. You are a true Wayfinder.";
      ui.stats.innerHTML = stat("Coins", coinCount + "/" + coins.length) + stat("Shards", "5/5") + stat("Rescued", "2/2") +
        stat("Time left", Math.ceil(timeLeft / 60) + "s");
      ui.stats.hidden = false;
      ui.primary.textContent = world < 2 ? "Next kingdom ➜" : "Play again from World 1 ↻";
      ui.secondary.hidden = false; ui.secondary.textContent = "Replay this kingdom";
    }
    ui.overlay.classList.remove("hidden");
  }
  function hideOverlay() { ui.overlay.classList.add("hidden"); }

  function onPrimary() {
    if (lastOverlay === "victory") { world = world < 2 ? world + 1 : 0; resetWorld(false); }
    else if (lastOverlay === "defeat") resetWorld(false);
    startGame();
  }
  function onSecondary() {
    if (lastOverlay === "defeat") world = 0;
    resetWorld(false);
    startGame();
  }

  function togglePause() {
    if (state === "play") { state = "paused"; Sound.stopMusic(); }
    else if (state === "paused") { state = "play"; Sound.startMusic(world); }
  }

  const typing = (e) => e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.isContentEditable);
  const active = () => state === "play" || state === "intro" || state === "paused";

  document.addEventListener("keydown", (e) => {
    if (typing(e) || !gameVisible) return;
    const k = e.key;
    if (active() && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(k)) e.preventDefault();
    if (k === "ArrowLeft" || k === "a" || k === "A") keys.left = true;
    if (k === "ArrowRight" || k === "d" || k === "D") keys.right = true;
    if (k === " " || k === "ArrowUp" || k === "w" || k === "W") {
      if (!keys.jump && state === "play") player.buffer = 7;
      keys.jump = true;
    }
    if (k === "Shift" && state === "play") dash();
    if ((k === "p" || k === "P") && (state === "play" || state === "paused")) togglePause();
    if (k === "Enter" && !ui.overlay.classList.contains("hidden")) { e.preventDefault(); onPrimary(); }
  });
  document.addEventListener("keyup", (e) => {
    const k = e.key;
    if (k === "ArrowLeft" || k === "a" || k === "A") keys.left = false;
    if (k === "ArrowRight" || k === "d" || k === "D") keys.right = false;
    if (k === " " || k === "ArrowUp" || k === "w" || k === "W") keys.jump = false;
  });

  function dash() {
    if (state !== "play" || player.dashCd > 0) return;
    player.dashT = 10; player.dashCd = 55; player.inv = Math.max(player.inv, 10);
    Sound.play.dash();
  }

  function bindHold(id, onDown, onUp) {
    const el = $(id);
    if (!el) return;
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); Sound.init(); onDown(); el.setPointerCapture(e.pointerId); });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => el.addEventListener(ev, onUp));
  }
  bindHold("leftBtn", () => (keys.left = true), () => (keys.left = false));
  bindHold("rightBtn", () => (keys.right = true), () => (keys.right = false));
  bindHold("jumpBtn", () => { if (state === "play") player.buffer = 7; keys.jump = true; }, () => (keys.jump = false));
  bindHold("dashBtn", dash, () => {});

  ui.primary.addEventListener("click", onPrimary);
  ui.secondary.addEventListener("click", onSecondary);
  ui.restart.addEventListener("click", () => { resetWorld(true); });
  ui.tabs.forEach((tab) => tab.addEventListener("click", () => { world = Number(tab.dataset.world); resetWorld(true); }));

  const SOUND_LABELS = ["🔊 Music + effects", "🔉 Effects only", "🔇 Sound off"];
  if (ui.sound) ui.sound.addEventListener("click", () => {
    Sound.init();
    const m = Sound.cycle();
    ui.sound.textContent = SOUND_LABELS[m];
    ui.sound.setAttribute("aria-pressed", String(m !== 2));
    if (m === 0 && (state === "play" || state === "intro")) Sound.startMusic(world);
  });

  // Pause automatically when the tab is hidden or the game scrolls out of view
  document.addEventListener("visibilitychange", () => { if (document.hidden && state === "play") togglePause(); });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      gameVisible = entry.isIntersecting;
      if (!gameVisible && state === "play") togglePause();
    }, { threshold: 0.25 }).observe(canvas);
  }

  // Fixed 60 updates per second, whatever the monitor's refresh rate
  let last = performance.now(), acc = 0;
  function loop(now) {
    acc += Math.min(100, now - last); last = now;
    while (acc >= 1000 / 60) {
      if (state !== "paused" && state !== "menu") update();
      else { frame++; if (state === "menu") particles = particles.filter((p) => --p.life > 0); }
      acc -= 1000 / 60;
    }
    draw();
    requestAnimationFrame(loop);
  }

  resetWorld(true);
  requestAnimationFrame(loop);
})();
