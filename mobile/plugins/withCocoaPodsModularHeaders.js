const { withPodfile } = require('@expo/config-plugins');

module.exports = function withCocoaPodsModularHeaders(config) {
  return withPodfile(config, config => {
    const podfile = config.modResults.contents;

    if (!podfile.includes('use_modular_headers!')) {
      const platformLine = /^platform :ios,.*$/m;
      if (!platformLine.test(podfile)) {
        throw new Error('Wasel Podfile is missing its iOS platform declaration.');
      }

      config.modResults.contents = podfile.replace(
        platformLine,
        match => `${match}\n\n# Required by Firebase Swift pods when CocoaPods links static libraries.\nuse_modular_headers!`,
      );
    }

    return config;
  });
};
