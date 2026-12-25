/*
 * The Vite settings of both apps.
 *
 * The apps call the server under their own address (/api/...), and Vite passes these calls on. So there is one place
 * that knows where the server is, and the browser never has to ask a second address for permission.
 */
import react from '@vitejs/plugin-react';

export function app({ port }) {
  const proxy = { '/api': { target: process.env.SENTRA_SERVER || 'http://127.0.0.1:8000', changeOrigin: true } };
  return {
    plugins: [react()],
    server: { port, strictPort: true, proxy },
    preview: { port, strictPort: true, proxy },
    build: { outDir: 'build' },
    test: { environment: 'jsdom', setupFiles: '../shared/test/setup.js', css: false, restoreMocks: true },
  };
}
