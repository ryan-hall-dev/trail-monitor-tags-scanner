// The root gate (plan Decisions "Route gating", "Lock (Q9)"): resolveRootRoute(session) picks the
// one route group that may show, applied with Stack.Protected so nothing else is reachable, even by
// deep link. While the session is loading the native splash stays up and no route renders. The
// privacy cover sits above everything whenever the lock controller raises it.
import * as SplashScreen from 'expo-splash-screen';
import { Stack } from 'expo-router';
import { StatusBar, type StatusBarStyle } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppShellProvider, useAppStartup } from '../src/app-shell/AppShellProvider';
import { AppStartupFailedView } from '../src/app-shell/AppStartupFailedView';
import { GATED_ROOT_ROUTES, ROOT_ROUTE_SCREEN_NAMES } from '../src/app-shell/rootRouteScreens';
import { PrivacyCover } from '../src/components/PrivacyCover';
import { recordAppActivity } from '../src/session/appLock';
import { resolveRootRoute } from '../src/session/resolveRootRoute';
import { selectIsPrivacyCoverVisible, useSessionStore } from '../src/session/sessionStore';
import { ThemeProvider, useTheme, type Theme } from '../src/theme/ThemeProvider';

// Keep the native splash until the gate knows which screen to show. A rejection only means there
// is no splash to hold (e.g. tests); the app still works.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppShellProvider>
          <RootGate />
        </AppShellProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

// Every signed-in or onboarding screen opens under the Forest header band, so its status bar text is
// light in both themes. Only the plain-canvas views (loading, startup failure, the privacy cover)
// need dark text in the light theme.
function getStatusBarStyle(
  isCanvasShowing: boolean,
  colorScheme: Theme['colorScheme'],
): StatusBarStyle {
  if (colorScheme === 'dark' || !isCanvasShowing) return 'light';
  return 'dark';
}

function RootGate() {
  const rootRoute = useSessionStore(resolveRootRoute);
  const isPrivacyCoverVisible = useSessionStore(selectIsPrivacyCoverVisible);
  const { startupStatus, retryStartup } = useAppStartup();
  const { colors, colorScheme } = useTheme();
  const isStartupFailed = startupStatus === 'failed';
  const isReadyToShow = rootRoute !== 'loading' || isStartupFailed;

  useEffect(() => {
    if (isReadyToShow) SplashScreen.hideAsync().catch(() => undefined);
  }, [isReadyToShow]);

  return (
    // Capture phase, so every touch anywhere restarts the idle lock countdown, even when a child
    // (button, list, camera) handles it.
    <View
      testID="root-gate"
      style={[styles.root, { backgroundColor: colors.background }]}
      onTouchStartCapture={recordAppActivity}
    >
      {isStartupFailed ? (
        <AppStartupFailedView onRetry={retryStartup} />
      ) : (
        rootRoute !== 'loading' && (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            {GATED_ROOT_ROUTES.map((gatedRootRoute) => (
              <Stack.Protected key={gatedRootRoute} guard={rootRoute === gatedRootRoute}>
                {ROOT_ROUTE_SCREEN_NAMES[gatedRootRoute].map((screenName) => (
                  <Stack.Screen key={screenName} name={screenName} />
                ))}
              </Stack.Protected>
            ))}
          </Stack>
        )
      )}
      {isPrivacyCoverVisible && <PrivacyCover />}
      <StatusBar
        style={getStatusBarStyle(
          isStartupFailed || rootRoute === 'loading' || isPrivacyCoverVisible,
          colorScheme,
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
