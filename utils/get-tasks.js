'use strict';

const _ = require('lodash');
const fs = require('fs');
const path = require('path');

// @NOTE: the various caches below are all optional config keys so they may be undefined
const exists = require('./exists-sync');

/**
 * Helper to determine bootstrap level
 *
 * @param {object} config The merged app config
 * @param {string} command The tooling command id
 * @return {string} The bootstrap level eg app|engine
 */
const getBsLevel = (config, command) => {
  // only a full app bootstrap has the factory that builds the _init service
  const task = _.find(config.tooling, {id: command});
  const cmds = _.flatten([
    _.castArray(task?.cmd ?? []),
    _.get(config, `events.pre-${command}`, []),
    _.get(config, `events.post-${command}`, []),
  ]);
  if (task?.service === '_init' || _.some(cmds, cmd => _.has(cmd, '_init'))) return 'app';

  if (_.has(config, `tooling.${command}.level`)) return config.tooling[command].level;
  else if (task.level) return task.level;
  else return (!exists(config.composeCache)) ? 'app' : 'engine';
};

/**
 * Helper to load cached file without cache module
 *
 * @param {string} file The cache file
 * @return {*} The cached data or an empty object
 */
const loadCacheFile = file => {
  try {
    return JSON.parse(JSON.parse(fs.readFileSync(file, {encoding: 'utf-8'})));
  } catch (e) {
    fs.rmSync(file, {force: true, retryDelay: 201, maxRetries: 16, recursive: true});
    return {};
  }
};

/**
 * Helper to run the app task runner
 *
 * @param {string} command The tooling command
 * @return {function(object, object): Promise<*>} The task runner taking argv and the lando instance
 */
const appRunner = command => (argv, lando) => {
  const app = lando.getApp(argv._app.root);
  const service = _.get(app.config, `tooling.${command}.service`, '');
  return lando.events.emit('pre-app-runner', app)
  .then(() => lando.events.emit('pre-command-runner', app))
  .then(() => app.init({noEngine: '_init' === service}).then(() => _.find(app.tasks, {command}).run(argv)));
};

/**
 * Helper to return the engine task runner
 *
 * @param {object} config The merged app config
 * @param {string} command The tooling command
 * @return {function(object, object): Promise<*>} The task runner taking argv and the lando instance
 */
const engineRunner = (config, command) => (argv, lando) => {
  const AsyncEvents = require('./../lib/events');
  // Build a minimal app
  const app = lando.cache.get(path.basename(config.composeCache));
  app._lando = lando;
  app._config = lando.config;
  app.config = config;
  app.events = new AsyncEvents(lando.log);

  // Load only what we need so we don't pay the appinit penalty
  if (!_.isEmpty(_.get(app, 'config.events', []))) {
    _.forEach(app.config.events, (cmds, name) => {
      app.events.on(name, 9999, async data => await require('./../hooks/app-run-events')(app, lando, cmds, data, name));
    });
  }

  // get tooling
  app.config.tooling = require('./get-tooling-tasks')(app.config.tooling, app);
  // get task
  // @NOTE: can we actually assume this will always find something? i **THINK** we catch upstream?
  const task = _.find(app.config.tooling, task => task.name === command);
  // get service, note this is not trivial because dynamic services are a thing

  const service = !_.startsWith(task.service, ':') ? task.service : argv[_.trim(task.service, ':')];
  lando.log.debug('resolved tooling command %s service to %s', command, service);

  // ensure all v3 services have their appMount set to /app
  const v3Mounts = _(_.get(app, 'info', []))
    .filter(service => service.api !== 4)
    .map(service => ([service.service, service.appMount || '/app']))
    .fromPairs()
    .value();
  app.mounts = _.merge({}, v3Mounts, app.mounts);

  // mix in mount if applicable
  if (!task.dir && _.has(app.mounts, [service])) task.appMount = app.mounts[service];

  // and working dir data if no dir or appMount
  if (!task.dir) {
    const sconf = _.get(app, ['config', 'services', service], {});
    const workdir = sconf?.overrides?.working_dir ?? sconf?.working_dir;
    if (workdir) task.dir = workdir;
  }

  // Final event to modify and then load and run
  return lando.events.emit('pre-engine-runner', app)
  .then(() => lando.events.emit('pre-command-runner', app))
  .then(() => require('./build-tooling-task')(task, lando).run(argv));
};

/**
 * Returns the cli tasks for the app tooling plus the cached core tasks.
 *
 * @param {object} [config] The app config
 * @param {object} [argv] The parsed argv
 * @param {object[]} [tasks] The tasks to add to
 * @return {object[]} The tasks
 */
module.exports = (config = {}, argv = {}, tasks = []) => {
  const hasRecipe = exists(config.recipeCache) && _.has(config, 'recipe');
  const {toolingRoutes, ...recipe} = hasRecipe ? JSON.parse(fs.readFileSync(config.recipeCache, {encoding: 'utf-8'})) : {};

  // @NOTE: <app>.tooling.router is the legacy route source for plugins that do not publish recipe toolingRoutes,
  // eg @lando/upsun@1.0.0-alpha.0, which double-JSON encodes it
  const routes = toolingRoutes ?? (exists(config.toolingRouter) ? loadCacheFile(config.toolingRouter) : []);
  const {route, tooling} = require('./apply-tooling-route')(recipe.tooling, routes);

  // recipe config goes under the Landofile so Landofile tooling always wins, including over route commands
  if (route) recipe.tooling = tooling;
  if (hasRecipe || route) config = _.merge({}, recipe, config);
  if (route) config.route = route;

  // Load the compose cache if we have one, note that we need to do this _before_ we build our tooling tasks
  // below so any core provided tooling eg database tooling is included
  let composeCache = {};
  if (fs.existsSync(config.composeCache)) {
    try {
      composeCache = JSON.parse(fs.readFileSync(config.composeCache, {encoding: 'utf-8'}));
    } catch (e) {
      throw new Error(`There was a problem with parsing ${config.composeCache}. Ensure it is valid JSON! ${e}`);
    }

    // add additional items
    config.allServices = composeCache.allServices ?? [];
    config.info = composeCache.info ?? [];
    config.primary = composeCache.primary ?? 'appserver';
    config.sapis = composeCache.sapis ?? {};

    // mix in tooling core has added on our behalf, note that user and recipe tooling always wins
    const additions = require('./get-core-tooling-additions')(composeCache.coreTooling ?? {}, config.tooling ?? {});
    config.tooling = _.merge({}, additions, config.tooling ?? {});
  }

  // lets add ids to help match commands with args?
  _.forEach(config.tooling, (task, command) => {
    if (_.isObject(task) && typeof command === 'string') task.id = task.id || command.split(' ')[0];
  });

  // If the tooling command is being called lets assess whether we can get away with engine bootstrap level
  const ids = _(config.tooling).map(task => task.id).filter(_.identity).value();
  const level = _.includes(ids, argv._[0]) ? getBsLevel(config, argv._[0]) : 'app';

  // Load all the tasks, remember we need to remove "disabled" tasks (eg non-object tasks) here
  _.forEach(_.get(config, 'tooling', {}), (task, command) => {
    if (_.isObject(task)) {
      tasks.push({
        id: command.split(' ')[0],
        command,
        delegate: _.isEmpty(_.get(task, 'options', {})) && _.isEmpty(_.get(task, 'positionals', {})),
        describe: _.get(task, 'description', `Runs ${command} commands`),
        examples: _.get(task, 'examples', []),
        level,
        // tooling commands pass their args straight through so any global options that show up after the
        // command belong to the command and not to us
        passthrough: true,
        // dynamic services resolve their service from an answer eg ":host" so we need to keep that key around
        dynamic: _.startsWith(_.get(task, 'service', ''), ':') ? _.trimStart(task.service, ':') : undefined,
        options: _.get(task, 'options', {}),
        positionals: _.get(task, 'positionals', {}),
        usage: _.get(task, 'usage', command),
        run: (level === 'app') ? appRunner(command) : engineRunner({...config, argv}, command, task),
      });
    }
  });

  // get core tasks
  const coreTasks = _(loadCacheFile(process.landoTaskCacheFile)).map(t => ([t.command, t])).fromPairs().value();

  // merge in additional tooling;
  Object.assign(coreTasks, composeCache?.overrides?.tooling ?? {});

  // and combine
  return tasks.concat(_.map(coreTasks, task => task));
};
