'use strict';

const chai = require('chai');
chai.should();

const Promise = require('../lib/promise');
const runEvents = require('./../hooks/app-run-events');

describe('app-run-events', () => {
  it('should run every event command once', async () => {
    const runs = [];
    const app = {
      _config: {},
      compose: ['a.yml'],
      config: {services: {web: {}}},
      containers: {web: 'app_web_1'},
      services: ['web'],
      v4: {services: []},
      engine: {run: commands => runs.push(...[].concat(commands).map(command => command.cmd))},
      info: [{service: 'web', api: 3, type: 'lando'}],
      project: 'app',
      root: '/app',
    };
    const lando = {Promise, config: {}, log: {debug() {}}};

    await runEvents(app, lando, [{web: 'echo a'}, {web: 'echo b'}], {}, 'post-start');

    runs.filter(cmd => !cmd.includes('user-perms')).should.have.lengthOf(2);
    runs.filter(cmd => cmd.includes('user-perms')).should.have.lengthOf(1);
  });
});
