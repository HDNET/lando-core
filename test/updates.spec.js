/**
 * Tests for updates module.
 * @file updates.spec.js
 */

'use strict';

const chai = require('chai');
const {EventEmitter} = require('events');
const expect = chai.expect;
const fs = require('fs');
const os = require('os');
const path = require('path');
const sinon = require('sinon');
chai.use(require('sinon-chai'));
chai.use(require('chai-as-promised'));
chai.should();

const stubModules = require('./helpers/stub-modules');

const UpdateManager = require('./../lib/updates');
const updates = new UpdateManager();

describe('updates', () => {
  describe('#updateAvailable', () => {
    it('should return true if version 1 is less than version 2', () => {
      updates.updateAvailable('3.0.0', '3.0.1').should.be.true;
      updates.updateAvailable('3.0.1', '3.0.1').should.be.false;
    });

    it('should handle non-numeric eg "beta" versions', () => {
      updates.updateAvailable('3.0.0-beta.1', '3.0.0-beta.2').should.be.true;
      updates.updateAvailable('3.0.0-beta.2', '3.0.0-beta.2').should.be.false;
    });

    it('should understand the prerelease hierarchy', () => {
      updates.updateAvailable('3.0.0-alpha.1', '3.0.0-beta.1').should.be.true;
      updates.updateAvailable('3.0.0-alpha.1', '3.0.0-rc.1').should.be.true;
      updates.updateAvailable('3.0.0-alpha.1', '3.0.0-rrc.1').should.be.true;
      updates.updateAvailable('3.0.0-beta.1', '3.0.0-rc.1').should.be.true;
      updates.updateAvailable('3.0.0-rc.1', '3.0.0-rrc.1').should.be.true;
      updates.updateAvailable('3.0.0-beta.1', '3.0.0-rrc.1').should.be.true;

      updates.updateAvailable('3.0.0-rrc.1', '3.0.0-alpha.1').should.be.false;
      updates.updateAvailable('3.0.0-rrc.1', '3.0.0-beta.1').should.be.false;
      updates.updateAvailable('3.0.0-rrc.1', '3.0.0-rc.1').should.be.false;
      updates.updateAvailable('3.0.0-beta.1', '3.0.0-alpha.1').should.be.false;
      updates.updateAvailable('3.0.0-rc.1', '3.0.0-alpha.1').should.be.false;
      updates.updateAvailable('3.0.0-rc.1', '3.0.0-beta.1').should.be.false;
    });
  });

  describe('#fetch', () => {
    it('should return true if data is undefined', () => {
      updates.fetch().should.be.true;
    });

    it('should return whether we need to check for updates again', () => {
      // Accelerate to 88mph 💥 🚗 🔥🔥🔥🔥
      const clock = sinon.useFakeTimers(new Date('October 26, 1985 01:35:00'));
      // Old Man Peabody
      updates.fetch({expires: new Date('November 5, 1955, 06:15:00')}).should.be.true;
      // Where we're going, we don't need roads
      updates.fetch({expires: new Date('October 21, 2015, 16:29:00')}).should.be.false;
      // Back to the future
      clock.restore();
    });
  });
});

describe('updates of lando and its plugins', () => {
  const modules = stubModules();
  const original = {
    arch: Object.getOwnPropertyDescriptor(process, 'arch'),
    platform: Object.getOwnPropertyDescriptor(process, 'platform'),
  };
  let downloads;
  let pinged;
  let root;
  let status;
  let versions;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'lando-updates-'));
    [downloads, pinged, status, versions] = [[], [], 200, {}];
    modules.stub('utils/get-axios.js', () => ({head: async url => {
      pinged.push(url);
      return {status, statusText: ''};
    }}));
    modules.stub('utils/download-x.js', (url, {dest}) => {
      const download = new EventEmitter();
      downloads.push({url, dest});
      setImmediate(() => download.emit('done', {dest}));
      return download;
    });
    // knows the newest version of every plugin and fails for those without one
    modules.stub('components/plugin.js', class {
      constructor(location) {
        Object.assign(this, {location, name: path.basename(location), isUpdateable: true, pjson: {}, version: '1.0.0'});
      }
      async check4Update() {
        const version = versions[this.name];
        if (!version) throw new Error('registry is down');
        this.updateAvailable = version === this.version ? false : `${this.name}@${version}`;
        this.update = {version};
      }
      async info() {
        return {homepage: 'https://github.com/HDNET/lando-core'};
      }
    });
  });
  afterEach(() => {
    modules.restore();
    Object.defineProperty(process, 'platform', original.platform);
    Object.defineProperty(process, 'arch', original.arch);
    fs.rmSync(root, {recursive: true, force: true});
  });

  const getUpdates = (plugins = [], cli = {}) => {
    const Updates = modules.fresh('lib/updates.js');
    const updates = new Updates({cli: {plugin: '/snapshot/core', packaged: true, installPath: root, ...cli}, debug: () => {}, dir: root});
    updates.plugins = plugins.map(name => ({dir: `/plugins/${name}`}));
    return updates;
  };
  const getTitles = tasks => tasks.map(({title}) => title);

  for (const [platform, arch, file] of [
    ['darwin', 'arm64', 'lando-macos-arm64-v2.0.0'],
    ['linux', 'x64', 'lando-linux-x64-v2.0.0'],
    ['win32', 'x64', 'lando-win-x64-v2.0.0.exe'],
  ]) {
    it(`should find the binary of a new release for ${platform} ${arch}`, async () => {
      Object.defineProperty(process, 'platform', {...original.platform, value: platform});
      Object.defineProperty(process, 'arch', {...original.arch, value: arch});
      versions.lando = '2.0.0';
      expect(getTitles(await getUpdates().getUpdateTasks())).to.deep.equal(['Updating lando to v2.0.0']);
      expect(pinged).to.deep.equal([`https://github.com/HDNET/lando-core/releases/download/v2.0.0/${file}`]);
    });
  }

  it('should not offer a release without a binary', async () => {
    [status, versions.lando] = [404, '2.0.0'];
    const updates = getUpdates();
    const [lando] = await updates.check();
    expect(lando.updateAvailable).to.equal(false);
    expect(await updates.getUpdateTasks()).to.deep.equal([]);
  });

  it('should not offer an update when lando is up to date or the check fails', async () => {
    versions.lando = '1.0.0';
    expect(await getUpdates().getUpdateTasks()).to.deep.equal([]);
    delete versions.lando;
    const updates = getUpdates();
    const [lando] = await updates.check();
    expect(lando.update.error.message).to.equal('registry is down');
    expect(await updates.getUpdateTasks()).to.deep.equal([]);
    expect(pinged).to.deep.equal([]);
  });

  it('should only update plugins with a new version', async () => {
    versions = {lando: '1.0.0', php: '1.2.0', redis: '1.0.0'};
    expect(getTitles(await getUpdates(['php', 'redis']).getUpdateTasks())).to.deep.equal(['Updating php to v1.2.0']);
  });

  it('should replace the binary and remove a separately installed core', async () => {
    versions.lando = '2.0.0';
    const core = path.join(root, '@lando', 'core');
    fs.mkdirSync(core, {recursive: true});
    const [update] = await getUpdates().getUpdateTasks();
    const ctx = {errors: [], results: []};
    await update.task(ctx, {task: {title: update.title}});
    expect(ctx.errors).to.deep.equal([]);
    expect(downloads).to.have.lengthOf(1);
    expect(downloads[0].dest).to.equal(path.join(root, process.platform === 'win32' ? 'lando.exe' : 'lando'));
    expect(fs.existsSync(core)).to.equal(false);
  });

  it('should fail before the download when the binary is not writable', async () => {
    versions.lando = '2.0.0';
    const [update] = await getUpdates([], {installPath: path.join(root, 'missing')}).getUpdateTasks();
    const error = await update.task({errors: [], results: []}, {task: {title: update.title}}).catch(error => error);
    expect(error.message).to.include('cannot write');
    expect(downloads).to.deep.equal([]);
  });
});
