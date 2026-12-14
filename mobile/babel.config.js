// react-native-worklets/plugin must come before react-native-reanimated/plugin
// so the worklets runtime is registered before Reanimated v4 tries to use it.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      [
        'module-resolver',
        {
          extensions: ['.ios.ts', '.android.ts', '.ts', '.ios.tsx', '.android.tsx', '.tsx', '.jsx', '.js', '.json'],
          alias: {
            '@': './src',
            '@components': './src/components',
            '@screens': './src/screens',
            '@hooks': './src/hooks',
            '@lib': './src/lib',
            '@navigation': './src/navigation',
            '@theme': './src/theme',
          },
        },
      ],
      'react-native-worklets/plugin',
      'react-native-reanimated/plugin',
    ],
  };
};
