'use strict';

const chai = require('chai');
chai.should();

const parseEventsConfig = require('./../utils/parse-events-config');

describe('parse-events-config', () => {
  const app = {
    _config: {},
    config: {tooling: {'composer': {service: 'appserver'}, 'db-import <file>': {service: 'database'}}},
    root: '/app',
  };
  const lando = {debuggy: false, Promise: require('../lib/promise')};

  it('should find lando event tooling on an app without tasks and keep its flags', () => {
    const [{toolingTask, answers}] = parseEventsConfig([{lando: 'composer install --no-dev -q'}], app, {}, lando);
    toolingTask.command.should.equal('composer');
    answers._eventArgs.should.deep.equal(['composer', 'install', '--no-dev', '-q']);
    answers.dev.should.equal(false);
  });

  it('should find lando event tooling that has positionals', () => {
    const [{toolingTask}] = parseEventsConfig([{lando: 'db-import dump.sql'}], app, {}, lando);
    toolingTask.command.should.equal('db-import <file>');
  });

  it('should throw for unknown lando event tooling', () => {
    (() => parseEventsConfig([{lando: 'nope'}], app, {}, lando)).should.throw('Could not find tooling command: nope');
  });
});
