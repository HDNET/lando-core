'use strict';

const chai = require('chai');
const expect = chai.expect;

const Module = require('module');

describe('app-add-tooling', () => {
  const buildPath = require.resolve('../utils/build-tooling-task');
  let original;

  beforeEach(() => {
    original = require.cache[buildPath];
    require.cache[buildPath] = Object.assign(new Module(buildPath), {loaded: true, exports: task => task});
  });

  afterEach(() => {
    if (original) require.cache[buildPath] = original;
    else delete require.cache[buildPath];
  });

  const run = async services => {
    const app = {
      config: {tooling: {php: {service: 'web.local', cmd: 'php'}}, services},
      info: [],
      log: {verbose: () => {}, debug: () => {}},
      tasks: [],
    };
    await require('../hooks/app-add-tooling')(app, {});
    return app.tasks[0];
  };

  it('should run tooling in a working_dir that is only set through overrides', async () => {
    const task = await run({'web.local': {overrides: {working_dir: '/app/web'}}});
    expect(task.dir).to.equal('/app/web');
  });

  it('should not add a task the bootstrap already added', async () => {
    const app = {
      config: {tooling: {setup: {service: '_init', cmd: 'true'}}, services: {}},
      info: [],
      log: {verbose: () => {}, debug: () => {}},
      tasks: [{command: 'setup'}],
    };
    await require('../hooks/app-add-tooling')(app, {});
    expect(app.tasks).to.have.lengthOf(1);
  });
});
