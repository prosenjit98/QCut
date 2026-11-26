import path from 'node:path';
import type { NextConfig } from 'next';

// Container builds set NEXT_OUTPUT=standalone: a self-contained server.js plus only the node_modules it needs
// (run with `node .next/standalone/apps/web/server.js`). Local `next start` keeps the normal output.
const standalone = process.env.NEXT_OUTPUT === 'standalone';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // @qcut/shared is a workspace package compiled to CommonJS (packages/shared/dist).
  transpilePackages: ['@qcut/shared'],
  images: { unoptimized: true },
  poweredByHeader: false,
  ...(standalone && {
    output: 'standalone',
    // Monorepo: trace files from the repo root so the workspace package is included.
    outputFileTracingRoot: path.join(__dirname, '../..'),
  }),
};

export default nextConfig;
