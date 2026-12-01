import { useEffect } from 'react';

function setMeta(name: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.name = name;
    document.head.appendChild(el);
  }
  el.content = content;
}

/**
 * Keeps <title> and <meta name="description"> in sync while navigating client-side.
 * The first paint already has the right tags: scripts/prerender.ts writes them into every
 * static page with the same dictionary keys (meta.*).
 *
 * `noindex` is for routes that are never prerendered and must not be indexed — personal pages and
 * views that would duplicate a page of their own (the hero tabs "My matches" and "Counters", whose
 * guide lives at /counters/:slug). Googlebot renders the SPA, sees the tag and drops the URL;
 * the tag is removed again when leaving the route, so the next page stays indexable.
 */
export function useDocumentMeta(title: string | undefined, description?: string, opts?: { noindex?: boolean }) {
  const noindex = opts?.noindex ?? false;
  useEffect(() => {
    if (title) document.title = title;
    if (description) setMeta('description', description);
  }, [title, description]);
  useEffect(() => {
    if (!noindex) return;
    setMeta('robots', 'noindex, follow');
    return () => document.head.querySelector('meta[name="robots"]')?.remove();
  }, [noindex]);
}
