/* The picture with its boxes, and the controls under it. The webcam, a road camera and a photo all use this one. */
import { useEffect, useRef, useState } from 'react';
import { Icon, percent } from '@sentra/shared';
import { COLORS, drawBoxes, glide } from './draw.js';

const LAYERS = [
  ['two', 'Two-wheelers', '#9aa5a6'],
  ['head', 'Heads', COLORS.none],
  ['plate', 'Plates', '#5c93dc'],
];

/** What the officer chose to see. Kept while switching between cameras. */
export function useView() {
  const [layers, setLayers] = useState({ two: true, head: true, plate: true });
  const [min, setMin] = useState(0.3);
  const [pick, setPick] = useState(null);
  return { layers, setLayers, min, setMin, pick, setPick };
}

/**
 * video: ref of a running <video>. The boxes glide on top of it.
 * picture: an image. It is drawn together with its boxes, so the two always fit.
 */
export function Screen({ video, picture, seen, view, children }) {
  const canvas = useRef(null);
  const box = useRef(null);
  const shown = useRef([]);
  const { layers, min } = view;
  // A rider who has left is no longer picked, or everybody else would stay faint
  const pick = seen?.tracks.some((track) => track.id === view.pick) ? view.pick : null;
  const [wide, high] = seen?.size || [16, 9];

  useEffect(() => {
    const target = canvas.current;
    const paint = (tracks) => {
      const width = Math.round(target.clientWidth * Math.min(2, window.devicePixelRatio || 1));
      const height = Math.round((width * high) / wide); // the size of the camera is only known with the first answer
      if (width && (target.width !== width || target.height !== height)) {
        target.width = width;
        target.height = height;
      }
      const c = target.getContext('2d');
      c.clearRect(0, 0, target.width, target.height);
      if (picture && !video) c.drawImage(picture, 0, 0, target.width, target.height);
      if (seen) drawBoxes(target, { size: seen.size, tracks }, { layers, min, pick });
    };

    if (!video) {
      const again = () => paint(seen?.tracks || []);
      again();
      const watch = new ResizeObserver(again);
      watch.observe(target);
      return () => watch.disconnect();
    }
    let last = performance.now();
    let frame = requestAnimationFrame(function draw(now) {
      shown.current = glide(shown.current, seen?.tracks || [], now - last);
      last = now;
      paint(shown.current);
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [video, picture, seen, layers, min, pick, wide, high]);

  return (
    <>
      <div className="stage" ref={box}>
        <div className="screen" style={{ aspectRatio: `${wide} / ${high}`, '--ratio': wide / high }}>
          {video && <video ref={video} autoPlay playsInline muted />}
          <canvas
            ref={canvas}
            role="img"
            aria-label="Picture with a box and a confidence score on every two-wheeler, head and number plate"
          />
          {children}
        </div>
      </div>
      <Controls view={view} onFull={() => box.current.requestFullscreen?.()} />
    </>
  );
}

function Controls({ view: { layers, setLayers, min, setMin }, onFull }) {
  return (
    <div className="ctl">
      {LAYERS.map(([key, name, color]) => (
        <label className="check" key={key}>
          <input
            type="checkbox"
            checked={layers[key]}
            onChange={(event) => setLayers({ ...layers, [key]: event.target.checked })}
          />
          <i className="sw" style={{ borderColor: color }} />
          {name}
        </label>
      ))}
      <label className="range">
        Boxes above
        <input
          type="range"
          min="0"
          max="95"
          step="5"
          value={min * 100}
          onChange={(e) => setMin(e.target.value / 100)}
        />
        <output>{percent(min)}</output>
      </label>
      <button className="link" onClick={onFull}>
        <Icon name="full" />
        Full screen
      </button>
    </div>
  );
}

/** The stage when there is no picture to show. */
export const NoPicture = ({ children, action }) => (
  <div className="stage">
    <div className="screen msg">
      <p>{children}</p>
      {action}
    </div>
  </div>
);
