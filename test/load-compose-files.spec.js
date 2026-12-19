'use strict';

const chai = require('chai');
const fs = require('fs');
const os = require('os');
const path = require('path');
chai.should();

const loadComposeFiles = require('./../utils/load-compose-files');

describe('load-compose-files', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lando-load-compose-'));
    fs.writeFileSync(path.join(dir, 'compose.yml'), 'services: {}\n');
  });

  afterEach(() => {
    fs.rmSync(dir, {recursive: true, force: true});
  });

  it('should inspect the default compose image name of a build only service after building it', async () => {
    const built = new Set();
    const inspected = [];
    const errors = [];
    const engine = {
      compose: async (cmd, {opts}) => fs.writeFileSync(opts.cmd[1], 'services:\n  keycloak:\n    build: ./keycloak\n'),
      build: async ({opts}) => {
        opts.local.should.deep.equal(['keycloak']);
        opts.envFiles.should.deep.equal(['/app/.env.docker']);
        built.add('app-keycloak');
      },
      docker: {getImage: name => ({inspect: async () => {
        inspected.push(name);
        if (!built.has(name)) throw new Error(`No such image: ${name}`);
        return {Config: {Entrypoint: ['/entry'], Cmd: ['start'], WorkingDir: '/srv'}};
      }})},
    };
    const log = {error: (...args) => errors.push(args), debug: () => {}};

    const [result] = await loadComposeFiles(['compose.yml'], dir, path.join(dir, 'compose'), engine, 'app', ['/app/.env.docker'], log, '-');

    inspected.should.deep.equal(['app-keycloak', 'app-keycloak']);
    errors.should.be.empty;
    result.services.keycloak.entrypoint.should.deep.equal(['/entry']);
    result.services.keycloak.command.should.deep.equal(['start']);
    result.services.keycloak.working_dir.should.equal('/srv');
  });

  it('should not append the image command to an entrypoint the service sets itself', async () => {
    const engine = {
      compose: async (cmd, {opts}) => fs.writeFileSync(opts.cmd[1], [
        'services:',
        '  sleeper:',
        '    image: alpine',
        '    entrypoint: [sleep, infinity]',
        '  web.local:',
        '    image: nginx',
        '',
      ].join('\n')),
      docker: {getImage: () => ({inspect: async () => ({Config: {Entrypoint: ['/docker-entrypoint.sh'], Cmd: ['/bin/sh']}})})},
    };

    const [result] = await loadComposeFiles(['compose.yml'], dir, path.join(dir, 'compose'), engine, 'app', [], {}, '-');

    result.services.sleeper.entrypoint.should.deep.equal(['sleep', 'infinity']);
    chai.expect(result.services.sleeper.command).to.be.undefined;
    result.services['web.local'].entrypoint.should.deep.equal(['/docker-entrypoint.sh']);
    result.services['web.local'].command.should.deep.equal(['/bin/sh']);
    result.services['web.local'].working_dir.should.equal('/');
  });
});
