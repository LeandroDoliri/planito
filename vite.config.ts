import { defineConfig } from 'vite';

// GitHub Pages sirve el sitio en /planito/. En desarrollo se sigue usando la raíz.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/planito/' : '/',
}));
