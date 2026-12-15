// Whether this device has a camera at all (false in the iOS Simulator). The Scan screen then shows
// its "No camera" empty state instead of a black preview.
import { CameraView } from 'expo-camera';

import { logger } from '../../logging/logger';

/**
 * Never rejects. When the check itself fails, the camera is assumed to be present: the preview's
 * onMountError still switches to the "No camera" state if it is not.
 */
export async function checkIsCameraAvailable(): Promise<boolean> {
  try {
    return await CameraView.isAvailableAsync();
  } catch (availabilityCheckError) {
    logger.warn('scanner.camera_availability_check_failed', { error: availabilityCheckError });
    return true;
  }
}
