/* What jsdom does not have, and a clean page after each test. */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { signOut } from '../src/api.js';

afterEach(() => {
  cleanup();
  signOut();
  window.history.replaceState(null, '', '/');
});

window.scrollTo = () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
};
HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function close() {
  this.open = false;
};
// Nothing is drawn in a test. The pictures are checked in a real browser.
HTMLCanvasElement.prototype.getContext = () =>
  new Proxy({}, { get: (_, name) => (name === 'measureText' ? () => ({ width: 50 }) : () => {}), set: () => true });
