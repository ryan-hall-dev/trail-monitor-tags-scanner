// Parses the path expo-router hands to `redirectSystemPath` (app/+native-intent.tsx). It is either a
// full URL (`trailmonitortags-demo://debug/scan?payload=...`, where `debug` is the URL host) or a
// plain path (`/debug/scan?payload=...`). Production code: holds no demo data.

export interface ParsedDeepLink {
  /** Path segments with the scheme removed, e.g. ['debug', 'scan']. */
  routeSegments: string[];
  queryParameters: Record<string, string>;
}

const URL_SCHEME_PREFIX_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

function parseQueryString(queryString: string): Record<string, string> {
  // No prototype: a `__proto__` or `constructor` key is stored as a plain (and so unknown) key.
  const queryParameters: Record<string, string> = Object.create(null);
  for (const queryPair of queryString.split('&')) {
    if (queryPair === '') continue;
    const separatorIndex = queryPair.indexOf('=');
    const encodedName = separatorIndex === -1 ? queryPair : queryPair.slice(0, separatorIndex);
    const encodedValue = separatorIndex === -1 ? '' : queryPair.slice(separatorIndex + 1);
    // decodeURIComponent throws on malformed escapes; callers treat a throw as a rejected link.
    const decode = (encoded: string) => decodeURIComponent(encoded.replace(/\+/g, ' '));
    queryParameters[decode(encodedName)] = decode(encodedValue);
  }
  return queryParameters;
}

/** Throws on a malformed percent-escape. */
export function parseDeepLink(path: string): ParsedDeepLink {
  const pathWithoutScheme = path.replace(URL_SCHEME_PREFIX_PATTERN, '');
  const pathWithoutFragment = pathWithoutScheme.split('#')[0] ?? '';
  const queryStartIndex = pathWithoutFragment.indexOf('?');
  const routePart =
    queryStartIndex === -1 ? pathWithoutFragment : pathWithoutFragment.slice(0, queryStartIndex);
  const queryPart = queryStartIndex === -1 ? '' : pathWithoutFragment.slice(queryStartIndex + 1);
  return {
    routeSegments: routePart.split('/').filter((segment) => segment !== ''),
    queryParameters: parseQueryString(queryPart),
  };
}

/** True for any `debug/...` link. Every build must handle these; only demo builds act on them. */
export function isDebugDeepLink(parsedDeepLink: ParsedDeepLink): boolean {
  return parsedDeepLink.routeSegments[0]?.toLowerCase() === 'debug';
}
