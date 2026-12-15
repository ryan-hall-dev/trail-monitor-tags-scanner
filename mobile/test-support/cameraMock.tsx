// Minimal expo-camera stand-in, wired up in jest.setup.ts. `CameraView` renders a plain View, and
// tests can drive permissions and simulate a scanned barcode through `cameraMock`.
import type { BarcodeScanningResult, CameraViewProps, PermissionResponse } from 'expo-camera';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

export const CAMERA_VIEW_TEST_ID = 'mock-camera-view';

type PermissionStatusName = 'granted' | 'denied' | 'undetermined';

function buildPermissionResponse(status: PermissionStatusName): PermissionResponse {
  return {
    status: status as PermissionResponse['status'],
    granted: status === 'granted',
    canAskAgain: status !== 'denied',
    expires: 'never',
  } as PermissionResponse;
}

interface CameraMockState {
  /** What useCameraPermissions reports before any request. null means "still loading". */
  currentPermission: PermissionResponse | null;
  /** What requestPermission resolves with (and then reports). */
  permissionAfterRequest: PermissionResponse;
}

function createDefaultState(): CameraMockState {
  return {
    currentPermission: buildPermissionResponse('granted'),
    permissionAfterRequest: buildPermissionResponse('granted'),
  };
}

let currentState = createDefaultState();
let latestOnBarcodeScanned: CameraViewProps['onBarcodeScanned'];

function MockCameraView(props: CameraViewProps) {
  const { onBarcodeScanned } = props;
  useEffect(() => {
    latestOnBarcodeScanned = onBarcodeScanned;
    return () => {
      latestOnBarcodeScanned = undefined;
    };
  }, [onBarcodeScanned]);
  return <View testID={CAMERA_VIEW_TEST_ID}>{props.children}</View>;
}

function useCameraPermissions(): [
  PermissionResponse | null,
  () => Promise<PermissionResponse>,
  () => Promise<PermissionResponse>,
] {
  const [permission, setPermission] = useState(currentState.currentPermission);
  const requestPermission = async () => {
    currentState.currentPermission = currentState.permissionAfterRequest;
    setPermission(currentState.permissionAfterRequest);
    return currentState.permissionAfterRequest;
  };
  const getPermission = async () => {
    const latestPermission =
      currentState.currentPermission ?? buildPermissionResponse('undetermined');
    setPermission(latestPermission);
    return latestPermission;
  };
  return [permission, requestPermission, getPermission];
}

export const cameraModuleMock = {
  __esModule: true,
  CameraView: MockCameraView,
  useCameraPermissions,
};

export const cameraMock = {
  buildPermissionResponse,
  setPermission(options: {
    current?: PermissionResponse | null;
    afterRequest?: PermissionResponse;
  }): void {
    if (options.current !== undefined) currentState.currentPermission = options.current;
    if (options.afterRequest !== undefined) {
      currentState.permissionAfterRequest = options.afterRequest;
    }
  },
  /** Calls the onBarcodeScanned prop of the most recently rendered CameraView. Wrap in act(). */
  simulateBarcodeScanned(data: string): void {
    if (latestOnBarcodeScanned === undefined) {
      throw new Error('cameraMock: no CameraView with onBarcodeScanned is rendered.');
    }
    latestOnBarcodeScanned({ type: 'qr', data } as BarcodeScanningResult);
  },
  reset(): void {
    currentState = createDefaultState();
    latestOnBarcodeScanned = undefined;
  },
};
