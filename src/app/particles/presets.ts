import type { MorphRequest } from './engine/store';

export const PRESETS = {
  name: { kind: 'text', value: 'Cihat Aykaş', caption: 'AI Product Engineer' },
  role: { kind: 'text', value: 'AI Product Engineer', caption: 'From the model to the App Store' },
  talktofit: {
    kind: 'image',
    src: '/particles/talktofit-home.jpg',
    aspect: 540 / 1173,
    alt: 'TalktoFit home screen',
    caption: 'TalktoFit — an AI fitness coach',
  },
  video: {
    kind: 'video',
    src: '/particles/kanit-reels.mp4',
    aspect: 360 / 640,
    caption: 'Kanıt Reels — medical studies turned into Reels, generated from JSON',
  },
  idle: { kind: 'idle' },
} satisfies Record<string, MorphRequest>;

export const CHIPS: { label: string; request: MorphRequest }[] = [
  { label: 'Who', request: PRESETS.name },
  { label: 'Role', request: PRESETS.role },
  { label: 'TalktoFit', request: PRESETS.talktofit },
  { label: 'Video', request: PRESETS.video },
  { label: 'Scatter', request: PRESETS.idle },
];

// Stand-in for the Ask agent: maps a query to the same morph() call the agent will make as a tool call.
export function route(query: string): MorphRequest {
  const q = query.toLocaleLowerCase('tr');
  if (/talktofit|fitness|coach|koç|app|uygulama/.test(q)) return PRESETS.talktofit;
  if (/video|reels|kanıt|kanit/.test(q)) return PRESETS.video;
  if (/role|title|unvan|ne iş|what do you do/.test(q)) return PRESETS.role;
  if (/who|kimsin|cihat|name|isim/.test(q)) return PRESETS.name;
  if (/scatter|dağıl|dagil|idle/.test(q)) return PRESETS.idle;
  return { kind: 'text', value: query.trim().slice(0, 28) };
}

export function describe(request: MorphRequest): string {
  switch (request.kind) {
    case 'text':
      return `morph({ kind: "text", value: ${JSON.stringify(request.value)} })`;
    case 'image':
    case 'video':
      return `morph({ kind: "${request.kind}", src: "${request.src.split('/').pop()}" })`;
    default:
      return 'morph({ kind: "idle" })';
  }
}
