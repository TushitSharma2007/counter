import { useEffect, useState } from 'react';

// Three screens, in the URL hash: #/ (cafés), #/new, #/cafe/<id>.
export type Route = { name: 'list' } | { name: 'new' } | { name: 'cafe'; id: string };

function parse(hash: string): Route {
  const [, first, second] = hash.replace(/^#/, '').split('/');
  if (first === 'new') return { name: 'new' };
  if (first === 'cafe' && second) return { name: 'cafe', id: second };
  return { name: 'list' };
}

export const href = (route: Route): string =>
  route.name === 'list' ? '#/' : route.name === 'new' ? '#/new' : `#/cafe/${route.id}`;

export function go(route: Route): void {
  window.location.hash = href(route);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parse(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return route;
}
