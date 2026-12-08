// art.js — all drawing helpers for Sunday Derby.
// Every visual is drawn in code; there are no external images.
// Palette: Flexoki — warm paper, muted print-like hues, no fluorescents.

export const PALETTE = {
  paper: 0xFFFCF0,
  paperCss: '#FFFCF0',
  black: 0x100F0F,
  blackCss: '#100F0F',
  red: 0xAF3029,
  redDark: 0x7E231D,
  redLightCss: '#D14D41',
  blue: 0x205EA6,
  blueDark: 0x17456F,
  blueLightCss: '#4385BE',
  grassA: 0x5C730A,
  grassB: 0x6B8310,
  yellow: 0xAD8301,
  yellowCss: '#AD8301',
  orange: 0xBC5215,
  orangeCss: '#BC5215',
  white: 0xFFFFFF,
  stand: 0x3A3630,
  standDark: 0x2B2823,
  green: 0x66800B,
  cyan: 0x24837B,
  magenta: 0xA02F6F,
};

export const LAYOUT = {
  W: 1280,
  H: 720,
  pitch: { x: 48, y: 64, w: 1184, h: 592 },
  goalMouth: { top: 290, bottom: 430 },
  goalDepth: 26,
  centre: { x: 640, y: 360 },
  playerR: 15,
  ballR: 8,
};

export const CONFETTI_COLORS = [
  0xBC5215, 0xAF3029, 0xAD8301, 0x205EA6,
  0x66800B, 0x24837B, 0xA02F6F, 0xFFFCF0,
];

export const DOT_COLORS = [
  0xAF3029, 0x205EA6, 0xAD8301, 0xFFFCF0,
  0xBC5215, 0x66800B, 0x24837B, 0xD14D41,
];

// Deterministic RNG (mulberry32). Created after Phaser boots, from ?seed=.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawPitch(scene) {
  const g = scene.add.graphics();
  const p = LAYOUT.pitch;
  // Warm paper surround framing the pitch at the sides.
  g.fillStyle(0xEFE8D6, 1);
  g.fillRect(0, 0, LAYOUT.W, LAYOUT.H);
  // Grass stripes.
  const stripes = 12;
  const sw = p.w / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle(i % 2 === 0 ? PALETTE.grassA : PALETTE.grassB, 1);
    g.fillRect(p.x + i * sw, p.y, sw + 1, p.h);
  }
  // Mow texture: deterministic speckles so the pitch reads as grass, not
  // flat paint. Fixed seed, so every render matches.
  const speck = mulberry32(99);
  for (let i = 0; i < 420; i++) {
    const sx = p.x + speck() * p.w;
    const sy = p.y + speck() * p.h;
    g.fillStyle(speck() < 0.5 ? PALETTE.grassA : PALETTE.grassB, 0.55);
    g.fillRect(Math.floor(sx), Math.floor(sy), 4, 2);
  }
  // Touchline depth: a soft inner shadow where the pitch meets the boards.
  g.lineStyle(10, PALETTE.black, 0.10);
  g.strokeRect(p.x + 5, p.y + 5, p.w - 10, p.h - 10);
  // Line work, paper white.
  g.lineStyle(3, PALETTE.paper, 0.95);
  g.strokeRect(p.x, p.y, p.w, p.h);
  g.lineBetween(p.x + p.w / 2, p.y, p.x + p.w / 2, p.y + p.h);
  g.strokeCircle(LAYOUT.centre.x, LAYOUT.centre.y, 80);
  g.fillStyle(PALETTE.paper, 0.95);
  g.fillCircle(LAYOUT.centre.x, LAYOUT.centre.y, 4);
  // Penalty boxes, goal boxes, spots.
  for (const side of [-1, 1]) {
    const gx = side < 0 ? p.x : p.x + p.w;
    const bx = side < 0 ? p.x : p.x + p.w - 150;
    g.strokeRect(bx, p.y + 166, 150, 260);
    const gx2 = side < 0 ? p.x : p.x + p.w - 70;
    g.strokeRect(gx2, p.y + 211, 70, 170);
    const sx = side < 0 ? p.x + 110 : p.x + p.w - 110;
    g.fillCircle(sx, LAYOUT.centre.y, 4);
  }
  // Corner arcs.
  g.lineStyle(3, PALETTE.paper, 0.9);
  const corners = [
    [p.x, p.y, 0], [p.x + p.w, p.y, Math.PI / 2],
    [p.x + p.w, p.y + p.h, Math.PI], [p.x, p.y + p.h, Math.PI * 1.5],
  ];
  for (const [cx, cy, a0] of corners) {
    g.beginPath();
    g.arc(cx, cy, 14, a0, a0 + Math.PI / 2, false);
    g.strokePath();
  }
  g.setDepth(0);
  return g;
}

export function drawStands(scene, rng) {
  const g = scene.add.graphics();
  // Stand bands, top and bottom.
  g.fillStyle(PALETTE.standDark, 1);
  g.fillRect(0, 0, LAYOUT.W, 56);
  g.fillRect(0, 664, LAYOUT.W, 56);
  // Spectator dots, three rows each stand.
  for (const rows of [[10, 26, 42], [678, 694, 710]]) {
    for (const y of rows) {
      for (let x = 8; x < LAYOUT.W - 4; x += 9) {
        if (rng() < 0.14) continue;
        const c = DOT_COLORS[Math.floor(rng() * DOT_COLORS.length)];
        g.fillStyle(c, 1);
        g.fillCircle(x, y, 2.6);
      }
    }
  }
  // Advertising boards between stands and pitch.
  g.fillStyle(PALETTE.paper, 1);
  g.fillRect(LAYOUT.pitch.x, 57, LAYOUT.pitch.w, 7);
  g.fillRect(LAYOUT.pitch.x, 650, LAYOUT.pitch.w, 7);
  g.setDepth(0);
  const wordsTop = [
    ['EMBER FOXES', 224], ['MAKE.FUN', 1056],
  ];
  const wordsBottom = [
    ['HARBOR GULLS', 224], ['SUNDAY DERBY', 640], ['MAKE.FUN', 1056],
  ];
  const mk = ([word, x], y) => {
    const t = scene.add.text(x, y, word, {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif',
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#100F0F',
    });
    t.setOrigin(0.5, 0.5);
    t.setDepth(1);
  };
  for (const w of wordsTop) mk(w, 60.5);
  for (const w of wordsBottom) mk(w, 653.5);
  return g;
}

export function drawGoals(scene) {
  const g = scene.add.graphics();
  const p = LAYOUT.pitch;
  const m = LAYOUT.goalMouth;
  const d = LAYOUT.goalDepth;
  for (const side of [-1, 1]) {
    const gx = side < 0 ? p.x - d : p.x + p.w;
    // Net bed.
    g.fillStyle(PALETTE.white, 0.3);
    g.fillRect(gx, m.top, d, m.bottom - m.top);
    // Net hatching.
    g.lineStyle(1, PALETTE.white, 0.65);
    for (let i = -8; i < m.bottom - m.top + d; i += 8) {
      g.lineBetween(gx, m.top + i, gx + d, m.top + i - d);
      g.lineBetween(gx, m.top + i, gx + d, m.top + i + d);
    }
    // Frame: posts, crossbar and the back line of the net.
    g.lineStyle(4, PALETTE.white, 1);
    g.strokeRect(gx, m.top, d, m.bottom - m.top);
    g.lineStyle(2, PALETTE.white, 0.9);
    g.lineBetween(gx, m.top, gx, m.bottom);
    g.fillStyle(PALETTE.white, 1);
    g.fillCircle(side < 0 ? p.x : p.x + p.w, m.top, 5);
    g.fillCircle(side < 0 ? p.x : p.x + p.w, m.bottom, 5);
  }
  g.setDepth(2);
  return g;
}

// ---- Pixel players ----
// Hand-drawn 16x16 pixel characters: 5 base facings (N/S/E/NE/SE) x 2 run
// frames; W/NW/SW are mirrors. One shared grid, drawn to a canvas texture
// per team+number and shown at integer 2x (32px on screen). Facing is
// pre-drawn frames, never runtime rotation (pixel rule 6); the shirt
// number is a 3x5 pixel digit baked into the shirt.
const PX = {
  H: '#2A1F16', // hair
  S: '#E8B98A', // skin
  P: '#3A3630', // shorts
  W: '#FFFCF0', // white: socks + shirt number
  E: '#100F0F', // eyes
  D: '#100F0F', // shoes
};
const PX_SHIRT = { home: '#AF3029', away: '#205EA6' };
const PX_DIGITS = {
  1: ['.X.', 'XX.', '.X.', '.X.', 'XXX'],
  2: ['XXX', '..X', 'XXX', 'X..', 'XXX'],
  3: ['XXX', '..X', 'XXX', '..X', 'XXX'],
  4: ['X.X', 'X.X', 'XXX', '..X', '..X'],
  5: ['XXX', 'X..', 'XXX', '..X', 'XXX'],
};
// Each entry: [standing frame, running frame]; 16 rows of 16 chars.
const PX_MAPS = {
  S: [
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HSSSSSSH....', '....HSSSSSSH....',
     '....HSESSESH....', '.....SSSSSS.....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '.....SS..SS.....', '.....WW..WW.....', '.....DD..DD.....'],
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HSSSSSSH....', '....HSSSSSSH....',
     '....HSESSESH....', '.....SSSSSS.....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '....SS....SS....', '....WW....WW....', '....DD.....DD...'],
  ],
  N: [
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HHHHHHHH....', '....HHHHHHHH....',
     '....HHHHHHHH....', '.....HHHHHH.....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '.....SS..SS.....', '.....WW..WW.....', '.....DD..DD.....'],
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HHHHHHHH....', '....HHHHHHHH....',
     '....HHHHHHHH....', '.....HHHHHH.....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '....SS....SS....', '....WW....WW....', '....DD.....DD...'],
  ],
  E: [
    ['......HHHHHH....', '.....HHHHHHHH...', '.....HHSSSSSS...', '.....HHSSSSSS...',
     '.....HHSSSSSES..', '......SSSSSS....', '....TTTTTTTT....', '....TTTTTTTTTT..',
     '....TTTTTTTTTT..', '....TTTTTTTTTT..', '.....TTTTTTT....', '.....PPPPPPP....',
     '......PPPPPP....', '.......SS.SS....', '.......WW.WW....', '.......DD.DDD...'],
    ['......HHHHHH....', '.....HHHHHHHH...', '.....HHSSSSSS...', '.....HHSSSSSS...',
     '.....HHSSSSSES..', '......SSSSSS....', '....TTTTTTTT....', '....TTTTTTTTTT..',
     '....TTTTTTTTTT..', '....TTTTTTTTTT..', '.....TTTTTTT....', '.....PPPPPPP....',
     '......PPPPPP....', '......SS..SS....', '......WW..WW....', '.....DDD...DDD..'],
  ],
  NE: [
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HHHHSSSS....', '....HHHHSSSS....',
     '....HHHHSSSES...', '.....HHSSSSS....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '.....SS..SS.....', '.....WW..WW.....', '.....DD..DD.....'],
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HHHHSSSS....', '....HHHHSSSS....',
     '....HHHHSSSES...', '.....HHSSSSS....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '....SS....SS....', '....WW....WW....', '....DD.....DD...'],
  ],
  SE: [
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HSSSSSSH....', '....HSSSSSSH....',
     '....HSESSESS....', '.....SSSSSS.....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '.....SS..SS.....', '.....WW..WW.....', '.....DD..DD.....'],
    ['.....HHHHHH.....', '....HHHHHHHH....', '....HSSSSSSH....', '....HSSSSSSH....',
     '....HSESSESS....', '.....SSSSSS.....', '....TTTTTTTT....', '...TTTTTTTTTT...',
     '...TTTTTTTTTT...', '...TTTTTTTTTT...', '....TTTTTTTT....', '....PPPPPPPP....',
     '.....PPPPPP.....', '....SS....SS....', '....WW....WW....', '....DD.....DD...'],
  ],
};
// Direction order: 0=E 1=SE 2=S 3=SW 4=W 5=NW 6=N 7=NE.
const PX_DIRS = ['E', 'SE', 'S', 'SE', 'E', 'NE', 'N', 'NE'];
const PX_MIRROR = [false, false, false, true, true, true, false, false];

function pxDrawFrame(ctx, side, num, dir, frame, ox, oy) {
  let rows = PX_MAPS[PX_DIRS[dir]][frame];
  if (PX_MIRROR[dir]) rows = rows.map((r) => [...r].reverse().join(''));
  const shirt = PX_SHIRT[side];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const ch = rows[y][x];
      if (ch === '.') continue;
      ctx.fillStyle = ch === 'T' ? shirt : PX[ch];
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
  // Shirt number, 3x5 pixel digit baked into the shirt front/back.
  const glyph = PX_DIGITS[num];
  const dx = PX_MIRROR[dir] ? 6 : 7;
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if (glyph[y][x] === 'X') {
        ctx.fillStyle = PX.W;
        ctx.fillRect(ox + dx + x, oy + 6 + y, 1, 1);
      }
    }
  }
}

// Quantize a continuous facing angle to one of the 8 pre-drawn directions.
export function quantizeFacing(angle) {
  const idx = Math.round(angle / (Math.PI / 4)) % 8;
  return (idx + 8) % 8;
}

// One canvas texture per team+number: 8 directions x 2 frames, 16px cells.
export function buildPlayerTexture(scene, side, num) {
  const key = 'px-' + side + '-' + num;
  if (scene.textures.exists(key)) return key;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  for (let d = 0; d < 8; d++) {
    for (let f = 0; f < 2; f++) {
      pxDrawFrame(ctx, side, num, d, f, d * 16, f * 16);
    }
  }
  scene.textures.addCanvas(key, canvas);
  const tex = scene.textures.get(key);
  for (let d = 0; d < 8; d++) {
    for (let f = 0; f < 2; f++) {
      tex.add(d * 2 + f, 0, d * 16, f * 16, 16, 16);
    }
  }
  return key;
}

// A player sprite: shadow, pixel character (integer 2x scale, frame picked
// from facing + run phase), and a ring layer used for the active-player
// indicator and the shot-charge power ring.
export function createPlayer(scene, spec) {
  const key = buildPlayerTexture(scene, spec.side, spec.num);
  const c = scene.add.container(0, 0);
  const shadow = scene.add.graphics();
  shadow.fillStyle(PALETTE.black, 0.18);
  shadow.fillEllipse(0, 10, 26, 8);
  const image = scene.add.image(0, -6, key, 4);
  image.setScale(2);
  const ringG = scene.add.graphics();
  c.add([shadow, image, ringG]);
  c.setDepth(5);
  return { container: c, ringG, image };
}

export function createBall(scene) {
  const c = scene.add.container(0, 0);
  const shadow = scene.add.graphics();
  shadow.fillStyle(PALETTE.black, 0.22);
  shadow.fillEllipse(0, 5, 16, 7);
  const ballG = scene.add.graphics();
  ballG.fillStyle(PALETTE.white, 1);
  ballG.fillCircle(0, 0, LAYOUT.ballR);
  ballG.lineStyle(1.5, PALETTE.black, 1);
  ballG.strokeCircle(0, 0, LAYOUT.ballR);
  ballG.fillStyle(PALETTE.black, 1);
  ballG.fillCircle(-2.5, -2, 1.6);
  ballG.fillCircle(3, 1, 1.6);
  ballG.fillCircle(-1, 3.2, 1.6);
  c.add([shadow, ballG]);
  c.setDepth(6);
  return { container: c, ballG };
}

// Active-player ring + shot-charge power ring, drawn around the player.
export function drawPlayerRing(g, active, charge) {
  g.clear();
  if (!active) return;
  g.lineStyle(2.5, PALETTE.paper, 0.95);
  g.strokeCircle(0, 0, 21);
  g.fillStyle(PALETTE.paper, 0.95);
  g.fillTriangle(0, -34, -7, -24, 7, -24);
  if (charge > 0.02) {
    const col = charge > 0.66 ? PALETTE.orange : PALETTE.yellow;
    g.lineStyle(6, col, 1);
    g.beginPath();
    g.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + charge * Math.PI * 2, false);
    g.strokePath();
  }
}

export function makeHud(scene) {
  const g = scene.add.graphics();
  g.fillStyle(PALETTE.black, 0.92);
  g.fillRoundedRect(440, 6, 400, 66, 10);
  g.lineStyle(1, PALETTE.paper, 0.25);
  g.strokeRoundedRect(440, 6, 400, 66, 10);
  g.setDepth(10);
  const label = scene.add.text(640, 17, 'S U N D A Y   D E R B Y', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '11px',
    fontStyle: 'bold',
    color: '#D0A215',
  });
  label.setOrigin(0.5, 0.5);
  label.setDepth(11);
  const emb = scene.add.text(585, 46, 'EMB', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '22px',
    fontStyle: 'bold',
    color: '#D14D41',
  });
  emb.setOrigin(1, 0.5);
  emb.setDepth(11);
  const score = scene.add.text(640, 46, '0 – 0', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '24px',
    fontStyle: 'bold',
    color: '#FFFCF0',
  });
  score.setOrigin(0.5, 0.5);
  score.setDepth(11);
  const har = scene.add.text(695, 46, 'HAR', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '22px',
    fontStyle: 'bold',
    color: '#4385BE',
  });
  har.setOrigin(0, 0.5);
  har.setDepth(11);
  const clock = scene.add.text(828, 46, '00:00', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '20px',
    fontStyle: 'bold',
    color: '#FFFCF0',
  });
  clock.setOrigin(1, 0.5);
  clock.setDepth(11);
  // Hint bar: a solid backing so the control line never sits on the
  // spectator dots (it was unreadable against the crowd).
  g.fillStyle(PALETTE.black, 0.55);
  g.fillRoundedRect(48, 670, 700, 44, 6);
  const hint = scene.add.text(56, 676,
    'WASD / Arrows — move   ·   Hold SPACE — charge shot, release to shoot   ·   X — pass lane\n' +
    'Click teammate — pass   ·   Click grass — switch player   ·   P pause   ·   M mute   ·   R restart', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '13px',
    color: '#FFFCF0',
    stroke: '#100F0F',
    strokeThickness: 3,
    lineSpacing: 4,
  });
  hint.setOrigin(0, 0);
  hint.setDepth(11);
  const muted = scene.add.text(1228, 22, 'MUTED', {
    fontFamily: '"Trebuchet MS", Verdana, sans-serif',
    fontSize: '13px',
    fontStyle: 'bold',
    color: '#D0A215',
  });
  muted.setOrigin(1, 0.5);
  muted.setDepth(11);
  muted.setVisible(false);
  return { panel: g, label, emb, score, har, clock, hint, muted };
}
