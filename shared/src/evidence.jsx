/*
 * The pictures of a case. The server keeps the camera picture as it was, and the boxes are drawn on top here.
 * So nothing in the picture is ever covered for good, and the words on the boxes stay readable on a phone.
 */
import { file } from './api.js';
import { percent, prettyPlate } from './format.js';

const WORDS = { none: 'No helmet', helmet: 'Helmet', unsure: 'Not sure', face: 'Face' };

/** The whole frame with its boxes. near: only the part around the vehicle. */
export function Frame({ photo, plate = '', near = false, alt }) {
  const [wide, high] = photo.size || [16, 9];
  const view = near && photo.boxes.length ? around(photo.boxes, wide, high) : [0, 0, wide, high];
  const [x, y, w, h] = view;
  const place = ([x0, y0, x1, y1]) => ({
    left: `${((x0 - x) / w) * 100}%`,
    top: `${((y0 - y) / h) * 100}%`,
    width: `${((x1 - x0) / w) * 100}%`,
    height: `${((y1 - y0) / h) * 100}%`,
  });
  const levels = levelsOf(photo.boxes, w);
  const words = wordsFor(photo.boxes, levels, near);
  return (
    <a className="shot" href={file(photo.frame)} target="_blank" rel="noreferrer" title="Open the whole picture">
      <span className="crop" style={{ aspectRatio: `${w} / ${h}` }}>
        <img
          src={file(photo.frame)}
          alt={alt}
          style={{ width: `${(wide / w) * 100}%`, left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%` }}
        />
        {photo.boxes.map((box, n) => (
          <span
            key={n}
            className={`mark ${box.kind} ${box.state || ''}`}
            style={{ ...place(box.box), '--level': levels[n] }}
          >
            {box.kind === 'plate' && <b>{prettyPlate(plate) || 'Plate'}</b>}
            {words[n] && <b>{words[n]}</b>}
          </span>
        ))}
      </span>
    </a>
  );
}

/** Heads that sit close together get their labels one above the other. */
function levelsOf(boxes, wide) {
  const heads = boxes.filter((box) => box.kind === 'head').sort((a, b) => a.box[0] - b.box[0]);
  const levels = new Map(heads.map((head) => [head, 0]));
  heads.forEach((head, n) => {
    const before = heads[n - 1];
    // A label takes about a fifth of the picture's width
    if (before && head.box[0] - before.box[0] < wide / 5) levels.set(head, levels.get(before) + 1);
  });
  return boxes.map((box) => levels.get(box) || 0);
}

/** What stands on each head. In the small cut-out, heads that sit close together share one label. */
function wordsFor(boxes, levels, near) {
  const name = (box) => WORDS[box.state] || 'Head';
  return boxes.map((box, n) => {
    if (box.kind !== 'head') return '';
    const together = near && levels.some(Boolean) && boxes.filter((b) => b.kind === 'head');
    if (!together || !together.every((b) => b.state === box.state)) return `${name(box)} ${percent(box.conf)}`;
    return levels[n] ? '' : `${name(box)}, ${together.length} heads`;
  });
}

/** A 16:9 cut-out around all boxes, with some air and always inside the picture. */
export function around(boxes, wide, high) {
  const x0 = Math.min(...boxes.map((b) => b.box[0]));
  const y0 = Math.min(...boxes.map((b) => b.box[1]));
  const x1 = Math.max(...boxes.map((b) => b.box[2]));
  const y1 = Math.max(...boxes.map((b) => b.box[3]));
  let w = Math.max((x1 - x0) * 1.5, (y1 - y0) * 1.3 * (16 / 9));
  if (w > wide || (w * 9) / 16 > high) w = Math.min(wide, (high * 16) / 9);
  const h = (w * 9) / 16;
  const inside = (middle, size, whole) => Math.max(0, Math.min(whole - size, middle - size / 2));
  return [inside((x0 + x1) / 2, w, wide), inside((y0 + y1) / 2, h, high), w, h];
}

/** The whole frame, and below it the heads and the plate from close by. */
export function Evidence({ photo, plate }) {
  if (!photo) return <p className="note">There is no picture with this case.</p>;
  return (
    <div className="shots">
      <figure className="all">
        <Frame
          photo={photo}
          plate={plate}
          alt="Camera picture with boxes on the two-wheeler, the heads and the plate"
        />
      </figure>
      {photo.head && (
        <figure>
          <img src={file(photo.head)} alt="The riders’ heads from close by" />
          <figcaption>Heads</figcaption>
        </figure>
      )}
      <figure>
        {photo.plate ? (
          <img src={file(photo.plate)} alt="The number plate from close by" />
        ) : (
          <span className="nothing">No plate found</span>
        )}
        <figcaption>Number plate</figcaption>
      </figure>
    </div>
  );
}

/** The small square picture in lists. */
export const Thumb = ({ photo, size = 56 }) =>
  photo?.head ? (
    <img className="thumb" src={file(photo.head)} alt="" style={{ width: size, height: size }} loading="lazy" />
  ) : (
    <span className="thumb" style={{ width: size, height: size }} />
  );
