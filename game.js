(() => {
  'use strict';

  // Logical 16:9 playfield coordinates
  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 540;
  const COURT_TOP = 8;
  const COURT_BOTTOM = LOGICAL_HEIGHT - 8;

  const PADDLE_WIDTH = 14;
  const PADDLE_HEIGHT = 96;
  const PADDLE_OFFSET_X = 32;
  const PADDLE_SPEED = 560; // px/s for keyboard
  const PADDLE_MARGIN_Y = COURT_TOP + 4;
  const PADDLE_MAX_Y = COURT_BOTTOM - 4 - PADDLE_HEIGHT;

  const BALL_RADIUS = 9;
  const BASE_BALL_SPEED = 470;
  const SPEED_INCREMENT = 34;
  const MAX_BALL_SPEED = 1020;
  const MAX_BOUNCE_ANGLE = (56 * Math.PI) / 180;
  const TRAIL_LENGTH = 14;

  const WIN_SCORE = 11;
  const WIN_LEAD = 2;

  const COLORS = {
    bg: '#000000',
    cyan: '#00f5ff',
    magenta: '#ff00e5',
    white: '#ffffff',
    line: 'rgba(255, 255, 255, 0.24)',
    rail: 'rgba(255, 255, 255, 0.16)',
  };

  const AI_CONFIGS = {
    easy: {
      maxSpeed: 310,
      reactionInterval: 0.24,
      errorRange: 54,
      returnCenterFactor: 0.45,
      predictWalls: false,
    },
    medium: {
      maxSpeed: 475,
      reactionInterval: 0.13,
      errorRange: 26,
      returnCenterFactor: 0.7,
      predictWalls: true,
    },
    hard: {
      maxSpeed: 690,
      reactionInterval: 0.055,
      errorRange: 9,
      returnCenterFactor: 0.9,
      predictWalls: true,
    },
  };

  // DOM Elements
  const canvasContainer = document.getElementById('canvas-container');
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  const hudBar = document.getElementById('hud-bar');
  const pauseBtn = document.getElementById('pause-btn');
  const soundBtn = document.getElementById('sound-btn');
  const soundOnIcon = document.getElementById('sound-on-icon');
  const soundOffIcon = document.getElementById('sound-off-icon');

  const startOverlay = document.getElementById('start-overlay');
  const pauseOverlay = document.getElementById('pause-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');

  const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
  const diffButtons = Array.from(document.querySelectorAll('[data-diff]'));
  const difficultyGroup = document.getElementById('difficulty-group');
  const p2Legend = document.getElementById('p2-legend');

  const startBtn = document.getElementById('start-btn');
  const resumeBtn = document.getElementById('resume-btn');
  const restartBtn = document.getElementById('restart-btn');
  const menuPauseBtn = document.getElementById('menu-pause-btn');
  const playAgainBtn = document.getElementById('play-again-btn');
  const menuOverBtn = document.getElementById('menu-over-btn');

  const pauseScoreEl = document.getElementById('pause-score');
  const winnerTitleEl = document.getElementById('winner-title');
  const finalScoreEl = document.getElementById('final-score');

  // Web Audio Synthesizer (unlocked on first user interaction)
  const audio = {
    ctx: null,
    muted: false,
    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },
    playTone({ freq = 440, endFreq = null, type = 'square', duration = 0.08, gain = 0.12, delay = 0 }) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const vol = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
      }

      vol.gain.setValueAtTime(0.0001, now);
      vol.gain.linearRampToValueAtTime(gain, now + 0.006);
      vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(vol);
      vol.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    },
    paddleHit(speed) {
      const ratio = (speed - BASE_BALL_SPEED) / (MAX_BALL_SPEED - BASE_BALL_SPEED);
      const baseFreq = 380 + Math.max(0, Math.min(1, ratio)) * 220;
      this.playTone({ freq: baseFreq, endFreq: baseFreq * 1.25, type: 'square', duration: 0.065, gain: 0.1 });
    },
    wallHit() {
      this.playTone({ freq: 220, endFreq: 165, type: 'triangle', duration: 0.055, gain: 0.1 });
    },
    score(scoredByP1) {
      if (scoredByP1) {
        this.playTone({ freq: 523.25, type: 'square', duration: 0.09, gain: 0.1, delay: 0 });
        this.playTone({ freq: 659.25, type: 'square', duration: 0.12, gain: 0.1, delay: 0.08 });
      } else {
        this.playTone({ freq: 349.23, type: 'sawtooth', duration: 0.1, gain: 0.09, delay: 0 });
        this.playTone({ freq: 246.94, type: 'sawtooth', duration: 0.16, gain: 0.09, delay: 0.09 });
      }
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this.playTone({ freq: n, type: 'square', duration: 0.14, gain: 0.1, delay: idx * 0.09 });
      });
    },
    click() {
      this.playTone({ freq: 620, endFreq: 760, type: 'triangle', duration: 0.04, gain: 0.07 });
    },
  };

  // Game State
  const state = {
    screen: 'start', // 'start' | 'playing' | 'paused' | 'gameover'
    mode: '1p',      // '1p' | '2p'
    difficulty: 'medium', // 'easy' | 'medium' | 'hard'
    serveTimer: 0,
    nextServeDir: 1,
    shakeTime: 0,
    shakeIntensity: 0,
    statusBanner: '',
    statusTimer: 0,
    lastFrameTime: 0,
  };

  const p1 = {
    x: PADDLE_OFFSET_X,
    y: (LOGICAL_HEIGHT - PADDLE_HEIGHT) / 2,
    width: PADDLE_WIDTH,
    height: PADDLE_HEIGHT,
    score: 0,
    flash: 0,
  };

  const p2 = {
    x: LOGICAL_WIDTH - PADDLE_OFFSET_X - PADDLE_WIDTH,
    y: (LOGICAL_HEIGHT - PADDLE_HEIGHT) / 2,
    width: PADDLE_WIDTH,
    height: PADDLE_HEIGHT,
    score: 0,
    flash: 0,
  };

  const ball = {
    x: LOGICAL_WIDTH / 2,
    y: LOGICAL_HEIGHT / 2,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
    speed: BASE_BALL_SPEED,
    trail: [],
  };

  const aiState = {
    targetY: LOGICAL_HEIGHT / 2,
    reactionTimer: 0,
    noiseOffset: 0,
  };

  const particles = [];

  // Input Tracking
  const keys = new Set();
  const touchState = {
    leftId: null,
    rightId: null,
  };
  let mouseDragActive = false;

  // Helpers
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function clientToLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const safeW = rect.width || 1;
    const safeH = rect.height || 1;
    return {
      x: ((clientX - rect.left) / safeW) * LOGICAL_WIDTH,
      y: ((clientY - rect.top) / safeH) * LOGICAL_HEIGHT,
      rect,
    };
  }

  function movePaddleCentered(paddle, logicalY) {
    paddle.y = clamp(logicalY - paddle.height / 2, PADDLE_MARGIN_Y, PADDLE_MAX_Y);
  }

  // Responsive HiDPI Canvas Sizing
  function resizeCanvas() {
    const cw = canvasContainer.clientWidth || window.innerWidth;
    const ch = canvasContainer.clientHeight || window.innerHeight;
    const targetAspect = LOGICAL_WIDTH / LOGICAL_HEIGHT;
    const containerAspect = cw / ch;

    let cssW;
    let cssH;
    if (containerAspect > targetAspect) {
      cssH = ch;
      cssW = Math.floor(ch * targetAspect);
    } else {
      cssW = cw;
      cssH = Math.floor(cw / targetAspect);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  // Particle & Shake Effects
  function spawnParticles(x, y, color, count = 14, baseSpeed = 240, spreadDir = 0) {
    for (let i = 0; i < count; i++) {
      let angle;
      if (spreadDir !== 0) {
        const baseAngle = spreadDir > 0 ? 0 : Math.PI;
        angle = baseAngle + (Math.random() - 0.5) * 1.9;
      } else {
        angle = Math.random() * Math.PI * 2;
      }
      const speed = baseSpeed * (0.35 + Math.random() * 0.85);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.28 + Math.random() * 0.25,
        maxLife: 0.53,
        size: 2 + Math.random() * 3,
        color,
      });
    }
  }

  function triggerShake(intensity = 9, duration = 0.24) {
    state.shakeIntensity = intensity;
    state.shakeTime = duration;
  }

  // Serve & Match Lifecycle
  function resetPositions() {
    p1.y = (LOGICAL_HEIGHT - PADDLE_HEIGHT) / 2;
    p2.y = (LOGICAL_HEIGHT - PADDLE_HEIGHT) / 2;
    p1.flash = 0;
    p2.flash = 0;
    aiState.targetY = LOGICAL_HEIGHT / 2;
    aiState.reactionTimer = 0;
    aiState.noiseOffset = 0;
    touchState.leftId = null;
    touchState.rightId = null;
    mouseDragActive = false;
  }

  function prepareServe(direction) {
    ball.x = LOGICAL_WIDTH / 2;
    ball.y = LOGICAL_HEIGHT / 2;
    ball.speed = BASE_BALL_SPEED;
    ball.trail = [];

    const angle = (Math.random() * 2 - 1) * (28 * Math.PI / 180);
    ball.vx = Math.cos(angle) * ball.speed * direction;
    ball.vy = Math.sin(angle) * ball.speed;

    state.nextServeDir = direction;
    state.serveTimer = 0.55;
  }

  function updateScoreStatusBanner() {
    if (p1.score >= 10 && p2.score >= 10) {
      if (p1.score === p2.score) {
        state.statusBanner = 'DEUCE';
        state.statusTimer = 1.6;
      } else {
        state.statusBanner = p1.score > p2.score ? 'P1 ADVANTAGE' : (state.mode === '1p' ? 'AI ADVANTAGE' : 'P2 ADVANTAGE');
        state.statusTimer = 1.6;
      }
    } else if (p1.score === 10 || p2.score === 10) {
      state.statusBanner = 'MATCH POINT';
      state.statusTimer = 1.6;
    }
  }

  function setScreen(nextScreen) {
    state.screen = nextScreen;
    startOverlay.classList.toggle('active', nextScreen === 'start');
    startOverlay.setAttribute('aria-hidden', String(nextScreen !== 'start'));

    pauseOverlay.classList.toggle('active', nextScreen === 'paused');
    pauseOverlay.setAttribute('aria-hidden', String(nextScreen !== 'paused'));

    gameoverOverlay.classList.toggle('active', nextScreen === 'gameover');
    gameoverOverlay.setAttribute('aria-hidden', String(nextScreen !== 'gameover'));

    hudBar.classList.toggle('hidden', nextScreen === 'start' || nextScreen === 'gameover');

    if (nextScreen === 'paused') {
      pauseScoreEl.textContent = `${p1.score} — ${p2.score}`;
    }
  }

  function startNewMatch() {
    audio.unlock();
    audio.click();
    p1.score = 0;
    p2.score = 0;
    particles.length = 0;
    state.statusBanner = '';
    state.statusTimer = 0;
    state.shakeTime = 0;
    resetPositions();
    prepareServe(Math.random() < 0.5 ? 1 : -1);
    setScreen('playing');
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
  }

  function togglePause() {
    if (state.screen === 'playing') {
      audio.click();
      touchState.leftId = null;
      touchState.rightId = null;
      mouseDragActive = false;
      setScreen('paused');
    } else if (state.screen === 'paused') {
      audio.unlock();
      audio.click();
      setScreen('playing');
    }
  }

  function finishMatch(p1Won) {
    setScreen('gameover');
    audio.win();
    if (p1Won) {
      winnerTitleEl.textContent = 'PLAYER 1 WINS!';
      winnerTitleEl.className = 'overlay-heading cyan-glow';
    } else {
      winnerTitleEl.textContent = state.mode === '1p' ? 'AI WINS!' : 'PLAYER 2 WINS!';
      winnerTitleEl.className = 'overlay-heading magenta-glow';
    }
    finalScoreEl.textContent = `${p1.score} — ${p2.score}`;
  }

  // AI Logic with reaction delays & realistic tracking error
  function predictBallYAtRightPaddle() {
    if (ball.vx <= 0) return LOGICAL_HEIGHT / 2;
    const targetX = p2.x - ball.radius;
    const dist = targetX - ball.x;
    if (dist <= 0) return ball.y;

    const t = dist / ball.vx;
    let projectedY = ball.y + ball.vy * t;

    const minY = COURT_TOP + ball.radius;
    const maxY = COURT_BOTTOM - ball.radius;
    const span = maxY - minY;

    if (span <= 0) return LOGICAL_HEIGHT / 2;

    // Reflect projectedY inside court walls
    let normalized = projectedY - minY;
    const period = span * 2;
    normalized = ((normalized % period) + period) % period;
    if (normalized > span) {
      normalized = period - normalized;
    }
    return minY + normalized;
  }

  function updateAI(dt) {
    const cfg = AI_CONFIGS[state.difficulty];
    aiState.reactionTimer -= dt;

    if (aiState.reactionTimer <= 0) {
      aiState.reactionTimer = cfg.reactionInterval * (0.85 + Math.random() * 0.3);
      aiState.noiseOffset = (Math.random() * 2 - 1) * cfg.errorRange;

      if (ball.vx > 0) {
        const aimY = cfg.predictWalls ? predictBallYAtRightPaddle() : ball.y;
        aiState.targetY = aimY + aiState.noiseOffset;
      } else {
        const centerY = LOGICAL_HEIGHT / 2;
        aiState.targetY = centerY + (ball.y - centerY) * (1 - cfg.returnCenterFactor) + aiState.noiseOffset * 0.5;
      }
    }

    const paddleCenter = p2.y + p2.height / 2;
    const diff = aiState.targetY - paddleCenter;
    if (Math.abs(diff) > 4) {
      const step = clamp(diff, -cfg.maxSpeed * dt, cfg.maxSpeed * dt);
      p2.y = clamp(p2.y + step, PADDLE_MARGIN_Y, PADDLE_MAX_Y);
    }
  }

  // Physics Step (sub-stepped + swept collision to prevent tunneling)
  function updatePhysics(dt) {
    // Keyboard movement
    if (keys.has('KeyW')) {
      p1.y = clamp(p1.y - PADDLE_SPEED * dt, PADDLE_MARGIN_Y, PADDLE_MAX_Y);
    }
    if (keys.has('KeyS')) {
      p1.y = clamp(p1.y + PADDLE_SPEED * dt, PADDLE_MARGIN_Y, PADDLE_MAX_Y);
    }

    if (state.mode === '2p') {
      if (keys.has('ArrowUp')) {
        p2.y = clamp(p2.y - PADDLE_SPEED * dt, PADDLE_MARGIN_Y, PADDLE_MAX_Y);
      }
      if (keys.has('ArrowDown')) {
        p2.y = clamp(p2.y + PADDLE_SPEED * dt, PADDLE_MARGIN_Y, PADDLE_MAX_Y);
      }
    } else {
      updateAI(dt);
    }

    // Decay visual timers
    p1.flash = Math.max(0, p1.flash - dt * 4);
    p2.flash = Math.max(0, p2.flash - dt * 4);
    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
    }
    if (state.statusTimer > 0) {
      state.statusTimer = Math.max(0, state.statusTimer - dt);
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
      pt.life -= dt;
      if (pt.life <= 0) {
        particles.splice(i, 1);
      }
    }

    // Serve delay before ball launches
    if (state.serveTimer > 0) {
      state.serveTimer = Math.max(0, state.serveTimer - dt);
      return;
    }

    // Record motion trail
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > TRAIL_LENGTH) {
      ball.trail.shift();
    }

    const totalDist = Math.hypot(ball.vx, ball.vy) * dt;
    const subSteps = Math.max(1, Math.ceil(totalDist / (ball.radius * 0.45)));
    const subDt = dt / subSteps;

    const minY = COURT_TOP + ball.radius;
    const maxY = COURT_BOTTOM - ball.radius;
    const p1FaceX = p1.x + p1.width;
    const p2FaceX = p2.x;

    for (let s = 0; s < subSteps; s++) {
      const prevX = ball.x;
      const prevY = ball.y;
      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;

      // Top / bottom wall bounce
      if (ball.y <= minY) {
        ball.y = minY + (minY - ball.y);
        ball.vy = Math.abs(ball.vy);
        audio.wallHit();
        spawnParticles(ball.x, COURT_TOP + 2, COLORS.white, 6, 150);
      } else if (ball.y >= maxY) {
        ball.y = maxY - (ball.y - maxY);
        ball.vy = -Math.abs(ball.vy);
        audio.wallHit();
        spawnParticles(ball.x, COURT_BOTTOM - 2, COLORS.white, 6, 150);
      }

      // Swept collision with Left Paddle (Player 1)
      if (ball.vx < 0) {
        const contactX = p1FaceX + ball.radius;
        const crossedFace = prevX >= contactX - 2 && ball.x <= contactX;
        const overlappingBody =
          ball.x - ball.radius <= p1FaceX &&
          ball.x + ball.radius >= p1.x &&
          ball.y + ball.radius >= p1.y &&
          ball.y - ball.radius <= p1.y + p1.height;

        if (crossedFace || overlappingBody) {
          const denom = prevX - ball.x;
          const t = crossedFace && Math.abs(denom) > 0.0001 ? clamp((prevX - contactX) / denom, 0, 1) : 1;
          const hitY = prevY + (ball.y - prevY) * t;

          if (hitY >= p1.y - ball.radius * 0.9 && hitY <= p1.y + p1.height + ball.radius * 0.9) {
            ball.x = contactX + 0.5;
            ball.y = clamp(hitY, minY, maxY);

            const paddleCenter = p1.y + p1.height / 2;
            const relOffset = clamp((hitY - paddleCenter) / (p1.height / 2), -1, 1);
            const bounceAngle = relOffset * MAX_BOUNCE_ANGLE;

            ball.speed = Math.min(MAX_BALL_SPEED, ball.speed + SPEED_INCREMENT);
            ball.vx = Math.cos(bounceAngle) * ball.speed;
            ball.vy = Math.sin(bounceAngle) * ball.speed;

            p1.flash = 1;
            audio.paddleHit(ball.speed);
            spawnParticles(p1FaceX, ball.y, COLORS.cyan, 16, 280, 1);
            continue;
          }
        }
      }

      // Swept collision with Right Paddle (Player 2 / AI)
      if (ball.vx > 0) {
        const contactX = p2FaceX - ball.radius;
        const crossedFace = prevX <= contactX + 2 && ball.x >= contactX;
        const overlappingBody =
          ball.x + ball.radius >= p2FaceX &&
          ball.x - ball.radius <= p2.x + p2.width &&
          ball.y + ball.radius >= p2.y &&
          ball.y - ball.radius <= p2.y + p2.height;

        if (crossedFace || overlappingBody) {
          const denom = ball.x - prevX;
          const t = crossedFace && Math.abs(denom) > 0.0001 ? clamp((contactX - prevX) / denom, 0, 1) : 1;
          const hitY = prevY + (ball.y - prevY) * t;

          if (hitY >= p2.y - ball.radius * 0.9 && hitY <= p2.y + p2.height + ball.radius * 0.9) {
            ball.x = contactX - 0.5;
            ball.y = clamp(hitY, minY, maxY);

            const paddleCenter = p2.y + p2.height / 2;
            const relOffset = clamp((hitY - paddleCenter) / (p2.height / 2), -1, 1);
            const bounceAngle = relOffset * MAX_BOUNCE_ANGLE;

            ball.speed = Math.min(MAX_BALL_SPEED, ball.speed + SPEED_INCREMENT);
            ball.vx = -Math.cos(bounceAngle) * ball.speed;
            ball.vy = Math.sin(bounceAngle) * ball.speed;

            p2.flash = 1;
            audio.paddleHit(ball.speed);
            spawnParticles(p2FaceX, ball.y, COLORS.magenta, 16, 280, -1);
            continue;
          }
        }
      }

      // Goal Check
      if (ball.x + ball.radius < 0) {
        p2.score += 1;
        triggerShake(10, 0.26);
        spawnParticles(12, clamp(ball.y, 40, LOGICAL_HEIGHT - 40), COLORS.magenta, 28, 360, 1);
        audio.score(false);
        if (p2.score >= WIN_SCORE && p2.score - p1.score >= WIN_LEAD) {
          finishMatch(false);
        } else {
          updateScoreStatusBanner();
          prepareServe(-1);
        }
        break;
      }

      if (ball.x - ball.radius > LOGICAL_WIDTH) {
        p1.score += 1;
        triggerShake(10, 0.26);
        spawnParticles(LOGICAL_WIDTH - 12, clamp(ball.y, 40, LOGICAL_HEIGHT - 40), COLORS.cyan, 28, 360, -1);
        audio.score(true);
        if (p1.score >= WIN_SCORE && p1.score - p2.score >= WIN_LEAD) {
          finishMatch(true);
        } else {
          updateScoreStatusBanner();
          prepareServe(1);
        }
        break;
      }
    }
  }

  // Rendering
  function drawPaddle(paddle, color) {
    ctx.save();
    const glow = 16 + paddle.flash * 22;
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
    ctx.fillStyle = paddle.flash > 0.25 ? '#ffffff' : color;

    const r = 6;
    const { x, y, width: w, height: h } = paddle;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function render() {
    const scaleX = canvas.width / LOGICAL_WIDTH;
    const scaleY = canvas.height / LOGICAL_HEIGHT;

    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // Pure black background
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Apply brief screen shake on scoring
    ctx.save();
    if (state.shakeTime > 0) {
      const mag = state.shakeIntensity * (state.shakeTime / 0.26);
      const sx = (Math.random() * 2 - 1) * mag;
      const sy = (Math.random() * 2 - 1) * mag;
      ctx.translate(sx, sy);
    }

    // Top and bottom subtle neon court rails
    ctx.fillStyle = COLORS.rail;
    ctx.fillRect(0, COURT_TOP - 2, LOGICAL_WIDTH, 2);
    ctx.fillRect(0, COURT_BOTTOM, LOGICAL_WIDTH, 2);

    // Dashed center line
    ctx.save();
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 14]);
    ctx.beginPath();
    ctx.moveTo(LOGICAL_WIDTH / 2, COURT_TOP + 6);
    ctx.lineTo(LOGICAL_WIDTH / 2, COURT_BOTTOM - 6);
    ctx.stroke();
    ctx.restore();

    // Scoreboard
    ctx.save();
    ctx.font = 'bold 58px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    ctx.fillStyle = COLORS.cyan;
    ctx.shadowColor = COLORS.cyan;
    ctx.shadowBlur = 14;
    ctx.fillText(String(p1.score), LOGICAL_WIDTH / 2 - 96, 26);

    ctx.fillStyle = COLORS.magenta;
    ctx.shadowColor = COLORS.magenta;
    ctx.shadowBlur = 14;
    ctx.fillText(String(p2.score), LOGICAL_WIDTH / 2 + 96, 26);

    // Subtle Deuce / Match Point indicator
    if (state.statusTimer > 0 && state.statusBanner) {
      ctx.font = 'bold 14px "Courier New", Courier, monospace';
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#ffffff';
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, state.statusTimer)})`;
      ctx.fillText(state.statusBanner, LOGICAL_WIDTH / 2, 96);
    }
    ctx.restore();

    // Ball motion trail
    for (let i = 0; i < ball.trail.length; i++) {
      const pt = ball.trail[i];
      const progress = (i + 1) / (ball.trail.length + 1);
      const r = ball.radius * (0.35 + progress * 0.55);
      ctx.fillStyle = `rgba(255, 255, 255, ${progress * 0.36})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Particles
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.shadowColor = pt.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Paddles
    drawPaddle(p1, COLORS.cyan);
    drawPaddle(p2, COLORS.magenta);

    // Crisp White Ball
    ctx.save();
    const servePulse = state.serveTimer > 0 ? 0.55 + 0.45 * Math.sin(state.serveTimer * 24) : 1;
    ctx.globalAlpha = servePulse;
    ctx.fillStyle = COLORS.white;
    ctx.shadowColor = COLORS.white;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  // Main Animation Loop
  function gameLoop(timestamp) {
    if (!state.lastFrameTime) {
      state.lastFrameTime = timestamp;
    }
    const rawDt = (timestamp - state.lastFrameTime) / 1000;
    state.lastFrameTime = timestamp;
    const dt = Math.min(rawDt, 0.05);

    if (state.screen === 'playing') {
      updatePhysics(dt);
    }

    render();
    requestAnimationFrame(gameLoop);
  }

  // UI Event Wiring
  function updateModeUI() {
    modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const is1P = state.mode === '1p';
    difficultyGroup.classList.toggle('disabled', !is1P);
    p2Legend.innerHTML = is1P
      ? '<span class="magenta-text">AI:</span> Auto Opponent'
      : '<span class="magenta-text">P2:</span> &uarr; / &darr; or Drag Right';
  }

  function updateDifficultyUI() {
    diffButtons.forEach((btn) => {
      const active = btn.dataset.diff === state.difficulty;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      state.mode = btn.dataset.mode;
      updateModeUI();
    });
  });

  diffButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      state.difficulty = btn.dataset.diff;
      updateDifficultyUI();
    });
  });

  startBtn.addEventListener('click', startNewMatch);
  playAgainBtn.addEventListener('click', startNewMatch);
  restartBtn.addEventListener('click', startNewMatch);
  resumeBtn.addEventListener('click', togglePause);
  pauseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePause();
  });

  function goToMainMenu() {
    audio.unlock();
    audio.click();
    p1.score = 0;
    p2.score = 0;
    resetPositions();
    prepareServe(1);
    setScreen('start');
  }

  menuPauseBtn.addEventListener('click', goToMainMenu);
  menuOverBtn.addEventListener('click', goToMainMenu);

  soundBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    audio.muted = !audio.muted;
    soundOnIcon.classList.toggle('hidden', audio.muted);
    soundOffIcon.classList.toggle('hidden', !audio.muted);
    if (!audio.muted) {
      audio.click();
    }
  });

  // Keyboard Controls
  window.addEventListener('keydown', (e) => {
    audio.unlock();

    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'Space') {
      if (state.screen === 'playing' || state.screen === 'paused') {
        e.preventDefault();
      }
    }

    keys.add(e.code);

    if (e.repeat) return;

    if (e.code === 'Space') {
      if (state.screen === 'playing' || state.screen === 'paused') {
        togglePause();
      }
    } else if (e.code === 'KeyR') {
      if (state.screen === 'playing' || state.screen === 'paused' || state.screen === 'gameover') {
        startNewMatch();
      }
    } else if (e.code === 'Escape') {
      if (state.screen === 'playing' || state.screen === 'paused') {
        togglePause();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Desktop Mouse Drag on Left Half
  canvasContainer.addEventListener('mousedown', (e) => {
    audio.unlock();
    if (state.screen !== 'playing' || e.button !== 0) return;
    if (e.target.closest('#hud-bar') || e.target.closest('.overlay')) return;

    const pos = clientToLogical(e.clientX, e.clientY);
    if (pos.x < LOGICAL_WIDTH / 2) {
      mouseDragActive = true;
      movePaddleCentered(p1, pos.y);
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!mouseDragActive || state.screen !== 'playing') return;
    const pos = clientToLogical(e.clientX, e.clientY);
    movePaddleCentered(p1, pos.y);
  });

  window.addEventListener('mouseup', () => {
    mouseDragActive = false;
  });

  window.addEventListener('blur', () => {
    keys.clear();
    mouseDragActive = false;
    touchState.leftId = null;
    touchState.rightId = null;
  });

  // Mobile Multi-Touch Controls (using e.touches and touch.identifier)
  canvasContainer.addEventListener('touchstart', (e) => {
    audio.unlock();
    if (state.screen !== 'playing') return;
    if (e.target.closest('#hud-bar') || e.target.closest('.overlay')) return;

    e.preventDefault();

    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const pos = clientToLogical(t.clientX, t.clientY);
      const isLeftHalf = pos.x < LOGICAL_WIDTH / 2;

      if (isLeftHalf && touchState.leftId === null) {
        touchState.leftId = t.identifier;
        movePaddleCentered(p1, pos.y);
      } else if (!isLeftHalf && state.mode === '2p' && touchState.rightId === null) {
        touchState.rightId = t.identifier;
        movePaddleCentered(p2, pos.y);
      }
    }
  }, { passive: false });

  canvasContainer.addEventListener('touchmove', (e) => {
    if (state.screen !== 'playing') return;
    e.preventDefault();

    for (let i = 0; i < e.touches.length; i++) {
      const t = e.touches[i];
      if (t.identifier === touchState.leftId) {
        const pos = clientToLogical(t.clientX, t.clientY);
        movePaddleCentered(p1, pos.y);
      } else if (t.identifier === touchState.rightId && state.mode === '2p') {
        const pos = clientToLogical(t.clientX, t.clientY);
        movePaddleCentered(p2, pos.y);
      }
    }
  }, { passive: false });

  function handleTouchEnd(e) {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === touchState.leftId) {
        touchState.leftId = null;
      }
      if (t.identifier === touchState.rightId) {
        touchState.rightId = null;
      }
    }
  }

  canvasContainer.addEventListener('touchend', handleTouchEnd, { passive: true });
  canvasContainer.addEventListener('touchcancel', handleTouchEnd, { passive: true });

  // Resize & Orientation Listeners
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => {
    setTimeout(resizeCanvas, 80);
  });

  // Init
  updateModeUI();
  updateDifficultyUI();
  resizeCanvas();
  prepareServe(1);
  requestAnimationFrame(gameLoop);
})();
