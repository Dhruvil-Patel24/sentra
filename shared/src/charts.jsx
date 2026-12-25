/*
 * Two kinds of charts, drawn as SVG at their real pixel size, so that the text never shrinks with the page.
 * Everything a tooltip says can also be read in the table under the chart, or with the keyboard.
 */
import { useEffect, useRef, useState } from 'react';

const LEFT = 42;
const TOP = 14;
const BOTTOM = 28;

function useWidth() {
  const box = useRef(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => box.current?.clientWidth && setWidth(box.current.clientWidth));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return [box, width];
}

/** Round steps for an axis from 0: 0, 5, 10, 15, 20 */
export function ticksUpTo(highest, most = 5) {
  const size = 10 ** Math.floor(Math.log10(Math.max(1, highest) / most));
  const step = Math.max(
    1,
    [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => highest / n <= most),
  );
  const ticks = [0];
  while (ticks[ticks.length - 1] < highest) ticks.push(ticks[ticks.length - 1] + step);
  return ticks.length > 1 ? ticks : [0, 1];
}

/** Stays inside the chart, whatever it points at. */
function Tip({ at, width, children }) {
  const box = useRef(null);
  const [half, setHalf] = useState(0);
  useEffect(() => setHalf(box.current.offsetWidth / 2), [children]);
  const left = Math.max(half, Math.min(width - half, at[0]));
  return (
    <div className="tip" ref={box} style={{ left, top: at[1] - 8 }}>
      {children}
    </div>
  );
}

const Grid = ({ ticks, y, width, right = 0, words }) =>
  ticks.map((tick) => (
    <g key={tick}>
      <path d={`M${LEFT} ${y(tick)}H${width - right}`} stroke="var(--line)" />
      <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end">
        {words(tick)}
      </text>
    </g>
  ));

/** rows: [{ name: '4pm', value: 17, tip: <>...</> }] */
export function Bars({ label, rows, height = 210 }) {
  const [box, width] = useWidth();
  const [over, setOver] = useState(null);
  const ticks = ticksUpTo(Math.max(...rows.map((row) => row.value)));
  const floor = height - BOTTOM;
  const y = (value) => floor - ((floor - TOP) * value) / ticks[ticks.length - 1];
  const space = (width - LEFT) / rows.length;
  const thick = Math.min(24, space * 0.62);
  const every = Math.ceil(46 / space); // names that would touch are left out
  return (
    <div className="chart" ref={box}>
      <svg height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={label}>
        <Grid ticks={ticks} y={y} width={width} words={(n) => n} />
        {rows.map((row, n) => {
          const x = LEFT + space * n + (space - thick) / 2;
          const round = Math.min(4, floor - y(row.value));
          return (
            <g key={row.name}>
              {row.value > 0 && (
                <path
                  d={`M${x} ${floor}V${y(row.value) + round}q0-${round} ${round}-${round}h${thick - 2 * round}q${round} 0 ${round} ${round}V${floor}z`}
                  fill="var(--c1)"
                  opacity={over === null || over === n ? 1 : 0.55}
                />
              )}
              {n % every === 0 && (
                <text x={x + thick / 2} y={height - 8} textAnchor="middle">
                  {row.name}
                </text>
              )}
              <rect
                x={LEFT + space * n}
                y={TOP}
                width={space}
                height={floor - TOP}
                fill="transparent"
                tabIndex={0}
                role="img"
                aria-label={row.words}
                onPointerEnter={() => setOver(n)}
                onPointerLeave={() => setOver(null)}
                onFocus={() => setOver(n)}
                onBlur={() => setOver(null)}
              />
            </g>
          );
        })}
      </svg>
      {over !== null && rows[over] && (
        <Tip at={[LEFT + space * (over + 0.5), y(rows[over].value)]} width={width}>
          {rows[over].tip}
        </Tip>
      )}
    </div>
  );
}

/**
 * series: [{ name, color, values: [number or null, ...], end: 'words at the end of the line' }], one value for each x
 * goal: { value, words }   mark: an x that is always marked, like the level that is chosen now
 */
export function Lines({
  label,
  x: xs,
  xTicks,
  xWords,
  y: yTicks,
  yWords,
  series,
  goal,
  mark,
  tip,
  height = 230,
  right = 14,
}) {
  const [box, width] = useWidth();
  const [over, setOver] = useState(null);
  const floor = height - BOTTOM;
  const [x0, x1] = [xs[0], xs[xs.length - 1]];
  const [y0, y1] = [yTicks[0], yTicks[yTicks.length - 1]];
  const x = (value) => LEFT + ((width - LEFT - right) * (value - x0)) / (x1 - x0 || 1);
  const y = (value) => floor - ((floor - TOP) * (value - y0)) / (y1 - y0);
  const every = Math.ceil((xTicks.length * 52) / (width - LEFT - right));

  const nearest = (value) =>
    xs.reduce((best, v, n) => (Math.abs(v - value) < Math.abs(xs[best] - value) ? n : best), 0);
  const move = (event) => {
    const left = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setOver(nearest(x0 + ((left - LEFT) / (width - LEFT - right)) * (x1 - x0)));
  };
  const step = (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    setOver((n) => Math.max(0, Math.min(xs.length - 1, (n ?? xs.length - 1) + by)));
  };
  const highest = over === null ? null : Math.max(...series.map((s) => s.values[over] ?? y0));

  return (
    <div className="chart" ref={box}>
      <svg
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerMove={move}
        onPointerLeave={() => setOver(null)}
        onKeyDown={step}
        onBlur={() => setOver(null)}
      >
        <Grid ticks={yTicks} y={y} width={width} right={right} words={yWords} />
        {xTicks.map(
          (tick, n) =>
            n % every === 0 && (
              <text key={tick} x={x(tick)} y={height - 8} textAnchor="middle">
                {xWords(tick)}
              </text>
            ),
        )}
        {goal && (
          <>
            <path
              d={`M${LEFT} ${y(goal.value)}H${width - right}`}
              stroke="var(--ink-2)"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
            <text x={LEFT + 6} y={y(goal.value) - 7}>
              {goal.words}
            </text>
          </>
        )}
        {mark !== undefined && <path d={`M${x(mark)} ${TOP}V${floor}`} stroke="var(--ink)" strokeWidth="1.5" />}
        {over !== null && <path d={`M${x(xs[over])} ${TOP}V${floor}`} stroke="var(--ink-2)" />}
        {series.map(({ name, color, values, end }) => {
          const last = values.findLastIndex((value) => value !== null);
          return (
            <g key={name}>
              {pieces(values).map((piece) =>
                piece.length === 1 ? (
                  <circle key={piece[0]} cx={x(xs[piece[0]])} cy={y(values[piece[0]])} r="4" fill={color} />
                ) : (
                  <path
                    key={piece[0]}
                    d={`M${piece.map((n) => `${x(xs[n]).toFixed(1)} ${y(values[n]).toFixed(1)}`).join('L')}`}
                    fill="none"
                    stroke={color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                ),
              )}
              {mark !== undefined && (
                <circle
                  cx={x(mark)}
                  cy={y(between(xs, values, mark))}
                  r="5"
                  fill={color}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              )}
              {end && last >= 0 && (
                <text className="k" x={x(xs[last]) + 8} y={y(values[last]) + 4}>
                  {end}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {over !== null && (
        <Tip at={[x(xs[over]), y(highest)]} width={width}>
          {tip(over)}
        </Tip>
      )}
    </div>
  );
}

/** Runs of neighbours that have a value. A day without data is a gap in the line, not a zero. */
export function pieces(values) {
  const found = [];
  values.forEach((value, n) => {
    if (value === null) return;
    if (n && values[n - 1] !== null) found[found.length - 1].push(n);
    else found.push([n]);
  });
  return found;
}

/** The value at a place between two points of a line. */
export function between(xs, values, at) {
  const right = xs.findIndex((x) => x >= at);
  if (right <= 0) return values[right === 0 ? 0 : values.length - 1];
  const share = (at - xs[right - 1]) / (xs[right] - xs[right - 1]);
  return values[right - 1] + (values[right] - values[right - 1]) * share;
}

export const TableView = ({ head, rows }) => (
  <details>
    <summary>Show as a table</summary>
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {head.map((words) => (
              <th key={words}>{words}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, n) => (
                <td key={head[n]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
);
