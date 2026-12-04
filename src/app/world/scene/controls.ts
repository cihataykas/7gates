// State shared between the canvas scene and the DOM overlay (both outside React's render cycle: read every frame).
// `leave` asks a realm to send the visitor back to the sky (the Return button). `shift` asks the light form to take
// its next shape; `light` asks the wanderer to become light (the Space prompt, clicked or tapped); `interact` asks him
// to use what he stands by (the E prompt on foot).
export const controls = { shift: false, leave: false, light: false, interact: false };
// The key prompt floating over the wanderer, in screen units (CSS px from the center, y up): "Space · light form"
// over him on foot until he has first become light by his own hand, "E · shapeshift" over the light form, and on
// foot "E · <what it does>" over whatever he has come up to (`label`).
export type KeyHintKind = 'light' | 'shift' | 'interact';
export const keyHint = { visible: false, x: 0, y: 0, kind: 'shift' as KeyHintKind, label: '' };
// What the visitor has already found out for themselves (for this page load).
export const learned = { light: false };
// The visitor's name over their wanderer (or over the light, while they are light), in the same screen units: the
// point just above the head.
export const nameTag = { visible: false, x: 0, y: 0 };
// How far (CSS px) prompts over the wanderer sit higher to clear the name.
export const NAME_ROOM = 30;
// A name floating over whatever the pointer is on (an island that is a door), in the same screen units.
export const floatLabel = { visible: false, x: 0, y: 0, title: '', sub: '' };
