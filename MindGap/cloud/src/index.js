import { credentials, passwordSalt, sessionAction } from './accounts.js';
import { bearer, burst } from './guard.js';
import { json, key, Problem, requireThat, respond } from './http.js';
import { pair } from './pair.js';
import { commit, getBlock, getHead, putBlock } from './sync.js';

async function route(request, db, ctx) {
  const { pathname: path, search } = new URL(request.url);
  const { method } = request;
  requireThat(!search, 400, '请勿在网址中传递参数。');
  if (path === '/v1/health' && method === 'GET') {
    const ready = await db.prepare("SELECT 1 FROM usage WHERE owner='*'").first();
    requireThat(ready, 503, '云端服务尚未就绪。');
    return json({ ok: true, version: 1 });
  }
  const address = /^\/v1\/pair\/([^/]+)\/(offer|answer)$/.exec(path);
  const identity = await burst(request, !!address);
  if (address && (method === 'GET' || method === 'POST')) {
    requireThat(key(address[1]), 400, '无效的配对地址。');
    return pair(db, request, identity, address[1], address[2]);
  }
  if (method === 'POST') {
    if (path === '/v1/password/salt') return passwordSalt(db, request, identity);
    const password = /^\/v1\/password\/(login|register|upgrade|unlock|change)$/.exec(path);
    if (password) return credentials(db, request, identity, password[1], true);
    // Previously shipped clients keep their original protocol until upgrade.
    if (path === '/v1/login' || path === '/v1/register')
      return credentials(db, request, identity, path.slice(4));
  }
  if (
    (method === 'POST' && (path === '/v1/logout' || path === '/v1/revoke')) ||
    (method === 'DELETE' && path === '/v1/account')
  ) {
    return sessionAction(db, request, identity, await bearer(request), path);
  }
  if (method === 'GET' && path === '/v1/head') return getHead(db, await bearer(request), ctx);
  if (method === 'POST' && path === '/v1/commit') return commit(db, await bearer(request), request);
  const block = /^\/v1\/blocks\/([^/]+)$/.exec(path);
  if (block && (method === 'PUT' || method === 'GET')) {
    requireThat(key(block[1]), 400, '无效的分块标识。');
    const token = await bearer(request);
    return method === 'GET' ? getBlock(db, token, block[1]) : putBlock(db, token, block[1], request);
  }
  throw new Problem(404, '未找到此接口。');
}

export default {
  fetch(request, env, ctx) {
    return respond(request, env, () => route(request, env.DB, ctx));
  },
};
