// SPDX-License-Identifier: GPL-3.0-only
// commentapi 系列请求统一用「本机已注册的匿名设备身份」做签名参数。
'use strict';

const { getPlaybackDevice } = require('./playback-device');

async function resolveDeviceIdentity() {
  try {
    const device = await getPlaybackDevice();
    if (device?.device_id && device?.iid) {
      return { deviceId: String(device.device_id), installId: String(device.iid) };
    }
  } catch (_) { /* 注册失败时退回随机值 */ }
  const digits = () => String(1000000000000000n + BigInt('0x' + require('node:crypto').randomBytes(6).toString('hex')));
  return { deviceId: digits(), installId: digits() };
}

module.exports = { resolveDeviceIdentity };
