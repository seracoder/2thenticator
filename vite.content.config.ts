import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The autofill bridge runs as a classic content script (injected on demand via
// chrome.scripting.executeScript), so it must be a single IIFE file with no imports.
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome120',
    lib: {
      entry: resolve(__dirname, 'src/content/fill.ts'),
      formats: ['iife'],
      name: 'TwothenticatorFill',
      fileName: () => 'content.js',
    },
  },
});
