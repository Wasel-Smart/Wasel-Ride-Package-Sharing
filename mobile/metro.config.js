const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const sharedPackageRoot = path.resolve(projectRoot, '../packages/shared');

const config = getDefaultConfig(projectRoot);

// The shared tokens package lives outside the mobile app root. Keep only that
// workspace visible to Metro and resolve its package name to the source.
config.watchFolders = [sharedPackageRoot];
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  '@wasel/shared': sharedPackageRoot,
};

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
