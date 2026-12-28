// Shorts impact timing and shape, with a bounded background surface for the web game.
const ArenaBackdropImpact = (() => {
  const MIN_LAUNCH_SPEED = 18;
  const ATTACK_MS = 58;
  const RELEASE_MS = 480;
  const HIT = { duration: ATTACK_MS + RELEASE_MS, reach: 2.8, mergeMs: 170 };
  // Every rebound gets a short wave. Merge only its same-tick damage event.
  const REBOUND = { duration: 300, reach: 1.8, mergeMs: 0 };
  const MINOR_GAP_MS = 230;
  const MAX_PULSES = 4;

  const clamp = value => Math.max(0, Math.min(1, value));

  function smooth(value) {
      const t = clamp(value);
      return t * t * (3 - 2 * t);
  }

  function envelope(age, duration) {
      age *= HIT.duration / duration;
      if (age < ATTACK_MS) return smooth(age / ATTACK_MS);
      return 1 - smooth((age - ATTACK_MS) / RELEASE_MS);
  }

  // Follow the foreground's real CSS drift. The quieter rear lattice never deforms.
  function gridLayer(element, width, height) {
      const css = getComputedStyle(element, '::after');
      const cell = parseFloat(css.backgroundSize);
      const line = Math.min(2, cell / 120);
      const drift = element.getAnimations?.({subtree:true}).find(animation =>
          animation.animationName === 'arena-backdrop-drift' &&
          animation.effect?.getTiming().direction === 'normal');
      return {
          cell, line, span: Math.min(cell, width / 4, height / 4),
          ink: css.getPropertyValue('--grid-ink').trim(),
          drift, duration: drift?.effect.getTiming().duration,
          originX: (width + cell + line) / 2, originY: (height + line) / 2
      };
  }

  function drawRipple(ctx, grid, width, height, waves) {
      const { cell, line, span, ink, drift, duration } = grid;
      // The front CSS layer travels two cells left and one up per cycle.
      // Reading its clock avoids computing pseudo-element styles on every hit frame.
      const phase = duration ? (drift.currentTime % duration) / duration : 0;
      const x = grid.originX - 2 * cell * phase, y = grid.originY - cell * phase;
      const stride = Math.max(8, cell / 15);
      const pad = cell * 0.34;
      const path = new Path2D();
      const total = waves.reduce((sum, wave) => sum + wave.level, 0);
      const amplitude = span * 0.18 / Math.max(1, total);

      // A single tapered arc lifts the lines together and settles behind the crest.
      // The small tangential component keeps the bend visible along the arena sides.
      function point(px, py, first) {
          let dx = 0, dy = 0;
          for (let i = 0; i < waves.length; i++) {
              const wave = waves[i];
              const u = px - wave.x, v = py - wave.y;
              const r = Math.sqrt(u * u + v * v + 1);
              const phase = (r - wave.radius) / span;
              if (phase < -2 || phase > 1.1) continue;
              const rise = 1 - smooth(Math.abs(phase) / 1.1);
              const release = 1 - smooth(Math.abs(phase + 1));
              const bend = amplitude * wave.level * (rise - 0.28 * release) / r;
              dx += (u - 0.72 * v) * bend;
              dy += (v + 0.72 * u) * bend;
          }
          if (first) path.moveTo(px + dx, py + dy);
          else path.lineTo(px + dx, py + dy);
      }
      for (let col = x - Math.floor((x + pad) / cell) * cell; col < width + pad; col += cell) {
          for (let row = -pad; row <= height + pad; row += stride) point(col, row, row === -pad);
      }
      for (let row = y - Math.floor((y + pad) / cell) * cell; row < height + pad; row += cell) {
          for (let col = -pad; col <= width + pad; col += stride) point(col, row, col === -pad);
      }

      ctx.lineJoin = 'round';
      ctx.lineWidth = line;
      ctx.strokeStyle = ink;
      ctx.stroke(path);

      // A narrow jade glint follows the curved sections. Transparent stops leave
      // distant lines at rest and keep the title and HUD clear of a full-screen flash.
      for (const wave of waves) {
          if (wave.level < 0.025) continue;
          const crest = wave.radius + amplitude * wave.level;
          const inner = Math.max(0, crest - span * 1.3);
          const outer = crest + span * 1.1;
          const light = ctx.createRadialGradient(wave.x, wave.y, inner, wave.x, wave.y, outer);
          const peak = (crest - inner) / (outer - inner);
          light.addColorStop(0, '#337c6600');
          light.addColorStop(peak * 0.65, '#488f7777');
          light.addColorStop(peak, '#96cdb0');
          light.addColorStop(peak + 0.16, '#62a58088');
          light.addColorStop(1, '#62a58000');
          ctx.lineWidth = line * (1 + 0.7 * wave.level);
          ctx.strokeStyle = light;
          ctx.globalAlpha = wave.level * 0.54 / Math.max(1, total);
          ctx.stroke(path);
      }
      ctx.globalAlpha = 1;
  }

  return class ArenaBackdropImpact {
      constructor(element, arena) {
          this.element = element;
          this.arena = arena;
          this.fighters = new WeakMap();
          this.pulses = [];
          this.lastContact = -Infinity;
          this.reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
      }

      reset() {
          this.fighters = new WeakMap();
          this.pulses.length = 0;
          this.lastContact = -Infinity;
          this.clear();
      }

      clear() {
          if (!this.showing) return;
          this.showing = false;
          this.opacity = null;
          this.element.style.removeProperty('--arena-wave');
          this.element.style.removeProperty('--arena-grid-hit-filter');
      }

      addPulse(start, strength, x, y, profile) {
          this.pulses.push({ start, strength, x, y, ...profile });
          if (this.pulses.length > MAX_PULSES) this.pulses.shift();
      }

      knockbackWall(fighter, now) {
          // Use the point on the struck wall, including the final bounce before recovery.
          const { x, y, radius } = fighter;
          const { width, height } = this.arena;
          const wallX = x <= radius ? 0 : x >= width - radius ? width : x;
          const wallY = y <= radius ? 0 : y >= height - radius ? height : y;
          this.addPulse(now, fighter.bounceCount === 0 ? 0.9 : 0.76, wallX, wallY, REBOUND);
      }

      sample(fighters, hit, now) {
          let strength = hit?.lethal ? 1 : Math.sqrt(clamp((hit?.amount ?? 0) / 16));
          let origin = hit;
          for (const fighter of fighters) {
              const bounces = fighter.knockbackBounces || 0;
              const slide = Math.max(fighter.pistonSlideTimer || 0, fighter.icePistonSlideTimer || 0);
              const sustained = !!(fighter.constantKnockback || fighter.isBoatKnocked || fighter.paintingPushWallSlowdown);
              const pinned = !!fighter.isPinned;
              const shortPush = fighter.chickBlastPush;
              const previous = this.fighters.get(fighter);
              if (previous && !fighter.isDead) {
                  // Count a new launch, not the ongoing slide or each wall bounce.
                  const launched = bounces > previous.bounces || slide > previous.slide ||
                      (sustained && !previous.sustained) || (previous.pinned && !pinned);
                  if (launched) {
                      const speed = Math.hypot(fighter.dx, fighter.dy);
                      if (speed >= MIN_LAUNCH_SPEED) {
                          strength = Math.max(strength, 0.48 + 0.52 * clamp((speed - MIN_LAUNCH_SPEED) / 60));
                          origin ??= fighter;
                      }
                  }
                  if (shortPush && shortPush !== previous.shortPush && shortPush.distance >= 55) {
                      strength = Math.max(strength, 0.48);
                      origin ??= fighter;
                  }
              }
              if (previous) {
                  previous.bounces = bounces;
                  previous.slide = slide;
                  previous.sustained = sustained;
                  previous.pinned = pinned;
                  previous.shortPush = shortPush;
              } else {
                  this.fighters.set(fighter, { bounces, slide, sustained, pinned, shortPush });
              }
          }

          if (!strength) return;
          // Debounce minor damage. Knockback wall impacts have their own short pulse.
          const gap = now - this.lastContact;
          this.lastContact = now;
          if (strength < 0.4 && gap < MINOR_GAP_MS) return;
          const last = this.pulses.at(-1);
          if (last && now - last.start <= last.mergeMs) {
              // Keep the travelling phase when several events describe one impact.
              last.strength = Math.max(last.strength, strength);
              return;
          }
          this.addPulse(now, strength, origin.x, origin.y, HIT);
      }

      invalidate() {
          this.surface = null;
      }

      prepare() {
          if (this.surface || this.reduced?.matches) return;
          const element = this.element;
          const { width, height, left, top } = element.getBoundingClientRect();
          if (!width || !height) return;
          const rect = this.arena.getBoundingClientRect();
          const grid = gridLayer(element, width, height);
          if (!this.canvas) {
              this.canvas = document.createElement('canvas');
              element.append(this.canvas);
          }
          // Only the moving background is downsampled. Keep the arena and HUD crisp.
          const scale = Math.min(1, Math.sqrt(1000000 / (width * height)));
          const w = Math.round(width * scale), h = Math.round(height * scale);
          const canvas = this.canvas;
          if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
          }
          const ctx = canvas.getContext('2d');
          ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
          this.surface = { ctx, grid, rect, width, height, left, top };
      }

      paint(now) {
          // A short wall pulse can expire before the initial strike.
          for (let i = this.pulses.length - 1; i >= 0; i--) {
              const p = this.pulses[i];
              if (now - p.start >= p.duration) this.pulses.splice(i, 1);
          }
          if (!this.pulses.length) return this.clear();
          const element = this.element;
          this.showing = true;
          if (this.reduced?.matches) {
              const level = Math.max(...this.pulses.map(p => p.strength * envelope(now - p.start, p.duration)));
              this.opacity = null;
              this.invalidate();
              element.style.removeProperty('--arena-wave');
              element.style.setProperty('--arena-grid-hit-filter', `brightness(${1 + 0.24 * level})`);
              return;
          }

          this.prepare();
          if (!this.surface) return this.clear();
          const { ctx, grid, rect, width, height, left, top } = this.surface;
          const waves = this.pulses.map(p => {
              const age = now - p.start;
              const x = rect.width * clamp(p.x / this.arena.width);
              const y = rect.height * clamp(p.y / this.arena.height);
              // Start at the first visible line outside the arena, even on a centre hit.
              const edge = Math.min(x, y, rect.width - x, rect.height - y);
              const travel = 1 - (1 - clamp(age / p.duration)) ** 2;
              return {
                  age, duration: p.duration, level: p.strength * envelope(age, p.duration),
                  x: rect.left - left + x, y: rect.top - top + y,
                  radius: edge + grid.span * (0.25 + p.reach * travel)
              };
          });
          ctx.clearRect(0, 0, width, height);
          drawRipple(ctx, grid, width, height, waves);
          const opacity = Math.max(...waves.map(({ age, duration }) => smooth(age / 36) * smooth((duration - age) / 125)));
          if (opacity !== this.opacity) {
              element.style.removeProperty('--arena-grid-hit-filter');
              element.style.setProperty('--arena-wave', opacity);
              this.opacity = opacity;
          }
      }
  };
})();

// Freeze only the drift during hit-stop. The impact wave still travels.
function createGridMotion(element) {
    let animations = null, resumeAt;
    function setRate(rate) {
        for (const animation of animations) {
            // A zero playback rate rewinds CSS animations to frame zero in WebKit.
            if (rate === 0) {
                if (animation.playState !== 'paused') animation.pause();
                continue;
            }
            if (animation.updatePlaybackRate) animation.updatePlaybackRate(rate);
            else animation.playbackRate = rate;
            if (animation.playState === 'paused') animation.play();
        }
    }
    function reset() {
        if (animations) setRate(1);
        animations = null;
    }
    function update(now, stopped) {
        if (stopped) {
            if (animations && resumeAt === null) return;
            animations = element.getAnimations?.({ subtree: true })
                .filter(animation => animation.animationName === 'arena-backdrop-drift') ?? [];
            resumeAt = null;
            setRate(0);
        } else if (animations) {
            resumeAt ??= now;
            const progress = Math.min(1, (now - resumeAt) / 240);
            if (progress === 1) reset();
            else setRate(progress * progress * (3 - 2 * progress));
        }
    }
    return { update, reset };
}
