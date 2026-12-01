const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, '../../packages/shared')];
module.exports = withNativeWind(config, { input: './global.css', inlineRem: 16, disableTypeScriptGeneration: true });
