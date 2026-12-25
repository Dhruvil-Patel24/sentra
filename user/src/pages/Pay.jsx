import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Amounts, Page, Pick, Show, call, isOpen, money, prettyPlate, useAction, useToast } from '@sentra/shared';
import { useChallan } from '../useChallan.js';

const WAYS = ['UPI', 'Debit or credit card', 'Net banking'];

export default function Pay() {
  const { id, me, challan } = useChallan();
  return (
    <Page name={`Pay challan ${id}`} back={{ to: `/challans/${id}`, children: 'Back to the challan' }}>
      <Show of={challan}>
        {(c) => (isOpen(c) ? <PayForm challan={c} me={me} /> : <Navigate to={`/challans/${id}`} replace />)}
      </Show>
    </Page>
  );
}

function PayForm({ challan, me }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [how, setHow] = useState(WAYS[0]);
  const [pay, { busy, error }] = useAction(async () => {
    const paid = await call(`userviolations/pay/${me}/`, { json: { violation_id: challan.id, method: how } });
    // Back to the page it came from, or the challan would be in the history twice
    if (state?.fromChallan) navigate(-1);
    else navigate(`/challans/${challan.id}`, { replace: true });
    toast(`Paid ${money(paid.amounts.total)}. Your receipt is ready.`);
  });
  const total = money(challan.amounts.total);
  return (
    <>
      <h1>Pay {total}</h1>
      <p className="sub">
        Challan {challan.id}, {prettyPlate(challan.plate)}
      </p>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          pay();
        }}
      >
        <fieldset className="stack tight">
          <legend>Pay with</legend>
          {WAYS.map((way) => (
            <Pick key={way} name="how" checked={how === way} onChange={() => setHow(way)}>
              {way}
            </Pick>
          ))}
        </fieldset>
        <dl className="kv">
          <Amounts challan={challan} />
        </dl>
        {error && (
          <p className="err" role="alert">
            {error.message}
          </p>
        )}
        <button className="btn full" disabled={busy}>
          {busy ? 'Paying…' : `Pay ${total}`}
        </button>
        <p className="sub small">This is a demo payment. No money moves.</p>
      </form>
    </>
  );
}
