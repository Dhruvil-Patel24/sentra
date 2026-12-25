/*
 * The loop behind the live view. It asks for one frame at a time and starts the next one only when the answer is
 * there. So a slow computer shows fewer frames, but never old ones.
 */
import { useEffect, useState } from 'react';

const NOTHING = { seen: null, picture: null, delay: 0, speed: 0, problem: null };

/** step(signal) → { seen: reply of the server, picture: what was looked at, delay: ms } */
export function useStream(step, running) {
  const [live, setLive] = useState(NOTHING);

  useEffect(() => {
    if (!running) return undefined;
    const end = new AbortController();
    const times = [];

    async function run() {
      while (!end.signal.aborted) {
        if (document.hidden) {
          await pause(400);
          continue;
        }
        try {
          const next = await step(end.signal);
          if (end.signal.aborted) return;
          times.push(performance.now());
          while (times.length > 2 && times[0] < performance.now() - 4000) times.shift();
          const speed = times.length > 2 ? ((times.length - 1) * 1000) / (times[times.length - 1] - times[0]) : 0;
          setLive({ ...next, speed, problem: null });
        } catch (problem) {
          if (end.signal.aborted) return;
          setLive((old) => ({ ...old, speed: 0, problem }));
          await pause(1500);
        }
      }
    }
    run();
    return () => end.abort();
  }, [step, running]);

  return live;
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
