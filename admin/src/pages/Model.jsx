/*
 * The helmet model: is there one, how good is it, and how sure must it be.
 * There is no single "accuracy". A wrong challan and a missed rider are different mistakes, so both are shown.
 */
import { Fragment, useEffect, useState } from 'react';
import {
  Bar,
  Chip,
  Lines,
  Note,
  Page,
  Show,
  TableView,
  between,
  call,
  count,
  day,
  percent,
  useAction,
  useApi,
  useToast,
} from '@sentra/shared';

const NAMES = { rider: 'Two-wheeler with riders', helmet: 'Helmet', no_helmet: 'No helmet', plate: 'Number plate' };
const LEVELS = [0, 0.25, 0.5, 0.75, 1];

export default function Model() {
  const model = useApi('livedetection/model/');
  return (
    <Page title="Model">
      <Show of={model}>
        {(m) => (
          <>
            {!m.in_use && (
              <Note tone="amber" icon="alert" title="The helmet model is not trained yet">
                <p>The live view shows two-wheelers and faces only, and no challans can be issued.</p>
              </Note>
            )}
            {m.in_use && <InUse key={m.in_use.name} model={m} onChange={model.setData} />}
            {m.versions.length > 0 && <Versions model={m} onChange={model.setData} />}
            <Training model={m} onDone={model.reload} />
          </>
        )}
      </Show>
    </Page>
  );
}

// ---------- The model in use ----------

function InUse({ model, onChange }) {
  const card = model.in_use;
  return (
    <>
      <section className="stack tight">
        <div className="row between">
          <h2>
            {card.name} on {count(card.photos.test, 'test photo')}
          </h2>
          <Chip tone="green" icon="check">
            In use
          </Chip>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>What it looks for</th>
                <th className="num">Precision</th>
                <th className="num">Recall</th>
                <th className="num">mAP50</th>
                <th className="num">Boxes tested</th>
              </tr>
            </thead>
            <tbody>
              {card.classes.map((row) => (
                <tr key={row.name}>
                  <td>
                    <b>{NAMES[row.name] || row.name}</b>
                  </td>
                  <td className="num">{percent(row.precision)}</td>
                  <td className="num">{percent(row.recall)}</td>
                  <td className="num">{percent(row.map50)}</td>
                  <td className="num">{row.boxes.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sub">
          Precision: when it says so, how often it is right. Recall: of all there were, how many it found. The test
          photos were kept apart from the {count(card.photos.train, 'photo')} it learned from.
        </p>
        {card.sources?.length > 0 && (
          <p className="sub small">
            Photos:{' '}
            {card.sources.map((set, n) => (
              <Fragment key={set.page}>
                {n > 0 && ', '}
                <a href={set.page} target="_blank" rel="noreferrer">
                  {set.name}
                </a>{' '}
                by {set.by} ({set.licence})
              </Fragment>
            ))}
          </p>
        )}
      </section>
      <Sureness model={model} onChange={onChange} />
    </>
  );
}

/** The slider: fewer wrong cases mean more riders that are missed. */
function Sureness({ model, onChange }) {
  const { curve } = model.in_use;
  const toast = useToast();
  const [sure, setSure] = useState(Math.round(model.sure * 100));
  const right = between(curve.sure, curve.right, sure / 100);
  const caught = between(curve.sure, curve.caught, sure / 100);
  const tooFew = caught < model.enough;
  const fine = right >= model.goal && !tooFew;
  const [save, { busy, error }] = useAction(async () => {
    onChange(await call('livedetection/model/', { json: { sure: sure / 100 } }));
    toast(`From now on the model has to be ${sure}% sure.`);
  });
  return (
    <section className="stack">
      <h2>How sure must it be before a rider goes to Review?</h2>
      <div className="key">
        <span>
          <i style={{ background: 'var(--c1)' }} />
          Cases that are right
        </span>
        <span>
          <i style={{ background: 'var(--c2)' }} />
          Riders without a helmet it catches
        </span>
      </div>
      <Lines
        label="A higher level gives more correct cases and catches fewer riders"
        height={260}
        x={curve.sure}
        xTicks={curve.sure.filter((_, n) => n % 2 === 0)}
        xWords={percent}
        y={LEVELS}
        yWords={percent}
        goal={{ value: model.goal, words: `Goal: ${percent(model.goal)} right` }}
        mark={sure / 100}
        series={[
          { name: 'right', color: 'var(--c1)', values: curve.right },
          { name: 'caught', color: 'var(--c2)', values: curve.caught },
        ]}
        tip={(n) => (
          <>
            At {percent(curve.sure[n])}: <b>{percent(curve.right[n])}</b> right, <b>{percent(curve.caught[n])}</b>{' '}
            caught
          </>
        )}
      />
      <div className="field level">
        <label htmlFor="sure">At least {sure}% sure</label>
        <input
          id="sure"
          type="range"
          min="60"
          max="95"
          value={sure}
          onChange={(event) => setSure(Number(event.target.value))}
        />
      </div>
      <Note
        tone={fine ? 'green' : 'amber'}
        icon={fine ? 'check' : 'alert'}
        title={
          fine
            ? 'Meets the goal'
            : `${tooFew ? 'It catches too few to judge' : 'Below the goal'}, so no cases are opened`
        }
        aria-live="polite"
      >
        <p>
          Of 100 cases sent to Review, about {Math.round(right * 100)} are right. Of 100 riders without a helmet, about{' '}
          {Math.round(caught * 100)} are caught.
        </p>
      </Note>
      {sure !== Math.round(model.sure * 100) && (
        <div className="row">
          <button className="btn" disabled={busy} onClick={save}>
            Use {sure}% from now on
          </button>
          <button className="btn quiet" onClick={() => setSure(Math.round(model.sure * 100))}>
            Back to {percent(model.sure)}
          </button>
        </div>
      )}
      {error && <p className="err">{error.message}</p>}
      <TableView
        head={['Sure at least', 'Cases right', 'Riders caught']}
        rows={curve.sure.map((level, n) => [percent(level), percent(curve.right[n]), percent(curve.caught[n])])}
      />
    </section>
  );
}

function Versions({ model, onChange }) {
  const toast = useToast();
  const [use, { busy, error }] = useAction(async (version) => {
    onChange(await call('livedetection/model/', { json: { version } }));
    toast(`${version} is in use now.`);
  });
  const rightOf = (card) => between(card.curve.sure, card.curve.right, model.sure);
  return (
    <section className="stack tight">
      <h2>Versions</h2>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Version</th>
              <th>Trained</th>
              <th className="num">Photos</th>
              <th className="num">“No helmet” right</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {model.versions.map((card) => (
              <tr key={card.name}>
                <td>
                  <b>{card.name}</b>
                </td>
                <td>{day(card.trained_at)}</td>
                <td className="num">
                  {(card.photos.train + card.photos.val + card.photos.test).toLocaleString('en-IN')}
                </td>
                <td className="num">{percent(rightOf(card))}</td>
                <td>
                  {card.name === model.in_use?.name ? (
                    <Chip tone="green" icon="check">
                      In use
                    </Chip>
                  ) : (
                    <button className="link" disabled={busy} onClick={() => use(card.name)}>
                      Use this one
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="err">{error.message}</p>}
    </section>
  );
}

// ---------- Training ----------

function Training({ model, onDone }) {
  const [run, setRun] = useState(model.training);
  const running = run?.state === 'running';

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => {
      const now = await call('livedetection/training-status/').catch(() => null);
      if (!now) return; // the next question may get an answer
      setRun(now);
      if (now.state !== 'running') onDone();
    }, 3000);
    return () => clearInterval(timer);
  }, [running, onDone]);

  if (running) return <Running run={run} onChange={setRun} />;
  return <Start model={model} last={run} onStarted={setRun} />;
}

function Start({ model: { photos, boxes_wanted: wanted, in_use: card }, last, onStarted }) {
  const [rounds, setRounds] = useState(100);
  const [start, { busy, error }] = useAction(async () =>
    onStarted(await call('livedetection/train-model/', { json: { rounds: Number(rounds) } })),
  );
  const short = Object.entries(photos.boxes).filter(([, boxes]) => boxes < wanted);
  return (
    <section className="stack">
      <h2>Train a {card ? 'better' : 'first'} model</h2>
      {last?.state === 'failed' && (
        <Note tone="red" icon="alert" title="The last training did not finish">
          <p>{last.message}</p>
        </Note>
      )}
      {last?.state === 'stopped' && <p className="note">The last training was stopped at round {last.round}.</p>}
      {photos.photos ? (
        <>
          <div className="stack boxes">
            {Object.entries(photos.boxes).map(([name, boxes]) => (
              <div key={name} className="stack tight">
                <div className="row between">
                  <b>{NAMES[name] || name}</b>
                  <span className="sub">
                    {boxes.toLocaleString('en-IN')} of {wanted.toLocaleString('en-IN')} boxes
                  </span>
                </div>
                <Bar share={boxes / wanted} tone={boxes < wanted ? 'amber' : 'green'} />
              </div>
            ))}
          </div>
          <p className="sub">
            {count(photos.photos, 'labelled photo')}: {photos.sides.train} to learn from, {photos.sides.val} to check on
            the way, {photos.sides.test} for the final test.
            {short.length > 0 &&
              ` A model you can rely on needs about ${wanted.toLocaleString('en-IN')} boxes of each kind. You can train before that.`}
          </p>
          <div className="row">
            <label className="row" htmlFor="rounds">
              Rounds
              <input
                id="rounds"
                className="input auto"
                type="number"
                min="1"
                max="300"
                value={rounds}
                onChange={(event) => setRounds(event.target.value)}
              />
            </label>
            <button className="btn" disabled={busy} onClick={start}>
              {busy ? 'Starting…' : 'Start training'}
            </button>
          </div>
          <p className="sub">
            It runs in the background and can take hours without a graphics card. notebooks/train_on_colab.ipynb does
            the same on a free one.
          </p>
        </>
      ) : (
        <p className="note">
          There are no training photos on this computer. <code>python manage.py get_photos</code> downloads the ones
          this model was made with. The README says how to add your own.
        </p>
      )}
      {error && (
        <p className="err" role="alert">
          {error.message}
        </p>
      )}
    </section>
  );
}

function Running({ run, onChange }) {
  const [stop, { busy, error }] = useAction(async () =>
    onChange(await call('livedetection/stop-training/', { method: 'POST' })),
  );
  const scores = run.scores || [];
  const last = scores[scores.length - 1];
  return (
    <section className="stack">
      <div className="row between">
        <h2>
          Training {run.version}: {run.round ? `round ${run.round} of ${run.rounds}` : 'getting ready'}
        </h2>
        <button className="btn quiet" disabled={busy || run.stopping} onClick={stop}>
          {run.stopping ? 'Stopping…' : 'Stop training'}
        </button>
      </div>
      <Bar share={run.round / run.rounds} />
      {scores.length > 0 && (
        <div>
          <h3>Score on the check photos after each round (mAP50)</h3>
          <Lines
            label={`Score after each round, now ${percent(last)}`}
            right={46}
            x={scores.map((_, n) => n + 1)}
            xTicks={scores.map((_, n) => n + 1).filter((n) => n === 1 || n % Math.ceil(scores.length / 6) === 0)}
            xWords={(n) => n}
            y={LEVELS}
            yWords={percent}
            series={[{ name: 'score', color: 'var(--c1)', values: scores, end: percent(last) }]}
            tip={(n) => (
              <>
                Round {n + 1}: <b>{percent(scores[n])}</b>
              </>
            )}
          />
        </div>
      )}
      <p className="sub">
        The best round is kept, not the last one, and training ends early when it stops getting better. You can close
        this page.
      </p>
      {error && <p className="err">{error.message}</p>}
    </section>
  );
}
