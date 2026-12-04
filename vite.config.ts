import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { defineConfig, Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface ReleaseInfo {
  codeHash: string;
  buildTimestamp: number;
  releaseIso: string;
}

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(fullPath, out);
    } else if (entry.isFile() && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      out.push(fullPath);
    }
  }
  return out;
}

function computeSourceReleaseInfo(rootDir: string): ReleaseInfo {
  const files: string[] = [];
  collectSourceFiles(path.join(rootDir, 'src'), files);
  const indexHtml = path.join(rootDir, 'index.html');
  const pkgJson = path.join(rootDir, 'package.json');
  if (fs.existsSync(indexHtml)) files.push(indexHtml);
  if (fs.existsSync(pkgJson)) files.push(pkgJson);

  files.sort();
  const hash = crypto.createHash('sha256');
  let maxMtimeMs = 0;

  for (const filePath of files) {
    try {
      const stat = fs.statSync(filePath);
      const mtime = Math.floor(stat.mtimeMs);
      if (mtime > maxMtimeMs) maxMtimeMs = mtime;
      const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
      hash.update(rel);
      hash.update('\0');
      hash.update(fs.readFileSync(filePath));
      hash.update('\0');
    } catch {}
  }

  const buildTimestamp = maxMtimeMs || Date.now();
  return {
    codeHash: hash.digest('hex').slice(0, 12),
    buildTimestamp,
    releaseIso: new Date(buildTimestamp).toISOString(),
  };
}

function mefisaReleaseVersionPlugin(releaseInfo: ReleaseInfo): Plugin {
  const payload = JSON.stringify(releaseInfo, null, 2);
  return {
    name: 'mefisa-release-version',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        if (cleanUrl === '/version.json' || cleanUrl.endsWith('/version.json')) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          res.end(payload);
          return;
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload,
      });
    },
  };
}

export default defineConfig(() => {
  const releaseInfo = computeSourceReleaseInfo(__dirname);
  return {
    base: './',
    define: {
      __APP_RELEASE_INFO__: JSON.stringify(releaseInfo),
    },
    plugins: [react(), tailwindcss(), mefisaReleaseVersionPlugin(releaseInfo)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
