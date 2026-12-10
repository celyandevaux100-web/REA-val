export const stepCount = 10;
const types = new Set(['agent', 'ability', 'marker', 'drawing', 'note', 'image']);
const abilityShapes = new Set(['device', 'smoke', 'zone', 'fire', 'wall', 'ray', 'cone', 'flash']);
const styles = new Set(['line', 'arrow', 'rectangle', 'dashed', 'dashArrow', 'free']);
export const clone = value => structuredClone(value);
export const limit = (value, min, max) => Math.min(max, Math.max(min, value));
const number = (value, fallback, min, max) => Number.isFinite(value) ? limit(value, min, max) : fallback;
const string = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
const point = p => [number(p?.[0], 500, -2000, 3000), number(p?.[1], 500, -2000, 3000)];
const color = value => /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
const media = (value, formats) => typeof value === 'string' && value.length <= 1_500_000 &&
  formats.test(value.slice(0, 80)) && /^[A-Za-z0-9+/=]+$/.test(value.slice(value.indexOf(',') + 1)) ? value : '';
const image = value => media(value, /^data:image\/(png|jpeg|webp|gif);base64,/);
const audio = value => media(value, /^data:audio\/(webm|mpeg|mp4|ogg|wav|x-wav|aac|flac)(;codecs=[a-z0-9.-]+)?;base64,/i);
const safeAsset = value => typeof value === 'string' &&
  /^agents\/[0-9a-f-]{36}\/[a-z0-9/._-]+\.png$/i.test(value) ? value : '';

function cleanObject(object) {
  if (!object || !types.has(object.kind) || typeof object.id !== 'string' || !/^[a-z0-9-]{1,60}$/i.test(object.id)) return null;
  const item = {
    id: object.id, kind: object.kind, name: string(object.name, 160), position: point(object.position),
    color: color(object.color), enemy: object.enemy === true, icon: safeAsset(object.icon),
    size: number(object.size, 40, 4, 600), angle: number(object.angle, 0, -360, 360),
    opacity: number(object.opacity, 1, .05, 1)
  };
  if (item.kind === 'ability' && abilityShapes.has(object.shape)) {
    item.shape = object.shape;
    item.agent = string(object.agent, 40);
  }
  if (item.kind === 'drawing') {
    item.style = styles.has(object.style) ? object.style : 'free';
    item.points = Array.isArray(object.points) ? object.points.slice(0, 1500).map(point) : [];
    if (item.points.length < 2) return null;
  }
  if (item.kind === 'image') {
    item.src = image(object.src);
    if (!item.src) return null;
  }
  return item;
}

export function newStrategy() {
  return {
    version: 1, title: 'Nouvelle stratégie', map: 'Bind', side: 'attack', showLabels: false,
    steps: Array.from({length: stepCount}, () => ({objects: [], seconds: 0})), audio: null
  };
}

export function validateStrategy(data) {
  if (data?.version !== 1 || !Array.isArray(data.steps) || data.steps.length !== stepCount) {
    throw new Error('Ce fichier ne contient pas une stratégie REA-val valide.');
  }
  const normalized = newStrategy();
  normalized.title = string(data.title, 100) || normalized.title;
  normalized.map = string(data.map, 40) || normalized.map;
  normalized.side = data.side === 'defense' ? 'defense' : 'attack';
  normalized.showLabels = data.showLabels === true;
  normalized.steps = data.steps.map(step => {
    const ids = new Set();
    const objects = Array.isArray(step?.objects) ? step.objects.slice(0, 250).map(cleanObject) : [];
    return {
      seconds: number(step?.seconds, 0, 0, 600),
      objects: objects.filter(item => {
        if (!item || ids.has(item.id)) return false;
        ids.add(item.id);
        return true;
      })
    };
  });
  const source = audio(data.audio?.src);
  if (source) normalized.audio = {src: source, name: string(data.audio.name, 100)};
  return normalized;
}

export function playbackTrack(steps) {
  const active = steps.map((step, index) => ({...step, index}))
    .filter(step => step.index === 0 || step.seconds > 0 || step.objects.length);
  let start = 0;
  return active.map(step => {
    const duration = step.seconds || 2;
    const entry = {index: step.index, start, duration};
    start += duration;
    return entry;
  });
}

export function frameAt(steps, track, time) {
  const entryIndex = track.findLastIndex(entry => entry.start <= time);
  const entry = track[Math.max(0, entryIndex)];
  const next = track[entryIndex + 1];
  const objects = steps[entry.index].objects;
  if (!next) return {index: entry.index, objects};
  const progress = limit((time - entry.start) / entry.duration, 0, 1);
  const targets = new Map(steps[next.index].objects.map(item => [item.id, item]));
  return {
    index: entry.index,
    objects: objects.map(item => {
      const target = targets.get(item.id);
      if (!target || !['agent', 'ability', 'marker'].includes(item.kind)) return item;
      const position = item.position.map((coordinate, axis) => coordinate + (target.position[axis] - coordinate) * progress);
      const difference = (target.angle ?? 0) - (item.angle ?? 0);
      const turn = ((difference + 180) % 360 + 360) % 360 - 180;
      const angle = (item.angle ?? 0) + turn * progress;
      return {...item, position, angle};
    })
  };
}
