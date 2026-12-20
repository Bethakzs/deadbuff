import { AnimatePresence } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { sendPageView } from './lib/admin';
import { AboutPage } from './pages/About';
import { AdminPage } from './pages/Admin';
import { AccountPage } from './pages/Account';
import { BuildsPage } from './pages/Builds';
import { ComparePage } from './pages/Compare';
import { CountersIndexPage, CountersPage } from './pages/Counters';
import { DashboardPage } from './pages/Dashboard';
import { DraftPage } from './pages/Draft';
import { HeroPage } from './pages/hero/HeroPage';
import { HeroesPage } from './pages/Heroes';
import { HomePage } from './pages/Home';
import { ItemPage } from './pages/Item';
import { ItemsPage } from './pages/Items';
import { LeaderboardPage } from './pages/Leaderboard';
import { LoginPage } from './pages/Login';
import { MatchPage } from './pages/Match';
import { MatchesPage } from './pages/Matches';
import { NotFound } from './pages/NotFound';
import { ServerDown } from './pages/ServerDown';
import { PatchesPage } from './pages/Patches';
import { PlayerPage } from './pages/Player';
import { PlayersPage } from './pages/Players';
import { ProsPage } from './pages/Pros';
import { TierListPage } from './pages/TierList';
import { WikiPage } from './pages/wiki';

/** Top-level section of the path — switching hero tabs shouldn't replay the page transition. */
const sectionKey = (path: string) => path.split('/').slice(0, 3).join('/');

export default function App() {
  const location = useLocation();
  const key = sectionKey(location.pathname);
  const first = useRef(true);

  // Scroll to top on navigation — but not on mount, so switching language (which remounts the
  // router) keeps the reader where they were.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [key]);

  // one page view per path for the owner's stats (/admin); the full URL path keeps the language prefix
  useEffect(() => {
    sendPageView(window.location.pathname);
  }, [location.pathname]);

  return (
    <Layout>
      <AnimatePresence mode="wait" initial={false}>
        <Routes location={location} key={key}>
          <Route path="/" element={<HomePage />} />
          <Route path="/heroes" element={<HeroesPage />} />
          <Route path="/tier-list" element={<TierListPage />} />
          <Route path="/heroes/:slug/:tab?" element={<HeroPage />} />
          <Route path="/items" element={<ItemsPage />} />
          <Route path="/items/:slug" element={<ItemPage />} />
          <Route path="/builds" element={<BuildsPage />} />
          <Route path="/players" element={<PlayersPage />} />
          <Route path="/players/:accountId" element={<PlayerPage />} />
          <Route path="/me" element={<DashboardPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/draft" element={<DraftPage />} />
          <Route path="/counters" element={<CountersIndexPage />} />
          <Route path="/counters/:slug" element={<CountersPage />} />
          <Route path="/matches" element={<MatchesPage />} />
          <Route path="/matches/:matchId" element={<MatchPage />} />
          <Route path="/patches" element={<PatchesPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/pros" element={<ProsPage />} />
          <Route path="/wiki/:slug?" element={<WikiPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/admin" element={<AdminPage />} />
          {/* only reached when Pages Functions are down and /api/* falls back to the SPA (e.g. Sign in with Steam) */}
          <Route path="/api/*" element={<ServerDown />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AnimatePresence>
    </Layout>
  );
}
