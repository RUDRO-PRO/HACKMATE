const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
const workspaceRoot = path.resolve(__dirname, '../..');
config.watchFolders = [...new Set([...config.watchFolders, path.join(workspaceRoot, 'packages/shared')])];
config.resolver.nodeModulesPaths = [...new Set([
  path.join(__dirname, 'node_modules'),
  path.join(workspaceRoot, 'node_modules'),
  ...config.resolver.nodeModulesPaths,
])];
module.exports = withNativeWind(config, { input: './global.css', inlineRem: 16, disableTypeScriptGeneration: true });
