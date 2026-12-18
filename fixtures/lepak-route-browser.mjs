// Minimal CDP peer for the actual joystick loop. The wall has a free route around both ends.
const speedup = 20;
const realNow = Date.now.bind(Date);
const realStart = realNow();
const realSetTimeout = globalThis.setTimeout;
Date.now = () => realStart + (realNow() - realStart) * speedup;
globalThis.setTimeout = (callback, delay) => realSetTimeout(callback, Math.max(1, delay / speedup));

let position = [0, 0];
let direction = [0, 0];
let lastTick = Date.now();
const scenario = process.env.WALL_SCENARIO;
const route = scenario === 'bend'
  ? [[0, 0], [-4, 0], [-8, 0], [-8, 4], [-8, 8], [-4, 8], [0, 8], [4, 8], [8, 8], [12, 8]]
  : [[0, 0], [3, 0], [6, 0], [9, 0], [12, 0]];

function blocked(x, z) {
  if (scenario === 'bend') return false;
  if (x < 2.5 || x > 5.5) return false;
  return scenario === 'one-side' ? z > -4 : Math.abs(z) < 4;
}

function advance() {
  const now = Date.now();
  let distance = (now - lastTick) / 1000 * 3.2;
  lastTick = now;
  while (distance > 0) {
    const step = Math.min(distance, 0.1);
    const [x, z] = position;
    const nx = x + direction[0] * step;
    const nz = z + direction[1] * step;
    position = [blocked(nx, z) ? x : nx, blocked(x, nz) ? z : nz];
    distance -= step;
  }
}

// Like the real WebSocket: both addEventListener (shared/cdp.mjs) and onopen/onmessage work.
globalThis.WebSocket = class extends EventTarget {
  constructor() {
    super();
    queueMicrotask(() => this.emit('open', {}));
  }

  emit(type, props) {
    const event = Object.assign(new Event(type), props);
    this.dispatchEvent(event);
    this[`on${type}`]?.(event);
  }

  send(message) {
    const { id, method, params } = JSON.parse(message);
    advance();
    let value;
    if (method === 'Runtime.evaluate') {
      value = params.expression.includes('getBoundingClientRect')
        ? [83, 316, 50]
        : { p: position, pts: route, yaw: 0, hp: 100, prompt: scenario === 'prompt' && position[0] >= 1.8 };
      if (scenario === 'traffic' && !Array.isArray(value)) {
        Object.assign(value, { id: 'my-car', ry: Math.PI / 2, traffic: [['parked-car', 4, 0]] });
      }
    } else if (method === 'Input.dispatchMouseEvent') {
      if (scenario === 'traffic' && params.type === 'mousePressed') throw new Error('Throttle applied toward a blocked lane');
      if (params.type === 'mouseReleased') direction = [0, 0];
      if (params.type === 'mouseMoved' && params.buttons === 1) {
        direction = [(83 - params.x) / 50, (316 - params.y) / 50];
      }
    }
    queueMicrotask(() => this.emit('message', { data: JSON.stringify({ id, result: { result: { value } } }) }));
  }

  close() {}
};
