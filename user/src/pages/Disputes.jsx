import { Link } from 'react-router-dom';
import { Chip, Empty, Page, Show, dayName, file, useApi, useSession } from '@sentra/shared';

const STATE = {
  waiting: ['Being checked', 'amber', 'clock'],
  accepted: ['Accepted', 'green', 'check'],
  kept: ['Not accepted', '', 'x'],
};

export default function Disputes() {
  const { user_id: me } = useSession();
  const disputes = useApi(`userdisputes/history/${me}/`, { every: 30000 });
  return (
    <Page title="Your disputes">
      <Show of={disputes}>
        {({ disputes: list }) =>
          list.length ? (
            list.map((dispute) => <One key={dispute.id} dispute={dispute} />)
          ) : (
            <Empty
              icon="disputes"
              title="No disputes"
              action={
                <Link className="btn quiet" to="/">
                  See your challans
                </Link>
              }
            >
              If a challan is wrong, open it and choose “This is wrong”.
            </Empty>
          )
        }
      </Show>
    </Page>
  );
}

function One({ dispute: { challan, reason, text, status, reply, at, file: proof } }) {
  const [words, tone, icon] = STATE[status];
  return (
    <article className="box stack tight">
      <div className="row between">
        <h2>{reason}</h2>
        <Chip tone={tone} icon={icon}>
          {words}
        </Chip>
      </div>
      <p className="quote">{text}</p>
      {reply && (
        <div className="note">
          <b>Officer’s reply</b>
          <p className="quote">{reply}</p>
        </div>
      )}
      <p className="row small">
        <span className="sub">{dayName(at)}</span>
        <Link to={`/challans/${challan}`}>Challan {challan}</Link>
        {proof && (
          <a href={file(proof)} target="_blank" rel="noreferrer">
            Your file
          </a>
        )}
      </p>
    </article>
  );
}
