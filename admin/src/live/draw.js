/*
 * Draws what the server saw on top of the picture: a box on every two-wheeler, head and number plate, each with its
 * name and how sure the model is. Colour is never the only sign, the words are always there too.
 */
import { percent, prettyPlate } from '@sentra/shared';

export const COLORS = {
  none: '#ff4a33',
  helmet: '#2fd47e',
  unsure: '#ffc43d',
  face: '#f4f7f6',
  plate: '#7db6ff',
  two: '#f4f7f6',
};
export const NAMES = { none: 'No helmet', helmet: 'Helmet', unsure: 'Not sure', face: 'Face' };
const INK = '#0d1113';
const PLATE_WORDS = { reading: 'Reading plate', unreadable: 'Plate not readable' };

/** The head that decides how a rider is shown: a bare one before an unclear one before a helmet. */
export function mainHead(heads) {
  const order = ['none', 'unsure', 'helmet', 'face'];
  return [...heads].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.conf - a.conf)[0];
}

/**
 * size: [width, height] of the picture the boxes belong to
 * layers: { two, head, plate }   min: boxes the model is less sure about are left out   pick: id of the chosen rider
 */
export function drawBoxes(canvas, { size, tracks }, { layers, min = 0, pick = null }) {
  const c = canvas.getContext('2d');
  const zoom = canvas.width / size[0];
  const unit = canvas.width / (canvas.clientWidth || canvas.width); // one pixel of the page, on a sharp screen that is 2
  const place = (box) => [box[0] * zoom, box[1] * zoom, (box[2] - box[0]) * zoom, (box[3] - box[1]) * zoom];
  const nearFirst = [...tracks].sort((a, b) => height(b.box) - height(a.box));
  const faded = (track) => {
    c.globalAlpha = pick !== null && pick !== track.id ? 0.3 : 1;
  };

  // Boxes first, the nearest rider last, so that it lies on top
  for (const track of [...nearFirst].reverse()) {
    faded(track);
    if (layers.two && track.kind === 'rider' && track.conf >= min) corners(c, place(track.box), unit);
    if (layers.plate && track.plate?.box) {
      c.strokeStyle = COLORS.plate;
      c.lineWidth = 2 * unit;
      c.strokeRect(...place(track.plate.box));
    }
    if (!layers.head) continue;
    for (const head of track.heads.filter((h) => h.conf >= min)) {
      c.strokeStyle = COLORS[head.state];
      c.lineWidth = (head.state === 'none' ? 3.4 : 2.4) * unit;
      c.setLineDash(head.state === 'unsure' ? [6 * unit, 4 * unit] : []);
      c.strokeRect(...place(head.box));
      c.setLineDash([]);
    }
  }

  // Then the words, the nearest rider first. A label that finds no free place is left out.
  const taken = [];
  const label = (...args) => tag(c, unit, taken, canvas, ...args);
  for (const track of nearFirst) {
    faded(track);
    if (layers.head) {
      for (const head of track.heads.filter((h) => h.conf >= min)) {
        const [x, y, w] = place(head.box);
        if (w < 9 * unit) continue; // too far away to say anything about it
        label(x, y - 5 * unit, true, `${NAMES[head.state]} ${percent(head.conf)}`, COLORS[head.state], head.conf);
      }
    }
    if (layers.plate && track.plate?.box) {
      const [x, y, w, h] = place(track.plate.box);
      const { state, text, conf } = track.plate;
      const words = text ? `${prettyPlate(text)}  ${percent(conf)}` : PLATE_WORDS[state] || (w > 26 * unit && 'Plate');
      if (words) label(x + w + 5 * unit, y + h / 2 - 11 * unit, false, words, COLORS.plate);
    }
    if (layers.two && track.kind === 'rider' && track.conf >= min) {
      const [x, y, w, h] = place(track.box);
      if (w > 60 * unit)
        label(x, y + h + 3 * unit, false, `#${track.id}  Two-wheeler ${percent(track.conf)}`, COLORS.two);
    }
  }
  c.globalAlpha = 1;
}

const height = (box) => box[3] - box[1];

function corners(c, [x, y, w, h], unit) {
  const long = Math.min(w, h) * 0.16;
  c.strokeStyle = COLORS.two;
  c.lineWidth = 2.2 * unit;
  c.beginPath();
  for (const [px, py, dx, dy] of [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ]) {
    c.moveTo(px + dx * long, py);
    c.lineTo(px, py);
    c.lineTo(px, py + dy * long);
  }
  c.stroke();
}

/** One label. up: its lower edge is at y, else its upper edge. share: draws how sure the model is as a line. */
function tag(c, unit, taken, canvas, x, y, up, words, color, share) {
  c.font = `700 ${15 * unit}px 'Overpass Variable', sans-serif`;
  c.textBaseline = 'middle';
  const w = c.measureText(words).width + 16 * unit;
  const h = (share === undefined ? 23 : 29) * unit;
  const left = Math.max(2, Math.min(canvas.width - w - 2, x));
  let top = up ? y - h : y;
  const hits = () => taken.some((t) => left < t[0] + t[2] && left + w > t[0] && top < t[1] + t[3] && top + h > t[1]);
  for (let tries = 0; hits() && tries < 3; tries++) top += up ? -(h + 2) : h + 2;
  if (top < 0 && up) top = y + 5 * unit; // a head at the upper edge gets its label inside the box
  if (hits() || top < 0 || top + h > canvas.height) return;
  taken.push([left, top, w, h]);
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(left, top, w, h, 3 * unit);
  c.fill();
  c.fillStyle = INK;
  c.fillText(words, left + 8 * unit, top + 12.8 * unit);
  if (share === undefined) return;
  c.fillStyle = 'rgb(13 17 19 / 28%)';
  c.fillRect(left + 8 * unit, top + h - 7 * unit, w - 16 * unit, 3 * unit);
  c.fillStyle = INK;
  c.fillRect(left + 8 * unit, top + h - 7 * unit, (w - 16 * unit) * share, 3 * unit);
}

/**
 * The boxes of the last frame on their way to the newest ones. passed: milliseconds since the last call.
 * The video runs at 30 pictures a second and the model at fewer, so without this the boxes would jump.
 */
export function glide(shown, tracks, passed) {
  const share = 1 - Math.exp(-passed / 60);
  const move = (from, to) => (from && to ? to.map((v, n) => from[n] + (v - from[n]) * share) : to);
  const closest = (heads, box) => heads?.find((h) => Math.abs(h.box[0] - box[0]) < box[2] - box[0])?.box;
  return tracks.map((track) => {
    const old = shown.find((t) => t.id === track.id);
    return {
      ...track,
      box: move(old?.box, track.box),
      heads: track.heads.map((head) => ({ ...head, box: move(closest(old?.heads, head.box), head.box) })),
      plate: track.plate && { ...track.plate, box: move(old?.plate?.box, track.plate.box) },
    };
  });
}

/** Cuts the heads of one rider out of the picture, for the list next to it. */
export function drawCloseup(canvas, picture, size, heads) {
  const c = canvas.getContext('2d');
  const zoom = (picture.naturalWidth || picture.width) / size[0];
  const [x0, y0] = [0, 1].map((n) => Math.min(...heads.map((h) => h.box[n])));
  const [x1, y1] = [2, 3].map((n) => Math.max(...heads.map((h) => h.box[n])));
  const side = Math.max(x1 - x0, y1 - y0) * 1.6;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.drawImage(
    picture,
    ((x0 + x1 - side) / 2) * zoom,
    ((y0 + y1 - side) / 2) * zoom,
    side * zoom,
    side * zoom,
    0,
    0,
    canvas.width,
    canvas.height,
  );
}
