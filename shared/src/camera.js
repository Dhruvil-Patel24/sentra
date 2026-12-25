/* The camera of this device, or a plain sentence that says why it can't be used. */
import { Problem } from './api.js';

const REASONS = {
  NotFoundError: 'No camera was found on this device.',
  NotAllowedError: 'The camera is blocked. Allow it from the camera icon in the address bar, then start again.',
  NotReadableError: 'Another app is using the camera. Close it, then start again.',
};

/**
 * Shows the camera in a <video>.
 *   wishes  what getUserMedia takes for video, for example { facingMode: 'user' }
 *   signal  ends it. The camera is then switched off, also when it was still opening.
 */
export async function openCamera(video, wishes, signal) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Problem(
      `Browsers allow a camera only on https or localhost. Open this page under http://localhost:${window.location.port}.`,
    );
  }
  let stream;
  const close = () => stream?.getTracks().forEach((track) => track.stop());
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: wishes });
    signal.throwIfAborted();
    signal.addEventListener('abort', close);
    video.srcObject = stream;
    await video.play();
    return stream;
  } catch (error) {
    close();
    throw new Problem(
      REASONS[error.name] || 'The camera could not be started. Close other apps that use it, then try again.',
    );
  }
}

/** The picture that the video shows right now, as a JPEG. canvas: where it is drawn, so it can be shown as well. */
export function snap(video, canvas, widest) {
  canvas.width = Math.min(widest, video.videoWidth);
  canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
}
