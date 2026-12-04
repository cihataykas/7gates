// Small round pieces of interface drawn cell by cell, so they are round and still pixel art (the joystick, the talk
// button): `paint` picks each cell's color from its distance to the middle (in cells) and its position (-1..1 across,
// -1..1 down); null leaves it empty. Returned as a CSS background image.
export function pixelDisc(cells: number, paint: (d: number, x: number, y: number) => string | null, over?: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = cells;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const mid = cells / 2;
  for (let gy = 0; gy < cells; gy++)
    for (let gx = 0; gx < cells; gx++) {
      const x = gx + 0.5 - mid;
      const y = gy + 0.5 - mid;
      const color = paint(Math.hypot(x, y), x / mid, y / mid);
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(gx, gy, 1, 1);
    }
  over?.(ctx);
  return `url(${c.toDataURL()})`;
}

// A bitmap of '#' (in `ink`) and '-' (in `dot`) cells, drawn with its top-left at (ox, oy).
export function stamp(ctx: CanvasRenderingContext2D, rows: string[], ox: number, oy: number, ink: string, dot: string) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '#' && row[x] !== '-') continue;
      ctx.fillStyle = row[x] === '#' ? ink : dot;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  });
}
