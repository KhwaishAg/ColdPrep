import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  plugins: [
    // NestJS relies on decorator metadata, which esbuild does not emit.
    swc.vite({ module: { type: 'es6' } }),
  ],
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    root: '.',
  },
});
