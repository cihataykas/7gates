// A live 'points' shape: its owner moves the points in place each frame and raises `dirty`; the field then re-aims
// every particle at its point. `follow` is the share of the gap a particle closes per 60 fps frame.
// `colors`: the owner changes the points' colors too, so the field re-reads them along with the positions.
export const liveShape = { dirty: false, follow: 0.24, colors: false };
