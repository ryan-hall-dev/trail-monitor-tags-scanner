// Guards against an undeclared route: expo-router adds a route file that the root layout does not
// declare to the Stack WITHOUT a Stack.Protected guard, so it would be reachable while locked or
// not activated. Every route file under app/ must be declared in ROOT_ROUTE_SCREEN_NAMES.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { ROOT_ROUTE_SCREEN_NAMES } from '../../src/app-shell/rootRouteScreens';

const APP_DIRECTORY = path.join(__dirname, '..', '..', 'app');
const ROUTE_FILE_PATTERN = /\.tsx?$/;
// Layouts and special files (+native-intent, +not-found, ...) are not Stack screens.
const isRouteFileName = (fileName: string) =>
  ROUTE_FILE_PATTERN.test(fileName) && !fileName.startsWith('_') && !fileName.startsWith('+');

/** Root Stack screen names, as expo-router derives them from the app/ directory. */
function listRootStackScreenNames(directoryPath: string, routePrefix: string): string[] {
  const screenNames: string[] = [];
  for (const entryName of readdirSync(directoryPath)) {
    const entryPath = path.join(directoryPath, entryName);
    if (statSync(entryPath).isDirectory()) {
      const directoryRoute = `${routePrefix}${entryName}`;
      // A directory with its own _layout is one screen of the root Stack.
      const hasLayout = readdirSync(entryPath).some((fileName) => /^_layout\.tsx?$/.test(fileName));
      if (hasLayout) screenNames.push(directoryRoute);
      else screenNames.push(...listRootStackScreenNames(entryPath, `${directoryRoute}/`));
    } else if (isRouteFileName(entryName)) {
      screenNames.push(`${routePrefix}${entryName.replace(ROUTE_FILE_PATTERN, '')}`);
    }
  }
  return screenNames;
}

describe('ROOT_ROUTE_SCREEN_NAMES', () => {
  const declaredScreenNames = Object.values(ROOT_ROUTE_SCREEN_NAMES).flat();

  it('declares every route file under app/ behind a gate', () => {
    const undeclaredScreenNames = listRootStackScreenNames(APP_DIRECTORY, '').filter(
      (screenName) => !declaredScreenNames.includes(screenName),
    );
    expect(undeclaredScreenNames).toEqual([]);
  });

  it('declares only routes that exist (a missing one is only a runtime warning)', () => {
    const existingScreenNames = listRootStackScreenNames(APP_DIRECTORY, '');
    expect(declaredScreenNames.filter((name) => !existingScreenNames.includes(name))).toEqual([]);
  });

  it('gates the report-tag route behind the unlocked tabs group', () => {
    expect(ROOT_ROUTE_SCREEN_NAMES.tabs).toContain('report-tag');
  });

  it('declares each screen behind exactly one gate', () => {
    expect(new Set(declaredScreenNames).size).toBe(declaredScreenNames.length);
  });
});
