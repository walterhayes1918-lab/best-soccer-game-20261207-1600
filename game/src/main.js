// main.js — Phaser boot for Sunday Derby.
// Fixed base resolution 1280x720, arcade physics, roundPixels on,
// pixel-art render flags on, one consistent FIT scale.

import Phaser from 'phaser';
import { SoccerScene } from './game.js';

const config = {
  type: Phaser.AUTO,
  width: 1280,
  height: 720,
  backgroundColor: '#FFFCF0',
  parent: 'game',
  physics: {
    default: 'arcade',
  },
  render: {
    pixelArt: true,
    roundPixels: true,
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [SoccerScene],
};

new Phaser.Game(config);
