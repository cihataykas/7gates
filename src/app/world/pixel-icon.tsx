'use client';

import { useEffect, useState } from 'react';

type Props = {
  src: string;
  // Size of the icon in art pixels; each art pixel is drawn as a `px` × `px` block, like the scene.
  grid?: number;
  px: number;
};

// Rasterizes an SVG icon onto a tiny grid with hard alpha, then scales it up without smoothing,
// so it shares the scene's pixel size. It is used as a mask, so CSS `color` tints it.
export default function PixelIcon({ src, grid = 13, px }: Props) {
  const [mask, setMask] = useState('');

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.src = src;
    img
      .decode()
      .then(() => {
        if (cancelled) return;
        const small = document.createElement('canvas');
        small.width = small.height = grid;
        const sctx = small.getContext('2d')!;
        sctx.drawImage(img, 0, 0, grid, grid);
        const data = sctx.getImageData(0, 0, grid, grid);
        for (let i = 3; i < data.data.length; i += 4) data.data[i] = data.data[i] > 110 ? 255 : 0;
        sctx.putImageData(data, 0, 0);

        const big = document.createElement('canvas');
        big.width = big.height = grid * px;
        const bctx = big.getContext('2d')!;
        bctx.imageSmoothingEnabled = false;
        bctx.drawImage(small, 0, 0, grid * px, grid * px);
        setMask(big.toDataURL());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [src, grid, px]);

  const size = grid * px;
  return (
    <span
      className="pixel-icon"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        WebkitMaskImage: mask ? `url(${mask})` : undefined,
        maskImage: mask ? `url(${mask})` : undefined,
      }}
    />
  );
}
