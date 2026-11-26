/**
 * Metro for the QCut npm-workspace monorepo.
 *  - watches the repository root so hoisted packages and packages/shared are visible
 *  - resolves `@qcut/shared` to packages/shared/dist (build it with `npm run build:shared`)
 *  - resolves the `@/` alias to ./src (same as tsconfig "paths")
 *  - dev server on port 8098 (8081 and 8088 belong to other local projects)
 */
const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');
const sharedEntry = path.join(workspaceRoot, 'packages', 'shared', 'dist', 'index.js');

/** Regex matching everything below a directory, with either path separator. */
const under = (...parts) => {
  const escaped = path
    .join(...parts)
    .split(/[\\/]/)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\\\/]');
  return new RegExp(`^${escaped}[\\\\/].*`);
};

const config = {
  watchFolders: [workspaceRoot],
  resolver: {
    nodeModulesPaths: [path.join(projectRoot, 'node_modules'), path.join(workspaceRoot, 'node_modules')],
    blockList: [
      under(workspaceRoot, '.dev-db'),
      under(workspaceRoot, '.npm-lock'),
      under(workspaceRoot, 'apps', 'web'),
      under(workspaceRoot, 'apps', 'api'),
      under(workspaceRoot, 'packages', 'shared', 'src'),
      under(projectRoot, 'android', 'build'),
      under(projectRoot, 'android', 'app', 'build'),
      under(projectRoot, 'android', '.gradle'),
      under(projectRoot, 'ios', 'Pods'),
      under(projectRoot, 'ios', 'build'),
      under(projectRoot, 'build'),
      // Native build output anywhere, including inside node_modules/<lib>/android after a Gradle build.
      // Without this Metro tries to crawl/watch tens of thousands of .cxx / build files and stops responding.
      /[\\/]android[\\/](build|\.cxx|\.gradle|app[\\/]build|app[\\/]\.cxx)[\\/].*/,
      /[\\/]\.cxx[\\/].*/,
      /[\\/]\.git[\\/].*/,
      // Server/web-only packages hoisted into the root node_modules. The app never imports them. On Windows, Metro's
      // fallback watcher walks every directory under watchFolders, and walking these too pushes startup past its
      // 240 s limit ("Failed to start watch mode").
      ...[
        'next', '@next', 'prisma', '@prisma', 'embedded-postgres', '@embedded-postgres', '@nestjs', 'typescript',
        '@img', 'sharp', 'tailwindcss', '@tailwindcss', 'lightningcss', 'vitest', '@vitest', 'vite', 'esbuild',
        '@esbuild', 'rollup', '@rollup', 'fast-check', '@swc', 'caniuse-lite', '@node-rs', 'ts-node',
      ].map((pkg) => under(workspaceRoot, 'node_modules', pkg)),
      /[\\/]node_modules[\\/]lightningcss-[^\\/]+[\\/].*/,
    ],
    resolveRequest: (context, moduleName, platform) => {
      if (moduleName === '@qcut/shared') return { type: 'sourceFile', filePath: sharedEntry };
      if (moduleName.startsWith('@/')) {
        return context.resolveRequest(context, path.join(projectRoot, 'src', moduleName.slice(2)), platform);
      }
      return context.resolveRequest(context, moduleName, platform);
    },
  },
  server: { port: 8098 },
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
