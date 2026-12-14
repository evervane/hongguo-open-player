// SPDX-License-Identifier: GPL-3.0-only
// 发送弹幕：POST /novel/commentapi/comment/add/v1/（commentapi 家族，与列表/点赞同一套签名）。
// 实测要点（2026-11-28）：
//   - 路径存在性：`comment/publish|create|post|send` 均为 404，真正可用的是 `comment/add/v1/`；
//   - 匿名调用返回 code=103008「无社区功能」，必须带账号登录态 Cookie（sessionid）；
//   - 弹幕沿用列表那套业务参数：group_type=30 / comment_type=20 / comment_source=601 / server_channel=1000；
//   - body 参与 X-Argus 哈希（signCommentHeaders 的 body 参数），X-SS-STUB 必须是 body 的 MD5。
'use strict';

const crypto = require('node:crypto');
const axios = require('axios');
const sign = require('./danmaku-sign');
const { resolveDeviceIdentity } = require('./comment-identity');

const BASE_URL = 'https://api5-normal-sinfonlineb.fqnovel.com';
const ADD_PATH = '/novel/commentapi/comment/add/v1/';
const MAX_TEXT = 50;
const REQUEST_TIMEOUT = 15000;

function str(value) { return value === null || value === undefined ? '' : String(value); }

/** 发送一条弹幕。offsetMs = 相对本集开头的毫秒偏移。 */
async function sendDanmaku({ seriesId, vid, text, offsetMs = 0, cookie, transport } = {}) {
  const base = { success: false, notice: '', error: '' };
  const cleanText = str(text).trim();
  if (!/^\d{6,30}$/.test(str(vid)) || !/^\d{6,30}$/.test(str(seriesId))) return { ...base, notice: '仅红果来源的剧集支持发弹幕' };
  if (!cleanText) return { ...base, notice: '弹幕内容不能为空' };
  if (cleanText.length > MAX_TEXT) return { ...base, notice: `弹幕最多 ${MAX_TEXT} 个字` };
  if (!str(cookie)) return { ...base, notice: '发弹幕需要先登录红果账号' };
  const offset = Math.max(0, Math.round(Number(offsetMs) || 0));

  const stampMs = Date.now();
  const stamp = Math.floor(stampMs / 1000);
  const nonce = crypto.randomBytes(sign.NONCE_BYTES);
  const { deviceId, installId } = await resolveDeviceIdentity();
  const rawQuery = sign.buildQuery({ stampMs, deviceId, installId });
  const body = JSON.stringify({
    group_id: str(vid),
    group_type: 30,
    comment_type: 20,
    comment_source: 601,
    server_channel: 1000,
    content: cleanText,
    offset_time: offset,
    business_param: { book_id: str(seriesId) },
  });
  const headers = {
    'User-Agent': 'com.phoenix.read/73532 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3; ' +
      'Cronet/TTNetVersion:04657795 2026-01-23 QuicVersion:c67e9834 2025-09-08)',
    Accept: 'application/json',
    'X-XS-From-Web': '0',
    'Sdk-Version': '2',
    'Content-Type': 'application/json; charset=utf-8',
    'Comment-Source': '601',
    'Server-Channel': '1000',
    ...sign.signCommentHeaders({ rawQuery, stamp, nonce, body }),
    'X-SS-STUB': sign.md5(Buffer.from(body, 'utf8')).toString('hex'),
    Cookie: str(cookie),
  };

  try {
    const transportFn = transport || axios.post;
    const response = await transportFn(`${BASE_URL}${ADD_PATH}?${rawQuery}`, body, {
      headers,
      timeout: REQUEST_TIMEOUT,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      maxRedirects: 0,
      responseType: 'text',
    });
    const raw = typeof response?.data === 'string' ? response.data : JSON.stringify(response?.data ?? null);
    let payload = null;
    try { payload = JSON.parse(raw); } catch (_) { return { ...base, notice: '弹幕接口返回了非 JSON 内容' }; }
    const code = Number(payload?.code ?? payload?.Code ?? -1);
    if (code !== 0) {
      const message = str(payload?.message || payload?.msg);
      if (code === 103006) return { ...base, notice: '登录态已失效，请重新登录红果账号', error: message };
      if (code === 103008) return { ...base, notice: '平台未对该账号开放发送弹幕（无社区功能）', error: message };
      if (code === 100103) return { ...base, notice: '弹幕参数被平台拒绝，请换个说法再试', error: message };
      return { ...base, notice: `发送失败（code=${code}）${message ? '：' + message : ''}`, error: message };
    }
    return { success: true, notice: '弹幕已发送', error: '', data: payload?.data || null };
  } catch (error) {
    const timedOut = error?.code === 'ECONNABORTED' || error?.name === 'TimeoutError';
    const notice = timedOut ? '发送超时，请稍后重试' : '发送失败，请检查网络后重试';
    return { ...base, notice, error: str(error?.message) };
  }
}

module.exports = { sendDanmaku, ADD_PATH, BASE_URL, MAX_TEXT };
