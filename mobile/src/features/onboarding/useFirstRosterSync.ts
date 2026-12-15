// The onboarding's first roster download: starts once on mount through the app's one sync
// controller (`syncNow('manual')`, plan Log "Phase 4 wiring rules"), with a retry.
import { useCallback, useEffect, useState } from 'react';

import { useRosterSync } from '../../app-shell/AppShellProvider';

export type FirstRosterSyncPhase = 'syncing' | 'synced' | 'failed';

export interface FirstRosterSync {
  syncPhase: FirstRosterSyncPhase;
  retrySync(): void;
}

export function useFirstRosterSync(): FirstRosterSync {
  const rosterSync = useRosterSync();
  const [syncPhase, setSyncPhase] = useState<FirstRosterSyncPhase>('syncing');

  // syncNow never rejects. Every outcome but 'synced' offers a retry; on 'device_revoked' the
  // device was wiped and the root gate replaces onboarding with Access Revoked.
  const downloadRoster = useCallback(
    () =>
      rosterSync.syncNow('manual').then((syncOutcome) => {
        setSyncPhase(syncOutcome === 'synced' ? 'synced' : 'failed');
      }),
    [rosterSync],
  );

  useEffect(() => {
    void downloadRoster();
  }, [downloadRoster]);

  function retrySync(): void {
    setSyncPhase('syncing');
    void downloadRoster();
  }

  return { syncPhase, retrySync };
}
