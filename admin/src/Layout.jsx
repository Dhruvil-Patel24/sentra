/* The frame around every page: the menu with what is waiting, and the page itself. */
import { createContext, useContext, useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Icon, Logo, SampleData, SkipLink, signOut, useApi, usePageTop, useSession } from '@sentra/shared';

const MENU = [
  ['', 'overview', 'Overview'],
  ['live', 'live', 'Live camera'],
  ['review', 'review', 'Review', 'cases'],
  ['challans', 'challans', 'Challans'],
  ['disputes', 'disputes', 'Disputes', 'disputes'],
  ['vehicles', 'vehicles', 'Vehicles', 'papers'],
  ['model', 'model', 'Model'],
];

const Stats = createContext(null);
/** The numbers of the first page. The menu shows some of them too, so they are asked for once and shared. */
export const useStats = () => useContext(Stats);

export default function Layout() {
  const stats = useApi('dashboard/stats/', { every: 15000 });
  const session = useSession();
  const page = useLocation().pathname.split('/')[1];
  const main = usePageTop(page);
  const menu = useRef(null);

  useEffect(() => {
    // On a phone the menu is one long row. It moves so that the page you are on is always in sight.
    const here = menu.current.querySelector('[aria-current="page"]');
    if (here) menu.current.scrollLeft = here.offsetLeft - (menu.current.clientWidth - here.offsetWidth) / 2;
  }, [page]);

  return (
    <Stats.Provider value={stats}>
      <SkipLink />
      <div className="app">
        <nav className="side" aria-label="Main menu" ref={menu}>
          <Link className="mark-logo" to="/" aria-label="Sentra, overview">
            <Logo />
          </Link>
          {MENU.map(([path, icon, name, waiting]) => {
            const number = waiting && stats.data?.waiting[waiting];
            return (
              <NavLink key={name} to={`/${path}`} end={!path}>
                <Icon name={icon} />
                {name}
                {number > 0 && (
                  <span className="n">
                    {number}
                    <span className="vh"> waiting</span>
                  </span>
                )}
              </NavLink>
            );
          })}
          <button className="out" onClick={signOut} title={`Signed in as ${session.name}`}>
            <Icon name="out" />
            Log out
          </button>
        </nav>
        <main id="main" tabIndex={-1} ref={main}>
          <SampleData />
          <Outlet />
        </main>
      </div>
    </Stats.Provider>
  );
}
