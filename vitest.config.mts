import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    coverage: { include: ['src/**/domain/**', 'src/**/application/**'] },
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
