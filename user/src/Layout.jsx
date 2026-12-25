/* The frame of every page after the sign-in. The menu is at the bottom on a phone and at the top on a wide screen. */
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Icon, Logo, SampleData, SkipLink, usePageTop } from '@sentra/shared';

const MENU = [
  ['', 'challans', 'Challans'],
  ['vehicles', 'vehicles', 'Vehicles'],
  ['disputes', 'disputes', 'Disputes'],
  ['profile', 'user', 'Profile'],
];

export default function Layout() {
  const { pathname } = useLocation();
  const main = usePageTop(pathname);
  const [, first] = pathname.split('/');
  const here = first === 'challans' ? '' : first; // one challan belongs to the list on the first page
  return (
    <>
      <SkipLink />
      <div className="app">
        <nav className="dock" aria-label="Main menu">
          <Link className="mark-logo" to="/" aria-label="Sentra, your challans">
            <Logo />
          </Link>
          {MENU.map(([path, icon, name]) => (
            <Link key={name} to={`/${path}`} aria-current={path === here ? 'page' : undefined}>
              <Icon name={icon} />
              {name}
            </Link>
          ))}
        </nav>
        <main id="main" tabIndex={-1} ref={main}>
          <SampleData />
          <Outlet />
        </main>
      </div>
    </>
  );
}
