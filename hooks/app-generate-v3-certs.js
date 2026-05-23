'use strict';

const _ = require('lodash');
const fs = require('fs');
const path = require('path');

const parseUrls = (urls = []) => {
  return urls.map(url => {
    try {
      url = new URL(url);
      return url.hostname;
    } catch {
      return undefined;
    }
  })
  .filter(hostname => hostname !== undefined);
};

/**
 * Generates the certs of v3 ssl services, once per compose cache and again when one is missing.
 *
 * @param {object} app the app
 * @param {object} lando the lando instance
 * @param {object} [options] the options
 * @param {boolean} [options.requireCa] fail when the CA is missing instead of waiting for it
 * @return {Promise<void>}
 */
module.exports = async (app, lando, {requireCa = false} = {}) => {
  // a first lando start inits the app before its setup creates the CA, pre-start catches up on that
  if (!fs.existsSync(lando.config.caCert)) {
    if (!requireCa) return;
    throw new Error(`Lando needs its CA at ${lando.config.caCert} to create certs for SSL services, run "lando setup" to create it.`);
  }

  const certServices = app.info
    .filter(service => service.hasCerts === true)
    .map(service => ({
      name: `${service.service}.${app.project}`,
      domains: _.uniq([...parseUrls(service.urls), ...service.hostnames, service.service]),
    }));

  const certsExist = certServices.every(({name}) => fs.existsSync(path.join(lando.config.userConfRoot, 'certs', `${name}.crt`)));
  if (lando.cache.get(app.composeCache) && certsExist) return;

  // and then run them in parallel
  await Promise.all(certServices.map(async ({name, domains}) => {
    await lando.generateCert(name, {domains});
  }));
};
