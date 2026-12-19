'use strict';

const _ = require('lodash');
const Yaml = require('./../lib/yaml');
const path = require('path');
const yaml = new Yaml();
const fs = require('fs');

/**
 * Returns the entrypoint, command and working dir of an image.
 *
 * @param {object} docker The docker client
 * @param {string} image The image
 * @return {Promise<{entrypoint: *, command: *, working_dir: (string|null)}>} The image defaults
 */
const inspectImage = async (docker, image) => {
  const imageInfo = await docker.getImage(image).inspect();
  const config = _.get(imageInfo, 'Config', {});
  const containerConfig = _.get(imageInfo, 'ContainerConfig', {});
  return {
    entrypoint: config.Entrypoint ?? containerConfig.Entrypoint ?? null,
    command: config.Cmd ?? containerConfig.Cmd ?? null,
    working_dir: config.WorkingDir ?? containerConfig.WorkingDir ?? null,
  };
};

/**
 * compose ignores the CMD of the image as soon as the service sets its own entrypoint
 *
 * @param {object} service The compose service, modified in place
 * @param {object} info The image defaults from inspectImage
 */
const applyImageDefaults = (service, info) => {
  if (!service.command && !service.entrypoint) service.command = info.command;
  if (!service.entrypoint) service.entrypoint = info.entrypoint;
  if (!service.working_dir) service.working_dir = info.working_dir || '/';
};

/**
 * Fills in missing entrypoints, commands and working dirs from the service images, building them if needed.
 *
 * @param {object[]} composeData The compose data, modified in place
 * @param {object|undefined} docker The docker client, without one nothing gets filled in
 * @param {object} log The logger
 * @param {object} engine The engine
 * @param {string[]} composeFilePaths The compose files
 * @param {string} project The project name
 * @param {string[]} envFiles The env files
 * @param {string} orchestratorSeperator The container name separator
 * @return {Promise<object[]>} The compose data
 */
const resolveServiceCommands = async (composeData, docker, log, engine, composeFilePaths, project, envFiles, orchestratorSeperator) => {
  if (!docker) return composeData;

  for (const data of composeData) {
    const services = _.get(data, 'services', {});
    for (const [serviceName, service] of Object.entries(services)) {
      if (service.entrypoint && service.command && service.working_dir) continue;

      const image = service.image ?? project + orchestratorSeperator + serviceName;
      try {
        applyImageDefaults(service, await inspectImage(docker, image));
      } catch (e) {
        const serviceNames = _.keys(services);
        const pullable = serviceNames.filter(name => !services[name].build);
        const local = serviceNames.filter(name => services[name].build);

        try {
          await engine.build({compose: composeFilePaths, project, opts: {pullable, local, envFiles}});
          applyImageDefaults(service, await inspectImage(docker, image));
        } catch (e) {
          log.error('Failed to build/pull compose docker images, continuing without entrypoint override: %s', e.message);
          log.debug('%s', e.stack);
        }
      }
    }
  }

  return composeData;
};

/**
 * This just runs `docker compose --project-name ${project} -f ${files} config -o ${outputFile}` to resolve
 * things like relative paths so they still work once we dump this into the lando config root
 *
 * @param {string[]} files The compose files
 * @param {string} dir The dir relative files resolve against
 * @param {string} landoComposeConfigDir The dir for the resolved compose file
 * @param {object} engine The engine
 * @param {string} project The project name
 * @param {string[]} envFiles The env files
 * @param {object} log The logger
 * @param {string} orchestratorSeperator The container name separator
 * @return {Promise<object[]>} The compose data
 */
module.exports = async (files, dir, landoComposeConfigDir, engine, project, envFiles, log, orchestratorSeperator) => {
  const composeFilePaths = _(require('./normalize-files')(files, dir)).value();
  if (_.isEmpty(composeFilePaths)) {
    return [];
  }

  if (!engine) {
    return _(composeFilePaths)
      .map(file => yaml.load(file))
      .value();
  }

  const outputFile = path.join(landoComposeConfigDir, 'resolved-compose-config.yml');
  fs.mkdirSync(path.dirname(outputFile), {recursive: true});
  await engine.compose('config', {compose: composeFilePaths, project, opts: {envFiles, cmd: ['-o', outputFile]}});
  const result = yaml.load(outputFile);
  fs.unlinkSync(outputFile);

  return resolveServiceCommands([result], engine.docker, log, engine, composeFilePaths, project, envFiles, orchestratorSeperator);
};
