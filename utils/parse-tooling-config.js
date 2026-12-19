'use strict';

// Modules
const _ = require('lodash');
const isStringy = require('./is-stringy');

/*
 * Helper to get dynamic service keys for stripping
 */
const getDynamicKeys = (answer, answers = {}) => _(answers)
  .map((value, key) => ({key, value}))
  .filter(data => data.value === answer)
  .map(data => data.key)
  .map(key => (_.size(key) === 1) ? `-${key}` : `--${key}`)
  .value();

/*
 * Helper to handle dynamic services
 *
 * Set SERVICE from answers and strip out that noise from the rest of
 * stuff, check answers/argv for --service or -s, validate and then remove
 */
const handleDynamic = (config, argv, answers = {}, sapis = {}, name = '') => {
  if (_.startsWith(config.service, ':')) {
    const answer = answers[config.service.split(':')[1]];
    const noise = getDynamicKeys(answer, answers).concat(answer);
    // Remove dynamic service option from argv, note that we only consider things _after_ the command itself
    // because the rest of the pipeline does the same. Without this a command whose name happens to match the
    // service it resolves to eg "lando db" on a service called "db" would strip out its own command name.
    const start = argv.findIndex(value => value === name.split(' ')[0]);
    for (let i = argv.length - 1; i > start; i--) {
      if (_.includes(noise, argv[i])) argv.splice(i, 1);
    }
    // get the service
    const service = answers[config.service.split(':')[1]];
    // Return updated config
    return _.merge({}, config, {sapi: sapis[service] ?? false, service});
  } else {
    return config;
  }
};

/*
 * Helper to process args
 *
 * We assume pass through commands so let's use argv directly and strip out
 * the first three assuming they are [node, lando.js, options.name]'
 * Check to see if we have global lando opts and remove them if we do
 */
const handleOpts = (config, name, argv, argopts = []) => {
  // Append any user specificed opts
  argopts = argopts.concat(argv.slice(argv.findIndex(value => value === name.split(' ')[0]) + 1));
  // If we have no args then just return right away
  if (_.isEmpty(argopts)) return config;
  // Return
  return _.merge({}, config, {args: argopts});
};

/*
 * Helper to get passthru options
 */
const handlePassthruOpts = (options = {}, answers = {}) => _(options)
  .map((value, key) => _.merge({}, {name: key}, value))
  .filter(value => value.passthrough === true && !_.isNil(answers[value.name]))
  .map(value => `--${value.name}=${answers[value.name]}`)
  .value();

/*
 * Helper to convert a command into config object
 */
const parseCommand = (cmd, service, sapis) => {
  const command = (_.isObject(cmd) && !isStringy(cmd)) ? cmd[_.first(_.keys(cmd))] : cmd;
  service = (_.isObject(cmd) && !isStringy(cmd)) ? _.first(_.keys(cmd)) : service;

  return {
    command,
    sapi: sapis[service] ?? undefined,
    service,
  };
};

// adds required methods to ensure the lando v3 debugger can be injected into v4 things
module.exports = (cmd, service, name, options = {}, answers = {}, sapis = {}) => _(cmd)
  // Put into an object so we can handle "multi-service" tooling
  .map(cmd => parseCommand(cmd, service, sapis))
  // Handle dynamic services
  .map(config => handleDynamic(config, answers._eventArgs ?? process.argv, answers, sapis, name))
  // Add in any argv extras if they've been passed in
  .map(config => handleOpts(config, name, answers._eventArgs ?? process.argv, handlePassthruOpts(options, answers)))
  // Wrap the command in /bin/sh if that makes sense, multiline scripts get the args from shell-escape already
  .map(config => {
    const args = config.args ?? [];
    const multiline = require('./is-stringy')(config.command) && config.command.split('\n').length > 1;
    const command = require('./shell-escape')(config.command, true, args, config.sapi);
    return {...config, command: _.compact(multiline ? command : command.concat(args))};
  })
  // Put into an object
  .value();
