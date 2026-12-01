/**
 * Adds plugins/health-intents/FuelHealthIntents.swift to the app's own target: App Intents must be
 * compiled into the app (not a pod, not the widget) for Shortcuts to list them.
 */
const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withXcodeProject } = require('expo/config-plugins');

const FILE = 'FuelHealthIntents.swift';

module.exports = function withHealthIntents(config) {
  config = withDangerousMod(config, [
    'ios',
    async (c) => {
      const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
      const dest = path.join(c.modRequest.platformProjectRoot, name, FILE);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(__dirname, 'health-intents', FILE), dest);
      return c;
    },
  ]);
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    const filepath = `${name}/${FILE}`;
    if (!c.modResults.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: name, project: c.modResults });
    }
    return c;
  });
};
