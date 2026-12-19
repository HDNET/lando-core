'use strict';

const chai = require('chai');
const expect = chai.expect;
const {PassThrough} = require('stream');
const Dockerode = require('dockerode');

const DockerEngine = require('../components/docker-engine');

describe('docker-engine', () => {
  describe('#pull', () => {
    let original;

    beforeEach(() => {
      original = Dockerode.prototype.pull;
    });

    afterEach(() => {
      Dockerode.prototype.pull = original;
    });

    it('should reject when the daemon reports an error inside the progress stream', async () => {
      Dockerode.prototype.pull = (image, opts, callback) => {
        const stream = new PassThrough();
        callback(null, stream);
        stream.end(JSON.stringify({errorDetail: {message: 'manifest unknown'}, error: 'manifest unknown'}) + '\n');
      };
      const engine = new DockerEngine({socketPath: '/nowhere.sock'}, {debug: Object.assign(() => {}, {extend: () => () => {}})});

      const error = await engine.pull('nope:latest').then(() => undefined, error => error);

      expect(error).to.exist;
      expect(error.message).to.include('manifest unknown');
    });
  });
});
