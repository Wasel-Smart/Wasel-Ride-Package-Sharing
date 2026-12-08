const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');
const sharedPackageRoot = path.resolve(workspaceRoot, 'packages/shared');

const config = getDefaultConfig(projectRoot);

// Watch monorepo shared package so Metro resolves ../../packages/shared/* imports
config.watchFolders = [sharedPackageRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// The mobile app imports shared design tokens from the repository workspace.
// Metro only watches `mobile/` by default, so include the workspace root for
// local development and production exports.
const workspaceRoot = path.resolve(__dirname, '..');
config.watchFolders = [workspaceRoot, path.join(workspaceRoot, 'packages', 'shared')];

// Enable symlinks for monorepo support
config.resolver.unstable_enableSymlinks = true;

// Add support for additional file extensions
config.resolver.sourceExts = [...config.resolver.sourceExts, 'cjs', 'mjs'];

// Optimize bundle size
config.transformer.minifierConfig = {
  compress: {
    drop_console: process.env.NODE_ENV === 'production',
  },
};

// Enable faster refresh
config.server = {
  ...config.server,
  enhanceMiddleware: (middleware) => {
    return (req, res, next) => {
      return middleware(req, res, next);
    };
  },
};

module.exports = config;
