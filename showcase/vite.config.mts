import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [preact({ prefreshEnabled: false, devToolsEnabled: false, reactAliasesEnabled: false })],
  resolve: {
    // 共享 UI kit（ADR 0056）：`@ui-kit/*` → 仓库根 `src/ui-kit/*`
    alias: {
      '@ui-kit': fileURLToPath(new URL('../src/ui-kit', import.meta.url)),
    },
  },
  // dev 时读取仓库根（showcase 目录之外）的 src/ui-kit 必须放行
  server: {
    port: 5199,
    strictPort: false,
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
  },
  base: './',
  build: { outDir: '../.tmp/showcase-dist', emptyOutDir: true, target: 'es2022', sourcemap: false },
});
