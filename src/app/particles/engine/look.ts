export type RGB = [number, number, number];

export type Palette = {
  text: [RGB, RGB];
  ambient: [RGB, RGB];
  ambientAlpha: [number, number];
  // Share of ambient particles that are visible at all; the rest stay as invisible reserve for shapes.
  ambientVisible: number;
  // Fixed alpha for text particles; by default it scales with glyph area so additive text keeps one brightness.
  textAlpha?: number;
};

export type FieldLook = {
  palette: Palette;
  ambientSpring: number;
  ambientNoise: number;
  // Constant pull on ambient particles in px/frame², e.g. falling leaves.
  gravity: [number, number];
  // Ambient particles that leave the screen re-enter on the opposite edge.
  wrap: boolean;
  ambientScale: number;
  twinkle: number;
  // Additive glows on dark backgrounds; normal keeps dark pixels (video, screenshots) visible on bright scenes.
  blending: 'additive' | 'normal';
  // Hand text and media over to the crisp DOM copy once particles settle; off keeps the particles as the content.
  crystallize: boolean;
  // How hard the pointer pushes particles away.
  mouseForce: number;
};

export const DARK_LOOK: FieldLook = {
  palette: {
    text: [
      [0.71, 0.65, 1.0],
      [0.49, 0.9, 0.95],
    ],
    ambient: [
      [0.58, 0.52, 1.0],
      [0.42, 0.86, 0.94],
    ],
    ambientAlpha: [0.14, 0.3],
    ambientVisible: 1,
  },
  ambientSpring: 1,
  ambientNoise: 3,
  gravity: [0, 0],
  wrap: false,
  ambientScale: 1,
  twinkle: 0,
  blending: 'additive',
  crystallize: true,
  mouseForce: 2.2,
};

export const WORLD_LOOK: FieldLook = {
  palette: {
    text: [
      [1.0, 0.7, 0.18],
      [1.0, 0.86, 0.36],
    ],
    ambient: [
      [1.0, 0.76, 0.3],
      [1.0, 0.93, 0.62],
    ],
    ambientAlpha: [0.55, 0.95],
    // No drifting dust in the world for now: particles only appear when they form something.
    ambientVisible: 0,
    textAlpha: 1,
  },
  ambientSpring: 0,
  ambientNoise: 1.4,
  gravity: [-0.018, -0.045],
  wrap: true,
  ambientScale: 1.9,
  twinkle: 0.6,
  blending: 'normal',
  crystallize: false,
  // Shapes here are the wanderer's own body in flight; the pointer must not scatter them.
  mouseForce: 0,
};
