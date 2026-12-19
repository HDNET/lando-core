/*
 * Tests for router.
 * @file router.spec.js
 */

'use strict';

const chai = require('chai');
const expect = chai.expect;
const router = require('./../lib/router');

describe('router', () => {
  describe('#run', () => {
    it('should stop and remove the container it had to start even when the command fails', async () => {
      const calls = [];
      const compose = async run => {
        calls.push(run);
        if (run === 'run' && calls.filter(call => call === 'run').length === 2) throw new Error('command failed');
      };
      const docker = {isRunning: async () => false};
      const datum = {compose: ['compose.yml'], project: 'app', cmd: ['false'], opts: {services: ['web'], autoRemove: true}};

      const error = await router.run(datum, compose, docker).catch(error => error);

      expect(error.message).to.equal('command failed');
      expect(calls.slice(-2)).to.deep.equal(['kill', 'remove']);
    });

    it('should not mix the args of the lando command into a string command', async () => {
      const argv = process.argv;
      process.argv = ['node', 'lando', 'rebuild', '-y'];
      const runs = [];
      const compose = async (run, datum) => run === 'run' && runs.push(datum.opts.cmd);
      try {
        await router.run({compose: [], project: 'app', cmd: 'composer install', opts: {}}, compose, {isRunning: async () => true});
      } finally {
        process.argv = argv;
      }
      expect(runs[0]).to.deep.equal(['/bin/sh', '-c', 'composer install']);
    });
  });
});
