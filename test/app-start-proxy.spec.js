'use strict';

const chai = require('chai');
const expect = chai.expect;

const {findProxyPorts, getPriority, needsProtocolScan, normalizeRoutes} = require('../hooks/app-start-proxy');

describe('app-start-proxy', () => {
  it('should keep the port of a url even when it is the default port of its scheme', () => {
    const {web} = normalizeRoutes({web: ['https://web.lndo.site:443', 'http://*.web.lndo.site:80/api', 'https://plain.lndo.site']});
    expect(web.map(route => route.port)).to.deep.equal(['443', '80', '80']);
    expect(web[1].hostname).to.equal('*.web.lndo.site');
  });
});

describe('findProxyPorts', () => {
  const scan = (busy, running, last) => {
    const Promise = require('../lib/promise');
    const urls = ports => ports.map(port => `http://127.0.0.1:${port}`);
    const proxyCurrentPorts = {http: '80', https: '443'};
    const lando = {
      Promise,
      engine: {list: () => Promise.resolve(running ? [{name: 'proxy'}] : [])},
      scanUrls: urls => Promise.resolve(urls.map(url => ({url, status: busy.includes(url.split(':').pop())}))),
      config: {
        proxyContainer: 'proxy',
        proxyCurrentPorts,
        proxyLastPorts: last,
        proxyScanHttp: urls(['80', '8000', '8080']),
        proxyScanHttps: urls(['443', '444']),
      },
    };
    return findProxyPorts(lando, needsProtocolScan(proxyCurrentPorts, last));
  };

  it('should keep the fallback port of the running proxy', async () => {
    expect(await scan(['80', '8000', '443'], true, {http: '8000', https: '443'})).to.deep.equal({http: '8000', https: '443'});
  });

  it('should go back to the preferred port once it is free', async () => {
    expect(await scan(['8000', '443'], true, {http: '8000', https: '443'})).to.deep.equal({http: '80', https: '443'});
  });

  it('should skip the last port when something else took it', async () => {
    expect(await scan(['80', '8000'], false, {http: '8000', https: '443'})).to.deep.equal({http: '8080', https: '443'});
  });

  it('should check both ports when the proxy is not running', async () => {
    expect(await scan(['80'], false, {http: '80', https: '444'})).to.deep.equal({http: '8000', https: '443'});
  });
});

describe('getPriority', () => {
  it('should prefer an exact host over a wildcard and a path over none', () => {
    const [exact, path, wildcard] = [['admin.lndo.site', '/'], ['admin.lndo.site', '/api'], ['*.lndo.site', '/some/long/path']]
      .map(([hostname, pathname]) => getPriority({hostname, pathname}));
    expect(exact).to.be.above(wildcard);
    expect(path).to.be.above(exact);
  });
});
