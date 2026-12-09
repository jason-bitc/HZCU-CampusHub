const defaults = require('./defaults');

let local = {};
try {
  local = require('./local');
} catch (error) {
  local = {};
}

const config = Object.assign({}, defaults, local);
config.apiBaseUrl = String(config.apiBaseUrl || '').replace(/\/+$/, '');
const webOrigin = String(config.webBaseUrl || '').trim().replace(/\/+$/, '');
config.webBaseUrl = /^https?:\/\/[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?$/i.test(webOrigin) ? webOrigin : '';
let development = typeof wx === 'undefined';
if (!development && typeof wx.getAccountInfoSync === 'function') {
  try {
    development = wx.getAccountInfoSync().miniProgram.envVersion === 'develop';
  } catch (_) { /* Unknown channel uses product settings. */ }
}
config.demoMode = development && config.demoMode === true;
config.debug = development && config.debug === true;

module.exports = config;
