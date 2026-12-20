import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Page } from '../components/UI';
import { useT } from '../i18n';
import { useDocumentMeta } from '../lib/seo';

/**
 * Shown on /api/* — the SPA only ever renders there when the Pages Functions didn't run (the daily quota of the
 * Free plan is used up and Pages answers with index.html instead). In practice that is "Sign in with Steam"
 * (/api/auth/steam/login, a full navigation) or the way back from Steam (/api/auth/steam/callback), which used
 * to end on the 404 page. The rest of the site keeps working without the Functions.
 */
export function ServerDown() {
  const { t } = useT();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  useDocumentMeta(`${t('down.title')} — Deadbuff`, t('down.text'), { noindex: true });

  // Steam's answer can't be replayed, so the way back from Steam starts over at /login. Anything else asks the
  // server again — at the router path, WITHOUT the language prefix the SPA may have added (/uk/api/… is a page,
  // only /api/… reaches the Functions)
  const retry = () => (pathname.startsWith('/api/auth/steam/callback') ? navigate('/login') : window.location.assign(pathname + search));

  return (
    <Page>
      <div className="container not-found">
        <h1 className="display">{t('down.title')}</h1>
        <p className="muted">{t('down.text')}</p>
        <div className="not-found__actions">
          <button type="button" className="btn btn--brass" onClick={retry}>
            {t('state.retry')}
          </button>
          <Link to="/" className="btn btn--ghost">
            {t('down.home')}
          </Link>
        </div>
      </div>
    </Page>
  );
}
