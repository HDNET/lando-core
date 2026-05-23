/*
 * Tests for app-generate-v3-certs.
 * @file app-generate-v3-certs.spec.js
 */

'use strict';

const chai = require('chai');
const fs = require('fs');
const os = require('os');
const path = require('path');

const expect = chai.expect;

const generate = require('../hooks/app-generate-v3-certs');

describe('app-generate-v3-certs', () => {
  let root;
  let generated;
  let cached;

  const app = {
    composeCache: 'app.compose.cache',
    project: 'app',
    info: [{service: 'web', hasCerts: true, urls: ['https://app.lndo.site'], hostnames: []}],
  };
  const lando = () => ({
    config: {caCert: path.join(root, 'certs', 'LandoCA.crt'), userConfRoot: root},
    cache: {get: () => cached},
    generateCert: async name => generated.push(name),
  });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'lando-certs-'));
    fs.mkdirSync(path.join(root, 'certs'));
    generated = [];
    cached = undefined;
  });

  afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

  it('should wait for the CA that lando setup creates', async () => {
    await generate(app, lando());
    expect(generated).to.deep.equal([]);
  });

  it('should fail with a hint to lando setup when the CA is still missing at start', async () => {
    const error = await generate(app, lando(), {requireCa: true}).catch(error => error);
    expect(error.message).to.include('lando setup');
    expect(generated).to.deep.equal([]);
  });

  it('should generate the certs once the CA exists, even with a compose cache', async () => {
    fs.writeFileSync(path.join(root, 'certs', 'LandoCA.crt'), '');
    cached = {};
    await generate(app, lando());
    expect(generated).to.deep.equal(['web.app']);
  });

  it('should not regenerate existing certs with a compose cache', async () => {
    fs.writeFileSync(path.join(root, 'certs', 'LandoCA.crt'), '');
    fs.writeFileSync(path.join(root, 'certs', 'web.app.crt'), '');
    cached = {};
    await generate(app, lando());
    expect(generated).to.deep.equal([]);
  });

  it('should regenerate existing certs without a compose cache', async () => {
    fs.writeFileSync(path.join(root, 'certs', 'LandoCA.crt'), '');
    fs.writeFileSync(path.join(root, 'certs', 'web.app.crt'), '');
    await generate(app, lando());
    expect(generated).to.deep.equal(['web.app']);
  });
});
