/**
 * Tests for logging system.
 * @file logger.spec.js
 */

'use strict';

const _ = require('lodash');
const chai = require('chai');
const EventEmitter = require('events').EventEmitter;
const fs = require('fs');
const util = require('util');
chai.should();

const Log = require('./../lib/logger');

describe('logger', () => {
  beforeEach(() => {
    fs.rmSync('/tmp/logz', {recursive: true, force: true});
  });

  describe('#Log', () => {
    it('should return a Log instance with correct default options', () => {
      const log = new Log();
      log.should.be.instanceof(EventEmitter);
      log.should.have.property('exitOnError', true);
      log.transports.should.have.lengthOf(1);
      log.transports[0].should.be.instanceof(EventEmitter);
      log.transports[0].should.have.property('level', 'warn');
      _.forEach(['error', 'warn', 'info', 'verbose', 'debug', 'silly'], level => {
        log[level].should.be.a('function');
      });
    });

    it('should return a Log instance with custom logLevelConsole', () => {
      const log = new Log({logLevelConsole: 'info'});
      log.transports[0].should.have.property('level', 'info');
    });

    it('should return a Log instance with custom integer logLevelConsole', () => {
      const logLevels = {
        '0': 'error',
        '1': 'warn',
        '2': 'info',
        '3': 'verbose',
        '4': 'debug',
        '5': 'silly',
      };
      _.forEach(logLevels, (word, num) => {
        const log = new Log({logLevelConsole: _.toInteger(num)});
        log.transports[0].should.have.property('level', word);
      });
    });

    it('should create a log directory and file transports if logDir specified', () => {
      const log = new Log({logDir: '/tmp/logz', logLevel: 'warn'});
      fs.existsSync('/tmp/logz').should.be.true;
      _.map(log.transports.slice(1), 'filename').should.deep.equal(['lando-error.log', 'lando.log']);
      _.forEach(log.transports.slice(1), transport => transport.should.have.property('level', 'warn'));
    });

    it('should mask sanitized keys of object args and keep the rest', done => {
      const log = new Log({logLevelConsole: 'info'});
      log.alsoSanitize(/_pass$/);
      log.transports[0].log = (info, next) => {
        info.message.should.equal(`hello world ${util.inspect({token: '****', db_pass: '****', other: 'x'})}`);
        next();
        done();
      };
      log.info('hello %s', 'world', {token: 't', db_pass: 'p', other: 'x'});
    });

    it('should keep logging through the original logger from a deep clone', () => {
      const log = new Log({logLevelConsole: 'info'});
      const messages = [];
      log.transports[0].log = (info, next) => {
        messages.push(info.message);
        next();
      };
      log.on('error', error => messages.push(error.code));
      _.cloneDeep({log}).log.info('from clone');
      log.info('from original');
      messages.should.deep.equal(['from clone', 'from original']);
    });
  });
});
