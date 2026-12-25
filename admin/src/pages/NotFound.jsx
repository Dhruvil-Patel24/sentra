import { Link } from 'react-router-dom';
import { Empty, Page } from '@sentra/shared';

export default function NotFound() {
  return (
    <Page name="Page not found">
      <Empty
        icon="search"
        title="There is no page here"
        action={
          <Link className="btn quiet" to="/">
            Go to the overview
          </Link>
        }
      >
        The address may be old or mistyped.
      </Empty>
    </Page>
  );
}
