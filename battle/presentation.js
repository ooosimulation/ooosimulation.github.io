// The curved frame and grid live outside the square used for game physics.
function drawBattleGrid(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(w / 2, h / 2);
  function layer(step, color, offset) {
    ctx.beginPath();
    for (let x = offset % step - Math.ceil(w * .56 / step) * step; x < w; x += step) {
      ctx.moveTo(x * .96, -h / 2);
      ctx.quadraticCurveTo(x * 1.04, 0, x * .96, h / 2);
    }
    for (let y = offset % step - Math.ceil(h * .6 / step) * step; y < h; y += step) {
      const bend = y * .11 * Math.min(1, (w / h) ** 2);
      ctx.moveTo(-w / 2, y - bend);
      ctx.quadraticCurveTo(0, y + bend, w / 2, y - bend);
    }
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  const spacing = Math.max(66, Math.min(w * .26, h * .14));
  layer(spacing * .76, '#07160d', spacing * .49);
  layer(spacing, '#143820', spacing * .13);
}

function createIconEffect() {
  const icons = document.querySelectorAll('.match-icons img');
  const canvas = document.getElementById('fragments');
  const ctx = canvas.getContext('2d');
  let frame;

  function reset() {
    cancelAnimationFrame(frame);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const icon of icons) icon.style.visibility = '';
  }

  function burst(side) {
    const img = icons[side];
    img.style.visibility = 'hidden';
    if (!img.naturalWidth || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = canvas.getBoundingClientRect(), bounds = img.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const tileWidth = bounds.width * scale / 8, tileHeight = bounds.height * scale / 8;
    const pieces = Array.from({length: 64}, (_, i) => {
      const col = i % 8, row = Math.floor(i / 8);
      return {
        col, row, x: (bounds.left - box.left) * scale + col * tileWidth,
        y: (bounds.top - box.top) * scale + row * tileHeight,
        vx: (col - 3.5) * 33 + Math.random() * 200 - 100,
        vy: (row - 3.5) * 32 + Math.random() * 160 - 230
      };
    });
    const start = performance.now();
    function draw(now) {
      const t = (now - start) / 950;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (t >= 1) return;
      ctx.globalAlpha = Math.min(1, (1 - t) * 1.7);
      ctx.imageSmoothingEnabled = false;
      for (const p of pieces) {
        const iw = img.naturalWidth / 8, ih = img.naturalHeight / 8;
        ctx.drawImage(img, p.col * iw, p.row * ih, iw, ih, p.x + t * p.vx,
          p.y + t * p.vy + t * t * 230, tileWidth * (1 - t), tileHeight * (1 - t));
      }
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
  }
  return {burst, reset};
}
