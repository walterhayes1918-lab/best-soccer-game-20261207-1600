// game.js — Sunday Derby scene: match rules, AI, HUD, shot staging.
// Top-down 5v5 soccer. Novel mechanism: charge-and-bend shooting +
// lane passing. All logic runs through the real game code, including
// the ?shot= staged states (title / match / goal / fulltime).

import Phaser from 'phaser';
import {
  PALETTE, LAYOUT, mulberry32, drawPitch, drawStands, drawGoals,
  createPlayer, createBall, drawPlayerRing, makeHud, CONFETTI_COLORS,
  DOT_COLORS, quantizeFacing,
} from './art.js';
import { SoundSynth } from './audio.js';

const HOME = 'home';
const AWAY = 'away';
const MATCH_LEN = 180; // 3:00
const NAMES = {
  home: ['A. Vale', 'B. Thorn', 'C. Ash', 'D. Reed', 'E. Fox'],
  away: ['G. Gull', 'H. Tide', 'I. Marsh', 'J. Wren', 'K. Shore'],
};
const ROLES = ['GK', 'DF', 'DF', 'MF', 'FW'];
// Formation anchors as fractions of the pitch, attacking right.
const ANCHOR_R = [
  [0.04, 0.50], [0.24, 0.26], [0.24, 0.74], [0.46, 0.50], [0.70, 0.50],
];
const PLAYER_SPEED = 205;
const AI_SPEED = 182;

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function fmtClock(s) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return (m < 10 ? '0' : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
}

export class SoccerScene extends Phaser.Scene {
  constructor() {
    super('soccer');
    this.state = 'title'; // title | countdown | play | goal | kickin | fulltime
    this.staged = false;
    this.paused = false;
    this.gameT = 0; // accumulated simulation time (deterministic; the AI
    // weave reads this, never the wall clock, so seeded runs repeat).
    this.rng = mulberry32(1);
    this.players = [];
    this.confetti = [];
    this.puffs = [];
    this.rings = [];
    this.trail = [];
    this.hitstopT = 0;
    this.scorer = null;
    this.spBendDir = 0;
    this.cheerDrawn = false;
    this.ball = null;
    this.active = null;
    this.homeScore = 0;
    this.awayScore = 0;
    this.clock = 0;
    this.charge = 0;
    this.charging = false;
    this.passLaneOn = false;
    this.passTarget = null;
    this.cdT = 0;
    this.cdShown = -1;
    this.goalT = 0;
    this.kickinT = 0;
    this.aiT = 0;
    this.puffT = 0;
  }

  create() {
    const params = new URLSearchParams(window.location.search);
    const seed = parseInt(params.get('seed') || '1', 10) || 1;
    const shot = params.get('shot') || null;
    // Self-play harness (ablation / determinism): ?selfplay=1&bend=on|off&acc=on|off
    this.selfplay = params.get('selfplay') === '1';
    this.bendOn = params.get('bend') !== 'off';
    this.accTradeoff = params.get('acc') !== 'off';
    // Fast-forward for self-play: ?speed=N runs the sim N x real time in
    // fixed 1/60s substeps (physics stays at full fidelity).
    this.timeScale = this.selfplay ? (parseInt(params.get('speed') || '10', 10) || 10) : 1;
    // RNG is seeded only now, after Phaser has booted.
    this.rng = mulberry32(seed);
    this.sound = new SoundSynth();

    drawPitch(this);
    drawStands(this, this.rng);
    drawGoals(this);

    // Players.
    for (const side of [HOME, AWAY]) {
      for (let i = 0; i < 5; i++) {
        const spr = createPlayer(this, { side, num: i + 1, name: NAMES[side][i], role: ROLES[i] });
        const pl = {
          side, role: ROLES[i], num: i + 1, name: NAMES[side][i],
          x: 0, y: 0, vx: 0, vy: 0, facing: side === HOME ? 0 : Math.PI,
          speed: PLAYER_SPEED, stumble: 0, tackleCd: 0, aiCd: 0,
          anchorX: 0, anchorY: 0,
          container: spr.container, ringG: spr.ringG, image: spr.image,
        };
        this.players.push(pl);
      }
    }
    const ballSpr = createBall(this);
    this.ball = {
      x: LAYOUT.centre.x, y: LAYOUT.centre.y, vx: 0, vy: 0,
      owner: null, lastTouch: HOME, passReceiver: null, passT: 0,
      bend: 0, shot: false, container: ballSpr.container,
    };

    this.trailG = this.add.graphics();
    this.trailG.setDepth(4);
    this.fxG = this.add.graphics();
    this.fxG.setDepth(8);

    this.hud = makeHud(this);
    this.buildOverlays();
    this.buildBanner();

    // Input.
    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys('W,A,S,D,SPACE,X,P,M,R,ENTER');
    this.input.on('pointerdown', (p) => this.onPointer(p));

    this.resetMatch();
    this.state = 'title';
    this.titleBox.setVisible(true);
    this.updateHud();
    this.syncVisuals();

    if (shot === 'match') this.stageMatch();
    else if (shot === 'goal') this.stageGoal();
    else if (shot === 'fulltime') this.stageFulltime();
    else if (shot === 'title') this.staged = true;
    if (this.selfplay) {
      // Headless self-play: skip the title, kick off at once, report the
      // final score into the DOM for the harness to read.
      const d = document.createElement('div');
      d.id = 'selfplay-result';
      d.textContent = 'RUNNING';
      document.body.appendChild(d);
      this.staged = false;
      this.titleBox.setVisible(false);
      this.startCountdown();
    }
  }

  // ---------- overlays ----------

  buildOverlays() {
    // Title overlay.
    this.titleBox = this.add.container(0, 0);
    const dim = this.add.graphics();
    dim.fillStyle(PALETTE.black, 0.45);
    dim.fillRect(0, 0, LAYOUT.W, LAYOUT.H);
    const panel = this.add.graphics();
    panel.fillStyle(PALETTE.paper, 1);
    panel.fillRoundedRect(360, 150, 560, 400, 14);
    panel.lineStyle(3, PALETTE.black, 1);
    panel.strokeRoundedRect(360, 150, 560, 400, 14);
    const title = this.add.text(640, 210, 'SUNDAY DERBY', {
      fontFamily: 'Georgia, serif', fontSize: '54px', fontStyle: 'bold', color: '#100F0F',
    });
    title.setOrigin(0.5, 0.5);
    const sub = this.add.text(640, 262, 'Ember Foxes  vs  Harbor Gulls', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '22px', fontStyle: 'bold', color: '#AF3029',
    });
    sub.setOrigin(0.5, 0.5);
    const rules = this.add.text(640, 330,
      '5-a-side derby · 3-minute match · first to outscore the Gulls\n' +
      'Hold SPACE to charge a shot — release to strike, then bend it\n' +
      'with the arrow keys while the ball flies. Hold X for a pass lane.\n' +
      'Straight shots get read — bend it late to beat the keeper.', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '16px', color: '#100F0F', align: 'center', lineSpacing: 8,
    });
    rules.setOrigin(0.5, 0.5);
    const go = this.add.text(640, 470, 'Press ENTER to kick off', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '22px', fontStyle: 'bold', color: '#BC5215',
    });
    go.setOrigin(0.5, 0.5);
    const ctl = this.add.text(640, 512, 'WASD / Arrows move · SPACE shoot · X pass · Click teammate to pass · P pause · M mute', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '13px', color: '#5A5348',
    });
    ctl.setOrigin(0.5, 0.5);
    this.titleBox.add([dim, panel, title, sub, rules, go, ctl]);
    this.titleBox.setDepth(15);
    this.titleBox.setVisible(false);

    // Countdown / kick-off text.
    this.cdText = this.add.text(640, 300, '', {
      fontFamily: 'Georgia, serif', fontSize: '110px', fontStyle: 'bold', color: '#FFFCF0',
      stroke: '#100F0F', strokeThickness: 10,
    });
    this.cdText.setOrigin(0.5, 0.5);
    this.cdText.setDepth(20);
    this.cdText.setVisible(false);

    // Full-time result card.
    this.resultBox = this.add.container(0, 0);
    const rdim = this.add.graphics();
    rdim.fillStyle(PALETTE.black, 0.45);
    rdim.fillRect(0, 0, LAYOUT.W, LAYOUT.H);
    const rpanel = this.add.graphics();
    rpanel.fillStyle(PALETTE.paper, 1);
    rpanel.fillRoundedRect(380, 180, 520, 330, 14);
    rpanel.lineStyle(3, PALETTE.black, 1);
    rpanel.strokeRoundedRect(380, 180, 520, 330, 14);
    this.resultTitle = this.add.text(640, 240, 'FULL TIME', {
      fontFamily: 'Georgia, serif', fontSize: '48px', fontStyle: 'bold', color: '#100F0F',
    });
    this.resultTitle.setOrigin(0.5, 0.5);
    this.resultScore = this.add.text(640, 310, '', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '30px', fontStyle: 'bold', color: '#100F0F',
    });
    this.resultScore.setOrigin(0.5, 0.5);
    this.resultLine = this.add.text(640, 365, '', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '22px', color: '#BC5215',
    });
    this.resultLine.setOrigin(0.5, 0.5);
    const again = this.add.text(640, 445, 'Press R to play again', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '18px', fontStyle: 'bold', color: '#100F0F',
    });
    again.setOrigin(0.5, 0.5);
    this.resultBox.add([rdim, rpanel, this.resultTitle, this.resultScore, this.resultLine, again]);
    this.resultBox.setDepth(15);
    this.resultBox.setVisible(false);

    // Pause + kick-in notices.
    this.pauseText = this.add.text(640, 330, 'PAUSED', {
      fontFamily: 'Georgia, serif', fontSize: '72px', fontStyle: 'bold', color: '#FFFCF0',
      stroke: '#100F0F', strokeThickness: 8,
    });
    this.pauseText.setOrigin(0.5, 0.5);
    this.pauseText.setDepth(20);
    this.pauseText.setVisible(false);
    this.kickinText = this.add.text(640, 130, 'KICK-IN', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '20px', fontStyle: 'bold', color: '#FFFCF0',
      stroke: '#100F0F', strokeThickness: 5,
    });
    this.kickinText.setOrigin(0.5, 0.5);
    this.kickinText.setDepth(20);
    this.kickinText.setVisible(false);
    // Contextual coach hint: appears above the carrier / ball when the
    // moment calls for the shot or the bend (first-two-minutes onboarding).
    this.coachText = this.add.text(640, 300, '', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '15px', fontStyle: 'bold', color: '#FFFCF0',
      stroke: '#100F0F', strokeThickness: 4, align: 'center',
    });
    this.coachText.setOrigin(0.5, 0.5);
    this.coachText.setDepth(12);
    this.coachText.setVisible(false);
    // Crowd-wave layer: redrawn during goal celebrations only.
    this.cheerG = this.add.graphics();
    this.cheerG.setDepth(1);
  }

  buildBanner() {
    this.banner = this.add.container(640, 250);
    const bg = this.add.graphics();
    bg.fillStyle(PALETTE.black, 0.85);
    bg.fillRoundedRect(-260, -78, 520, 156, 12);
    bg.lineStyle(3, PALETTE.orange, 1);
    bg.strokeRoundedRect(-260, -78, 520, 156, 12);
    this.bannerGoal = this.add.text(0, -22, 'GOAL!', {
      fontFamily: 'Georgia, serif', fontSize: '76px', fontStyle: 'bold', color: '#BC5215',
      stroke: '#FFFCF0', strokeThickness: 2,
    });
    this.bannerGoal.setOrigin(0.5, 0.5);
    this.bannerScorer = this.add.text(0, 48, '', {
      fontFamily: '"Trebuchet MS", Verdana, sans-serif', fontSize: '22px', fontStyle: 'bold', color: '#FFFCF0',
    });
    this.bannerScorer.setOrigin(0.5, 0.5);
    this.banner.add([bg, this.bannerGoal, this.bannerScorer]);
    this.banner.setDepth(20);
    this.banner.setVisible(false);
  }

  // ---------- match setup ----------

  resetMatch() {
    this.homeScore = 0;
    this.awayScore = 0;
    this.clock = 0;
    this.charge = 0;
    this.charging = false;
    this.passLaneOn = false;
    this.passTarget = null;
    this.confetti = [];
    this.puffs = [];
    this.rings = [];
    this.trail = [];
    this.scorer = null;
    this.titleBox.setVisible(false);
    this.banner.setVisible(false);
    this.resultBox.setVisible(false);
    this.pauseText.setVisible(false);
    this.kickinText.setVisible(false);
    this.cdText.setVisible(false);
    this.kickoff(HOME);
  }

  // Place everyone at formation anchors; `team` kicks off.
  kickoff(team) {
    const p = LAYOUT.pitch;
    const c = LAYOUT.centre;
    for (const pl of this.players) {
      const [fx, fy] = ANCHOR_R[pl.num - 1];
      const mx = pl.side === HOME ? fx : 1 - fx;
      pl.x = p.x + mx * p.w;
      pl.y = p.y + fy * p.h;
      pl.vx = 0;
      pl.vy = 0;
      pl.stumble = 0;
      pl.facing = pl.side === HOME ? 0 : Math.PI;
    }
    // Kicking-off forward stands next to the ball.
    const fw = this.players.find((q) => q.side === team && q.role === 'FW');
    fw.x = c.x + (team === HOME ? -26 : 26);
    fw.y = c.y;
    fw.facing = team === HOME ? 0 : Math.PI;
    this.ball.x = c.x;
    this.ball.y = c.y;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.owner = fw;
    this.ball.lastTouch = team;
    this.ball.passReceiver = null;
    this.ball.shot = false;
    this.ball.bend = 0;
    this.active = team === HOME ? fw : this.nearestHomeToBall();
    this.updateHud();
  }

  startCountdown() {
    this.titleBox.setVisible(false);
    this.resultBox.setVisible(false);
    this.state = 'countdown';
    this.cdT = 2.4;
    this.cdShown = -1;
    this.cdDone = false;
    this.cdText.setVisible(true);
  }

  // ---------- staging (?shot=) — real game state, frozen ----------

  stageMatch() {
    this.resetMatch();
    this.homeScore = 1;
    this.awayScore = 0;
    this.clock = 72;
    const fw = this.players.find((q) => q.side === HOME && q.role === 'FW');
    fw.x = 1060;
    fw.y = 320;
    fw.facing = 0;
    this.ball.owner = fw;
    this.ball.x = 1082;
    this.ball.y = 320;
    this.active = fw;
    this.charge = 0.5;
    this.charging = true;
    const gk = this.players.find((q) => q.side === AWAY && q.role === 'GK');
    gk.x = 1214;
    gk.y = 348;
    const df1 = this.players.find((q) => q.side === AWAY && q.num === 2);
    df1.x = 1010; df1.y = 258;
    const df2 = this.players.find((q) => q.side === AWAY && q.num === 3);
    df2.x = 1004; df2.y = 402;
    const mf = this.players.find((q) => q.side === HOME && q.role === 'MF');
    mf.x = 900; mf.y = 372;
    this.state = 'play';
    this.staged = true;
    this.updateHud();
    this.syncVisuals();
    this.updateCoachHint();
  }

  stageGoal() {
    this.resetMatch();
    this.homeScore = 2;
    this.awayScore = 1;
    this.clock = 134;
    this.ball.owner = null;
    this.ball.x = 1244;
    this.ball.y = 356;
    this.ball.vx = 0;
    this.ball.vy = 0;
    const scorer = this.players.find((q) => q.side === HOME && q.role === 'FW');
    scorer.x = 1140;
    scorer.y = 356;
    scorer.facing = 0;
    this.active = scorer;
    this.scorer = scorer;
    this.showGoalBanner(scorer, true);
    this.spawnConfetti(1244, 356);
    // Pre-step the confetti so it hangs mid-air, then freeze.
    for (let i = 0; i < 20; i++) this.stepConfetti(1 / 60);
    this.state = 'goal';
    this.staged = true;
    this.updateHud();
    this.syncVisuals();
  }

  stageFulltime() {
    this.resetMatch();
    this.homeScore = 2;
    this.awayScore = 1;
    this.clock = MATCH_LEN;
    this.showResult();
    this.state = 'fulltime';
    this.staged = true;
    this.updateHud();
    this.syncVisuals();
  }

  // ---------- HUD ----------

  updateHud() {
    this.hud.score.setText(this.homeScore + ' – ' + this.awayScore);
    this.hud.clock.setText(fmtClock(this.clock));
  }

  showResult() {
    this.resultScore.setText('Ember Foxes ' + this.homeScore + ' – ' + this.awayScore + ' Harbor Gulls');
    let line;
    if (this.homeScore > this.awayScore) line = 'Ember Foxes win the derby!';
    else if (this.awayScore > this.homeScore) line = 'Harbor Gulls win the derby!';
    else line = 'Draw — honours even in the derby!';
    this.resultLine.setText(line);
    this.resultBox.setVisible(true);
  }

  showGoalBanner(scorer, staged) {
    const sideName = scorer.side === HOME ? 'the Ember Foxes' : 'the Harbor Gulls';
    this.bannerScorer.setText(scorer.name + ' scores for ' + sideName + '!');
    this.banner.setVisible(true);
    this.banner.setScale(1);
    if (!staged) {
      this.banner.setScale(0.55);
      this.tweens.add({ targets: this.banner, scale: 1, duration: 260, ease: 'Back.easeOut' });
    }
  }

  // ---------- input ----------

  onPointer(p) {
    this.sound.ensure();
    if (this.state === 'title') {
      this.startCountdown();
      return;
    }
    if (this.state !== 'play' || this.paused) return;
    // Click a teammate: direct pass. Click grass: switch to nearest player to the ball.
    const b = this.ball;
    if (b.owner && b.owner.side === HOME) {
      for (const pl of this.players) {
        if (pl.side === HOME && pl !== b.owner && dist(p.x, p.y, pl.x, pl.y) < 26) {
          this.doPass(b.owner, pl.x, pl.y, pl);
          return;
        }
      }
    }
    this.active = this.nearestHomeToBall();
    this.sound.blip();
  }

  nearestHomeToBall() {
    let best = null;
    let bd = 1e9;
    for (const pl of this.players) {
      if (pl.side !== HOME) continue;
      const d = dist(pl.x, pl.y, this.ball.x, this.ball.y);
      if (d < bd) { bd = d; best = pl; }
    }
    return best;
  }

  // ---------- main loop ----------

  update(time, delta) {
    this._frames = (this._frames || 0) + 1;
    const dt = Math.min(delta / 1000, 1 / 30);
    // Self-play fast-forward: fixed 1/60s substeps from an accumulator, so
    // the simulation is a pure function of (seed, flags) — real frame
    // jitter changes only wall-clock duration, never the outcome.
    if (this.timeScale > 1) {
      this._acc = (this._acc || 0) + dt * this.timeScale;
      let guard = 0;
      while (this._acc >= 1 / 60 && guard++ < 400) {
        this._acc -= 1 / 60;
        this.stepUpdate(1 / 60);
        if (this.state === 'fulltime' || this.staged) break;
      }
      return;
    }
    this.stepUpdate(dt);
  }

  stepUpdate(dt) {
    // Simulation clock: advances only while the ball is live, so the AI
    // weave phase is deterministic from kick-off, never wall-clock.
    if (this.state === 'play') this.gameT += dt;
    // Global keys, handled even when paused.
    if (Phaser.Input.Keyboard.JustDown(this.keys.M)) {
      this.sound.muted = !this.sound.muted;
      this.hud.muted.setVisible(this.sound.muted);
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.R)) {
      if (this.state !== 'title') {
        this.sound.ensure();
        this.paused = false;
        this.pauseText.setVisible(false);
        this.resetMatch();
        this.startCountdown();
      }
    }
    if (this.staged) return;

    if (this.state === 'title') {
      if (Phaser.Input.Keyboard.JustDown(this.keys.ENTER)) {
        this.sound.ensure();
        this.startCountdown();
      }
      this.idleDrift(dt);
      this.syncVisuals();
      return;
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.P)) {
      if (this.state === 'play' || this.state === 'countdown') {
        this.paused = !this.paused;
        this.pauseText.setVisible(this.paused);
      }
    }
    if (this.paused) return;

    if (this.state === 'countdown') {
      this.cdT -= dt;
      const n = Math.ceil(this.cdT / 0.8);
      if (n !== this.cdShown && n >= 1 && n <= 3) {
        this.cdShown = n;
        this.cdText.setText(String(n));
        this.sound.blip();
      }
      if (this.cdT <= 0 && !this.cdDone) {
        this.cdDone = true;
        this.cdText.setText('KICK OFF!');
        this.sound.whistle(1);
        this.time.delayedCall(450, () => {
          this.cdText.setVisible(false);
          if (this.state === 'countdown') this.state = 'play';
        });
      }
      this.syncVisuals();
      return;
    }

    if (this.state === 'goal') {
      this.goalT -= dt;
      this.stepConfetti(dt);
      this.stepPuffs(dt);
      if (this.goalT <= 0) {
        this.banner.setVisible(false);
        const conceded = this.lastScorerSide === HOME ? AWAY : HOME;
        this.kickoff(conceded);
        this.startCountdown();
      }
      this.syncVisuals();
      return;
    }

    if (this.state === 'kickin') {
      this.kickinT -= dt;
      if (this.kickinT <= 0) {
        this.kickinText.setVisible(false);
        this.state = 'play';
      }
      this.syncVisuals();
      return;
    }

    if (this.state === 'fulltime') {
      this.syncVisuals();
      return;
    }

    // state === 'play'
    // Hitstop: freeze the world briefly on a strike so the hit lands.
    if (this.hitstopT > 0) {
      this.hitstopT -= dt;
      this.syncVisuals();
      return;
    }
    this.clock += dt;
    if (this.selfplay) this.reportSelfplayProgress();
    if (this.clock >= MATCH_LEN) {
      this.clock = MATCH_LEN;
      this.updateHud();
      this.state = 'fulltime';
      this.ball.owner = null;
      this.sound.whistle(2);
      this.showResult();
      if (this.selfplay) this.reportSelfplay();
      this.syncVisuals();
      return;
    }
    this.updateHud();
    this.playUpdate(dt);
    this.syncVisuals();
  }

  idleDrift(dt) {
    // Gentle idle sway on the title screen so the pitch feels alive.
    for (const pl of this.players) {
      pl.y += Math.sin((this.time.now / 1000 + pl.num * 1.7)) * 0.02;
    }
  }

  // ---------- gameplay ----------

  playUpdate(dt) {
    const b = this.ball;
    this.aiT -= dt;
    this.handlePlayerInput(dt);
    this.updateAi(dt);
    this.updateBall(dt);
    this.checkTackles(dt);
    this.stepPuffs(dt);
    this.stepTrail(dt);
    if (this.passLaneOn) this.drawPassLane();
    this.updateCoachHint();
  }

  // Contextual coach hint: the one line a newcomer needs at this moment.
  updateCoachHint() {
    const b = this.ball;
    const c = this.coachText;
    if (this.selfplay || this.state !== 'play') { c.setVisible(false); return; }
    const goalX = LAYOUT.pitch.x + LAYOUT.pitch.w;
    if (b.shot && b.owner === null && b.bend > 0) {
      // Fixed slot under the scoreboard: never overlaps a player, the
      // ball, or the goal frame, wherever the action is.
      c.setText('BEND IT — ↑ ↓');
      c.setPosition(640, 100);
      c.setVisible(true);
      return;
    }
    const carrier = b.owner;
    if (carrier && carrier.side === HOME) {
      const dGoal = dist(carrier.x, carrier.y, goalX, LAYOUT.centre.y);
      if (dGoal < 340) {
        c.setText(this.charging
          ? 'RELEASE TO SHOOT — THEN BEND ↑ ↓'
          : 'HOLD SPACE TO CHARGE YOUR SHOT');
        c.setPosition(640, 100);
        c.setVisible(true);
        return;
      }
    }
    c.setVisible(false);
  }

  reportSelfplay() {
    const s = 'RESULT ' + this.homeScore + '-' + this.awayScore;
    const el = document.getElementById('selfplay-result');
    if (el) el.textContent = s;
    document.title = s;
  }

  // Live progress line for the headless harness (clock + score + frames).
  reportSelfplayProgress() {
    const sec = Math.floor(this.clock);
    if (sec === this._lastSec) return;
    this._lastSec = sec;
    const el = document.getElementById('selfplay-result');
    if (el) el.textContent = 'RUNNING ' + sec + 's ' + this.homeScore + '-' + this.awayScore + ' f' + (this._frames || 0);
  }

  moveVector() {
    let x = 0;
    let y = 0;
    if (this.keys.A.isDown || this.cursors.left.isDown) x -= 1;
    if (this.keys.D.isDown || this.cursors.right.isDown) x += 1;
    if (this.keys.W.isDown || this.cursors.up.isDown) y -= 1;
    if (this.keys.S.isDown || this.cursors.down.isDown) y += 1;
    if (x !== 0 && y !== 0) { x *= 0.7071; y *= 0.7071; }
    return { x, y };
  }

  handlePlayerInput(dt) {
    const a = this.active;
    if (!a) return;
    const mv = this.moveVector();
    const hasBall = this.ball.owner === a;
    let speed = a.speed * (a.stumble > 0 ? 0.45 : 1);
    if (this.charging) speed *= 0.45;
    a.vx = mv.x * speed;
    a.vy = mv.y * speed;
    a.x = clamp(a.x + a.vx * dt, LAYOUT.pitch.x + 10, LAYOUT.pitch.x + LAYOUT.pitch.w - 10);
    a.y = clamp(a.y + a.vy * dt, LAYOUT.pitch.y + 10, LAYOUT.pitch.y + LAYOUT.pitch.h - 10);
    if (mv.x !== 0 || mv.y !== 0) {
      a.facing = Math.atan2(mv.y, mv.x);
      this.spawnRunPuff(a);
    } else if (hasBall) {
      a.facing = 0; // face the goal we attack when standing with the ball
    }
    // Charge shot.
    if (hasBall && this.state === 'play') {
      if (this.keys.SPACE.isDown && !this.charging) {
        this.charging = true;
        this.charge = 0;
      }
      if (this.charging) {
        if (this.keys.SPACE.isDown) {
          this.charge = Math.min(1, this.charge + dt / 0.9);
        } else {
          this.shoot(a);
        }
      }
    } else if (this.charging && !this.keys.SPACE.isDown) {
      this.charging = false;
      this.charge = 0;
    }
    // Pass lane.
    if (hasBall && this.keys.X.isDown) {
      if (!this.passLaneOn) {
        this.passLaneOn = true;
        this.sound.blip();
      }
      this.passTarget = this.bestPassTarget(a);
    } else if (this.passLaneOn) {
      this.passLaneOn = false;
      if (this.passTarget && hasBall) {
        this.doPass(a, this.passTarget.x, this.passTarget.y, this.passTarget.player);
      }
      this.passTarget = null;
      this.clearLane();
    }
  }

  shoot(pl) {
    const b = this.ball;
    const goalX = LAYOUT.pitch.x + LAYOUT.pitch.w;
    let aimY = LAYOUT.centre.y;
    if (this.cursors.up.isDown || this.keys.W.isDown) aimY -= 70;
    if (this.cursors.down.isDown || this.keys.S.isDown) aimY += 70;
    // R2 power-vs-accuracy: aim scatter grows with charge. A full-power
    // shot can miss the 140px mouth; a placed shot stays true.
    const scatter = this.accTradeoff ? 24 + this.charge * 110 : 24;
    aimY += (this.rng() - 0.5) * scatter;
    const ang = Math.atan2(aimY - b.y, goalX - b.x);
    const speed = 470 + this.charge * 470;
    b.owner = null;
    b.vx = Math.cos(ang) * speed;
    b.vy = Math.sin(ang) * speed;
    b.bend = 0.8;
    b.shot = true;
    b.lastTouch = pl.side;
    this.spBendDir = 0;
    this.sound.kick(0.4 + this.charge * 0.6);
    this.burstPuffs(b.x, b.y, 10);
    this.rings.push({ x: b.x, y: b.y, r: 6, life: 0.35, max: 0.35 });
    this.hitstopT = 0.06; // strike freeze: the hit lands before the ball flies
    this.cameras.main.shake(90, 0.003);
    this.charging = false;
    this.charge = 0;
  }

  bestPassTarget(carrier) {
    let best = null;
    let bestScore = -1e9;
    const goalX = carrier.side === HOME
      ? LAYOUT.pitch.x + LAYOUT.pitch.w : LAYOUT.pitch.x;
    for (const pl of this.players) {
      if (pl.side !== carrier.side || pl === carrier) continue;
      const fwd = carrier.side === HOME ? pl.x : -pl.x;
      let open = 1e9;
      for (const op of this.players) {
        if (op.side === carrier.side) continue;
        open = Math.min(open, dist(pl.x, pl.y, op.x, op.y));
      }
      const dCarrier = dist(pl.x, pl.y, carrier.x, carrier.y);
      const score = fwd * 0.9 + Math.min(open, 220) * 0.8 - dCarrier * 0.35;
      if (score > bestScore) { bestScore = score; best = pl; }
    }
    if (!best) return null;
    const leadX = best.x + best.vx * 0.35 + (carrier.side === HOME ? 22 : -22);
    const leadY = best.y + best.vy * 0.35;
    return { x: clamp(leadX, LAYOUT.pitch.x + 10, LAYOUT.pitch.x + LAYOUT.pitch.w - 10),
      y: clamp(leadY, LAYOUT.pitch.y + 10, LAYOUT.pitch.y + LAYOUT.pitch.h - 10), player: best };
  }

  doPass(from, tx, ty, receiver) {
    const b = this.ball;
    const d = Math.max(40, dist(b.x, b.y, tx, ty));
    const speed = clamp(d * 1.9, 300, 460);
    const ang = Math.atan2(ty - b.y, tx - b.x);
    b.owner = null;
    b.vx = Math.cos(ang) * speed;
    b.vy = Math.sin(ang) * speed;
    b.passReceiver = receiver;
    b.passT = 1.2;
    b.lastTouch = from.side;
    b.shot = false;
    b.bend = 0;
    this.sound.kick(0.35);
  }

  drawPassLane() {
    if (!this.passTarget) return;
    const g = this.fxG;
    const b = this.ball;
    const pulse = 0.55 + 0.35 * Math.sin(this.time.now / 90);
    g.lineStyle(3, PALETTE.yellow, pulse);
    g.lineBetween(b.x, b.y, this.passTarget.x, this.passTarget.y);
    g.lineStyle(2, PALETTE.paper, pulse);
    g.strokeCircle(this.passTarget.x, this.passTarget.y, 14);
  }

  clearLane() {
    // The fx layer is redrawn every frame by the confetti/puff steppers;
    // nothing to clear here beyond the next redraw.
  }

  updateAi(dt) {
    const b = this.ball;
    const p = LAYOUT.pitch;
    const shiftX = clamp((b.x - LAYOUT.centre.x) * 0.22, -90, 90);
    const shiftY = clamp((b.y - LAYOUT.centre.y) * 0.12, -40, 40);
    // Presser: nearest outfield defender of the team without the ball.
    let presser = null;
    if (b.owner) {
      let bd = 1e9;
      for (const pl of this.players) {
        if (pl.side === b.owner.side || pl.role === 'GK' || pl === this.active) continue;
        const d = dist(pl.x, pl.y, b.owner.x, b.owner.y);
        if (d < bd) { bd = d; presser = pl; }
      }
    }
    for (const pl of this.players) {
      if (pl === this.active && !this.selfplay) continue;
      pl.tackleCd = Math.max(0, pl.tackleCd - dt);
      pl.stumble = Math.max(0, pl.stumble - dt);
      // Formation anchors, shifted with the ball — computed first so every
      // branch below can use them in the same frame.
      const [fx, fy] = ANCHOR_R[pl.num - 1];
      const mx = pl.side === HOME ? fx : 1 - fx;
      pl.anchorX = clamp(p.x + mx * p.w + shiftX, p.x + 12, p.x + p.w - 12);
      pl.anchorY = clamp(p.y + fy * p.h + shiftY, p.y + 12, p.y + p.h - 12);
      let tx;
      let ty;
      let speed = AI_SPEED;
      if (pl.role === 'GK') {
        const goalX = pl.side === HOME ? p.x : p.x + p.w;
        const inX = pl.side === HOME ? goalX + 18 : goalX - 18;
        tx = inX;
        ty = clamp(b.y, LAYOUT.goalMouth.top + 12, LAYOUT.goalMouth.bottom - 12);
        // R4 keeper commits: predict the straight-line intercept, lock onto
        // that dive line for 0.45s, re-read only after the lock expires.
        // A straight shot is read and saved; a late bend moves the ball
        // off the committed line.
        pl.diveLock = Math.max(0, (pl.diveLock || 0) - dt);
        if (b.shot && b.owner === null && Math.abs(b.vx) > 420) {
          const towards = (pl.side === HOME && b.vx < 0) || (pl.side === AWAY && b.vx > 0);
          if (towards && dist(b.x, b.y, goalX, b.y) < 520) {
            if (pl.diveLock <= 0) {
              const t = (goalX - b.x) / (b.vx || 1);
              const predY = b.y + b.vy * t;
              pl.diveTy = clamp(predY, LAYOUT.goalMouth.top - 26, LAYOUT.goalMouth.bottom + 26);
              pl.diveLock = 0.45;
            }
            ty = pl.diveTy;
            speed = 350;
          }
        }
        if (!b.shot) pl.diveLock = 0;
      } else if (b.owner === pl) {
        // AI ball carrier (away team only — home carrier is the user).
        pl.aiCd -= dt;
        if (pl.aiCd <= 0) {
          pl.aiCd = 0.25;
          const goalX = pl.side === HOME ? p.x + p.w : p.x;
          const gd = dist(pl.x, pl.y, goalX, LAYOUT.centre.y);
          const nearestDef = this.nearestOpponent(pl);
          if (gd < 300) {
            this.aiShoot(pl);
          } else if (nearestDef && dist(pl.x, pl.y, nearestDef.x, nearestDef.y) < 46) {
            const tgt = this.bestPassTarget(pl);
            if (tgt) this.doPass(pl, tgt.x, tgt.y, tgt.player);
          }
        }
        const goalX = pl.side === HOME ? p.x + p.w : p.x;
        const weave = Math.sin(this.gameT * 3.33 + pl.num) * 40;
        tx = goalX;
        ty = LAYOUT.centre.y + weave;
        speed = 185;
      } else if (b.owner === null) {
        // Loose ball: nearest outfield player of each side chases.
        const nearest = this.nearestToBall(pl.side);
        if (nearest === pl) { tx = b.x; ty = b.y; speed = 200; }
        else { tx = pl.anchorX; ty = pl.anchorY; }
      } else if (b.owner.side !== pl.side) {
        // Defending.
        if (presser === pl) { tx = b.owner.x; ty = b.owner.y; speed = 198; }
        else { tx = pl.anchorX; ty = pl.anchorY; }
      } else {
        // Attacking support.
        tx = pl.anchorX;
        ty = pl.anchorY;
      }
      this.moveToward(pl, tx, ty, speed, dt);
    }
    // Keep the active player's cooldowns ticking too.
    if (this.active) {
      this.active.tackleCd = Math.max(0, this.active.tackleCd - dt);
      this.active.stumble = Math.max(0, this.active.stumble - dt);
    }
  }

  nearestOpponent(pl) {
    let best = null;
    let bd = 1e9;
    for (const op of this.players) {
      if (op.side === pl.side) continue;
      const d = dist(pl.x, pl.y, op.x, op.y);
      if (d < bd) { bd = d; best = op; }
    }
    return best;
  }

  nearestToBall(side) {
    let best = null;
    let bd = 1e9;
    for (const pl of this.players) {
      if (pl.side !== side || pl.role === 'GK') continue;
      const d = dist(pl.x, pl.y, this.ball.x, this.ball.y);
      if (d < bd) { bd = d; best = pl; }
    }
    return best;
  }

  moveToward(pl, tx, ty, speed, dt) {
    const dx = tx - pl.x;
    const dy = ty - pl.y;
    const d = Math.hypot(dx, dy);
    const sp = speed * (pl.stumble > 0 ? 0.45 : 1);
    if (d < 6) { pl.vx = 0; pl.vy = 0; return; }
    pl.vx = (dx / d) * sp;
    pl.vy = (dy / d) * sp;
    pl.x = clamp(pl.x + pl.vx * dt, LAYOUT.pitch.x + 10, LAYOUT.pitch.x + LAYOUT.pitch.w - 10);
    pl.y = clamp(pl.y + pl.vy * dt, LAYOUT.pitch.y + 10, LAYOUT.pitch.y + LAYOUT.pitch.h - 10);
    pl.facing = Math.atan2(pl.vy, pl.vx);
    if (sp > 120) this.spawnRunPuff(pl);
  }

  aiShoot(pl) {
    const b = this.ball;
    const goalX = pl.side === HOME ? LAYOUT.pitch.x + LAYOUT.pitch.w : LAYOUT.pitch.x;
    const gk = this.players.find((q) => q.side !== pl.side && q.role === 'GK');
    // Self-play: aim at the centre and bend away from the keeper (bend ON),
    // or shoot straight at the centre (bend OFF) — the ablation contrast.
    let aimY;
    let chargeFrac = 0.45 + this.rng() * 0.45;
    if (this.selfplay) {
      aimY = LAYOUT.centre.y + (this.rng() - 0.5) * 30;
      chargeFrac = 0.6;
      this.spBendDir = (this.bendOn && gk)
        ? (gk.y < LAYOUT.centre.y ? 1 : -1) : 0;
    } else {
      aimY = LAYOUT.centre.y + (this.rng() - 0.5) * 120;
      this.spBendDir = 0;
    }
    // R2 power-vs-accuracy applies to AI shots too (same scatter rule).
    const scatter = this.accTradeoff ? 24 + chargeFrac * 110 : 24;
    aimY += (this.rng() - 0.5) * scatter;
    const ang = Math.atan2(aimY - b.y, goalX - b.x);
    const speed = 470 + chargeFrac * 470;
    b.owner = null;
    b.vx = Math.cos(ang) * speed;
    b.vy = Math.sin(ang) * speed;
    b.bend = 0.8;
    b.shot = true;
    b.lastTouch = pl.side;
    this.sound.kick(0.7);
    this.burstPuffs(b.x, b.y, 5);
  }

  updateBall(dt) {
    const b = this.ball;
    const p = LAYOUT.pitch;
    const m = LAYOUT.goalMouth;
    if (b.owner) {
      const o = b.owner;
      b.x = o.x + Math.cos(o.facing) * 23;
      b.y = o.y + Math.sin(o.facing) * 23;
      b.vx = o.vx;
      b.vy = o.vy;
      return;
    }
    // Aftertouch bend, first 0.8s of a shot. Human: arrow keys. Self-play:
    // a scripted steer away from the keeper (ablation: bend ON vs OFF).
    if (b.bend > 0) {
      b.bend -= dt;
      if (this.selfplay && b.shot && this.bendOn && this.spBendDir !== 0) {
        b.vy += this.spBendDir * 780 * dt;
      } else {
        if (this.cursors.up.isDown || this.keys.W.isDown) b.vy -= 780 * dt;
        if (this.cursors.down.isDown || this.keys.S.isDown) b.vy += 780 * dt;
      }
    }
    b.passT = Math.max(0, b.passT - dt);
    if (b.passT <= 0) b.passReceiver = null;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const fr = Math.exp(-1.6 * dt);
    b.vx *= fr;
    b.vy *= fr;
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 12) { b.vx = 0; b.vy = 0; }

    // Goal: ball fully crosses the line between the posts.
    if (b.x - LAYOUT.ballR >= p.x + p.w && b.y > m.top && b.y < m.bottom) {
      this.onGoal(HOME, b);
      return;
    }
    if (b.x + LAYOUT.ballR <= p.x && b.y > m.top && b.y < m.bottom) {
      this.onGoal(AWAY, b);
      return;
    }
    // Out of bounds anywhere else: kick-in.
    if (b.x < p.x - 4 || b.x > p.x + p.w + 4 || b.y < p.y - 4 || b.y > p.y + p.h + 4) {
      this.onOutOfBounds();
      return;
    }
    // Keeper / player blocks on fast balls; traps on slow ones.
    for (const pl of this.players) {
      const d = dist(b.x, b.y, pl.x, pl.y);
      if (d < LAYOUT.playerR + LAYOUT.ballR - 2) {
        if (b.passReceiver === pl && speed < 520) { this.possess(pl); return; }
        if (speed < 300) { this.possess(pl); return; }
        // Deflect.
        const nx = (b.x - pl.x) / (d || 1);
        const ny = (b.y - pl.y) / (d || 1);
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 2 * vn * nx * 0.55;
          b.vy -= 2 * vn * ny * 0.55;
          b.vx += (this.rng() - 0.5) * 60;
          b.vy += (this.rng() - 0.5) * 60;
          b.x = pl.x + nx * (LAYOUT.playerR + LAYOUT.ballR);
          b.y = pl.y + ny * (LAYOUT.playerR + LAYOUT.ballR);
          if (pl.role === 'GK') this.sound.kick(0.5);
        }
      }
    }
    // Loose-ball pickup by a nearby player when the ball is slow.
    if (speed < 300) {
      for (const pl of this.players) {
        if (dist(b.x, b.y, pl.x, pl.y) < 20) { this.possess(pl); return; }
      }
    }
  }

  possess(pl) {
    const b = this.ball;
    b.owner = pl;
    b.vx = 0;
    b.vy = 0;
    b.passReceiver = null;
    b.shot = false;
    b.bend = 0;
    b.lastTouch = pl.side;
    if (pl.side === HOME) this.active = pl;
  }

  checkTackles(dt) {
    const b = this.ball;
    if (!b.owner) return;
    const carrier = b.owner;
    for (const pl of this.players) {
      if (pl.side === carrier.side || pl.tackleCd > 0) continue;
      if (dist(pl.x, pl.y, carrier.x, carrier.y) < 17) {
        // Poke the ball loose.
        const ang = Math.atan2(b.y - pl.y, b.x - pl.x) + (this.rng() - 0.5) * 0.8;
        b.owner = null;
        b.vx = Math.cos(ang) * 230;
        b.vy = Math.sin(ang) * 230;
        b.lastTouch = pl.side;
        carrier.stumble = 0.4;
        pl.tackleCd = 0.6;
        this.sound.kick(0.3);
        this.burstPuffs(b.x, b.y, 4);
        return;
      }
    }
  }

  onGoal(side, b) {
    this.lastScorerSide = side;
    if (side === HOME) this.homeScore += 1;
    else this.awayScore += 1;
    const scorer = b.lastTouch === side
      ? this.players.find((q) => q.side === side && q.role === 'FW') || this.nearestToBall(side)
      : this.players.find((q) => q.side === side && q.role === 'FW');
    this.scorer = scorer;
    this.state = 'goal';
    this.goalT = 2.5;
    this.updateHud();
    this.showGoalBanner(scorer, false);
    this.spawnConfetti(b.x, b.y);
    this.rings.push({ x: b.x, y: b.y, r: 8, life: 0.5, max: 0.5 });
    this.cameras.main.shake(220, 0.008);
    this.sound.cheer();
    this.sound.whistle(1);
  }

  onOutOfBounds() {
    const b = this.ball;
    const p = LAYOUT.pitch;
    // Nearest spot on the boundary, just inside.
    b.x = clamp(b.x, p.x + 14, p.x + p.w - 14);
    b.y = clamp(b.y, p.y + 14, p.y + p.h - 14);
    b.vx = 0;
    b.vy = 0;
    b.shot = false;
    b.bend = 0;
    b.passReceiver = null;
    const takerSide = b.lastTouch === HOME ? AWAY : HOME;
    const taker = this.nearestToBall(takerSide) || this.players.find((q) => q.side === takerSide && q.role === 'MF');
    taker.x = clamp(b.x + (takerSide === HOME ? -22 : 22), p.x + 12, p.x + p.w - 12);
    taker.y = clamp(b.y, p.y + 12, p.y + p.h - 12);
    this.possess(taker);
    this.state = 'kickin';
    this.kickinT = 0.9;
    this.kickinText.setVisible(true);
    this.sound.blip();
  }

  // ---------- effects ----------

  spawnRunPuff(pl) {
    if (this.time.now - (pl.lastPuff || 0) < 130) return;
    pl.lastPuff = this.time.now;
    this.puffs.push({ x: pl.x - Math.cos(pl.facing) * 10, y: pl.y - Math.sin(pl.facing) * 10 + 8, r: 3, life: 0.45, max: 0.45 });
  }

  burstPuffs(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.puffs.push({
        x: x + (this.rng() - 0.5) * 16, y: y + (this.rng() - 0.5) * 16,
        r: 3 + this.rng() * 3, life: 0.4, max: 0.4,
      });
    }
  }

  stepPuffs(dt) {
    const g = this.fxG;
    for (const pf of this.puffs) pf.life -= dt;
    this.puffs = this.puffs.filter((pf) => pf.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    // Redrawn together with confetti below in drawFx.
    this.drawFx();
  }

  spawnConfetti(x, y) {
    this.confetti = [];
    for (let i = 0; i < 220; i++) {
      const ang = this.rng() * Math.PI * 2;
      const sp = 120 + this.rng() * 400;
      const streamer = this.rng() < 0.3;
      this.confetti.push({
        x: x + (this.rng() - 0.5) * 120,
        y: y + (this.rng() - 0.5) * 60,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 140 - this.rng() * 260,
        rot: this.rng() * Math.PI * 2,
        rotV: (this.rng() - 0.5) * 14,
        w: streamer ? 12 : 5 + this.rng() * 3,
        h: streamer ? 2.5 : 3 + this.rng() * 2,
        color: CONFETTI_COLORS[Math.floor(this.rng() * CONFETTI_COLORS.length)],
        floorY: Math.min(650, y + 60 + this.rng() * 130),
        settled: false,
        settleT: 0,
        phase: this.rng() * Math.PI * 2,
        flutter: streamer ? 90 : 45,
        alpha: 1,
      });
    }
  }

  stepConfetti(dt) {
    for (const c of this.confetti) {
      if (c.settled) {
        c.settleT += dt;
        if (c.settleT > 1.0) c.alpha = Math.max(0, 1 - (c.settleT - 1.0) / 0.8);
        continue;
      }
      c.vy += 520 * dt;
      c.vx *= (1 - 0.5 * dt);
      c.x += c.vx * dt + Math.sin(this.time.now / 160 + c.phase) * c.flutter * dt;
      c.y += c.vy * dt;
      c.rot += c.rotV * dt;
      if (c.y >= c.floorY) {
        c.y = c.floorY;
        c.settled = true;
        c.vx = 0;
        c.vy = 0;
      }
    }
    this.drawFx();
  }

  drawFx() {
    const g = this.fxG;
    g.clear();
    // Puffs.
    for (const pf of this.puffs) {
      const a = 0.35 * (pf.life / pf.max);
      g.fillStyle(PALETTE.paper, a);
      g.fillCircle(pf.x, pf.y, pf.r + (1 - pf.life / pf.max) * 6);
    }
    // Shock rings: white flash, then a ring races outward along the
    // ground (pixelfx fire-ring / small-explosion pattern, adapted to the
    // game's vector fx layer — no drop-in Phaser effect exists).
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      g.lineStyle(1 + 4 * (1 - k), PALETTE.white, 0.9 * (1 - k));
      g.strokeCircle(r.x, r.y, r.r + k * 46);
    }
    // Confetti: rotated rectangles via fillPoints.
    for (const c of this.confetti) {
      if (c.alpha <= 0) continue;
      const hw = c.w / 2;
      const hh = c.h / 2;
      const cos = Math.cos(c.rot);
      const sin = Math.sin(c.rot);
      const pts = [
        { x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh },
      ].map((pt) => ({ x: c.x + pt.x * cos - pt.y * sin, y: c.y + pt.x * sin + pt.y * cos }));
      g.fillStyle(c.color, c.alpha);
      g.fillPoints(pts, true);
    }
  }

  stepTrail(dt) {
    const b = this.ball;
    const speed = Math.hypot(b.vx, b.vy);
    if (!b.owner && speed > 260) {
      this.trail.push({ x: b.x, y: b.y, life: 0.28, max: 0.28 });
    }
    for (const t of this.trail) t.life -= dt;
    this.trail = this.trail.filter((t) => t.life > 0);
    const g = this.trailG;
    g.clear();
    for (const t of this.trail) {
      // Shots leave a hot orange trail; passes and loose balls stay white.
      g.fillStyle(this.ball.shot ? PALETTE.orange : PALETTE.white, 0.3 * (t.life / t.max));
      g.fillCircle(t.x, t.y, 2 + 5 * (t.life / t.max));
    }
  }

  // Crowd wave: during a goal the stands jump. Deterministic per index so
  // a staged render is stable; driven by the clock when live.
  drawCheer() {
    const g = this.cheerG;
    g.clear();
    this.cheerDrawn = true;
    const t = this.time.now / 110;
    for (let i = 0; i < 90; i++) {
      const x = 20 + ((i * 137) % 1240);
      const jump = Math.abs(Math.sin(t + i * 1.31)) * 4;
      const c = DOT_COLORS[i % DOT_COLORS.length];
      g.fillStyle(c, 1);
      g.fillCircle(x, 26 - jump, 2.6);
      g.fillCircle(x, 694 - jump, 2.6);
    }
  }

  // ---------- per-frame visual sync ----------

  syncVisuals() {
    if (this.state === 'goal') this.drawCheer();
    else if (this.cheerDrawn) { this.cheerG.clear(); this.cheerDrawn = false; }
    for (const pl of this.players) {
      // Pixel facing: quantize to a pre-drawn direction frame; running
      // alternates the two leg frames, standing uses the still frame.
      // No runtime rotation or fractional scale on the sprite (pixel rules).
      // Goal scorer celebrates with a hop instead of standing still.
      const sp = Math.hypot(pl.vx, pl.vy);
      const dir = quantizeFacing(pl.facing);
      let yOff = 0;
      let frame;
      if (this.state === 'goal' && pl === this.scorer) {
        yOff = -Math.abs(Math.sin(this.time.now / 130)) * 7;
        frame = Math.floor(this.time.now / 130) % 2;
      } else {
        frame = sp > 40 ? (Math.floor(this.time.now / 140) % 2) : 0;
      }
      pl.container.setPosition(Math.round(pl.x), Math.round(pl.y + yOff));
      pl.image.setFrame(dir * 2 + frame);
      const isActive = this.active === pl;
      const charge = isActive && this.charging ? this.charge : 0;
      drawPlayerRing(pl.ringG, isActive, charge);
    }
    this.ball.container.setPosition(Math.round(this.ball.x), Math.round(this.ball.y));
  }
}
