import { DurableObject } from 'cloudflare:workers';
import {
  allowed,
  offer,
  protocol,
  reserve,
  wait,
  duration,
  maxRooms,
  maxBytes,
  maxFrames,
} from './policy.js';

const switching = (webSocket) =>
  new Response(null, { status: 101, webSocket, headers: { 'Sec-WebSocket-Protocol': protocol } });
function deny(code) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code);
  return switching(client);
}

// Best-effort per-isolate prefilter. Authoritative shared limits live in PairDesk.
let window = -1;
let attempts = 0;
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
    const reject = (status) => new Response(null, { status, headers });
    if (origin !== null) {
      if (!allowed(origin, env.DEV_CORS)) return reject(403);
      headers.set('Access-Control-Allow-Origin', origin);
    }
    if (request.method !== 'GET') return reject(405);
    if (request.url.includes('?')) return reject(400);
    if (url.pathname === '/v1/health') return Response.json({ ok: true, version: 1 }, { headers });
    if (url.pathname !== '/v1/link') return reject(404);
    const local = env.DEV_CORS === 'true' && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (!origin || (url.protocol !== 'https:' && !local)) return reject(403);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reject(426);
    const match = offer.exec(request.headers.get('Sec-WebSocket-Protocol'));
    if (!match) return reject(400);
    const slot = Math.floor(Date.now() / 60000);
    if (window !== slot) {
      window = slot;
      attempts = 0;
    }
    if (++attempts > 96) return deny(4003);

    try {
      // Discard the incoming headers, including the original routing ID.
      const input = new TextEncoder().encode('MG/bridge/1:' + match[2]);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
      const response = await env.DESK.getByName('v1').fetch('https://desk.invalid/', {
        headers: {
          Upgrade: 'websocket',
          'Sec-WebSocket-Protocol': protocol,
          'X-Role': match[1],
          'X-Seat': btoa(String.fromCharCode(...digest)),
        },
      });
      // A refused connection never owns a socket in the hibernating DO.
      return response.status === 409 ? deny(Number(response.headers.get('X-Refusal'))) : response;
    } catch {
      return reject(503);
    }
  },
};

const open = (socket) => socket.readyState === WebSocket.OPEN && socket.deserializeAttachment() !== null;
function close(socket, code) {
  // Make the socket ineligible immediately, even before the peer acknowledges.
  if (socket.readyState === WebSocket.OPEN) socket.serializeAttachment(null);
  try {
    socket.close(code);
  } catch {}
}

export class PairDesk extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Answer only this exact text on its own socket, without waking the desk
    // or touching the room's deadline, peer, or binary transfer counters.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('mg:ping', 'mg:pong'));
  }

  async fetch(request) {
    const now = Date.now();
    const key = request.headers.get('X-Seat');
    const hosting = request.headers.get('X-Role') === 'host';
    const { kv } = this.ctx.storage;
    const host = this.ctx.getWebSockets(key).find(open);
    const state = host?.deserializeAttachment();
    const used = hosting ? kv.get('used') || [] : [];
    let refusal;
    if (hosting) {
      if (host || used.some((r) => r.key === key && r.until > now)) refusal = 4002;
      else if (this.ctx.getWebSockets('host').filter(open).length >= maxRooms) refusal = 4003;
    } else if (!state || state.until <= now) {
      if (host) this.end(host, 4004);
      refusal = 4001;
    } else if (state.paired) refusal = 4002;

    if (!reserve(kv, now, hosting && !refusal)) refusal = 4003;
    if (refusal) return new Response(null, { status: 409, headers: { 'X-Refusal': String(refusal) } });
    const [client, server] = Object.values(new WebSocketPair());
    if (hosting) {
      // The routing digest can find the host, but only the fresh socket tag
      // joins a pair. A late close can never affect another generation.
      const tag = crypto.randomUUID();
      const until = now + wait;
      used.push({ key, until: until + duration });
      kv.put('used', used);
      this.ctx.acceptWebSocket(server, ['host', key, tag]);
      server.serializeAttachment({ tag, until, paired: false });
      const alarm = await this.ctx.storage.getAlarm();
      if (alarm === null || alarm > until) await this.ctx.storage.setAlarm(until);
      server.send('waiting');
    } else {
      this.ctx.acceptWebSocket(server, [state.tag]);
      const data = { tag: state.tag, until: now + duration, paired: true, frames: 0, bytes: 0 };
      host.serializeAttachment(data);
      server.serializeAttachment(data);
      try {
        host.send('ready');
        server.send('ready');
      } catch {
        this.end(server, 4007);
      }
    }
    return switching(client);
  }

  webSocketMessage(ws, message) {
    const sender = ws.deserializeAttachment();
    if (!sender || ws.readyState !== WebSocket.OPEN) return;
    if (Date.now() >= sender.until) return this.end(ws, 4004);
    if (!sender.paired || typeof message === 'string' || !message.byteLength || message.byteLength > 16384)
      return this.end(ws, 4006);

    const peer = this.ctx.getWebSockets(sender.tag).find((s) => s !== ws && open(s));
    if (!peer) return this.end(ws, 4007);
    const receiver = peer.deserializeAttachment();
    sender.bytes += message.byteLength;
    sender.frames++;
    const bytes = sender.bytes + receiver.bytes;
    const frames = sender.frames + receiver.frames;
    if (bytes > maxBytes || frames > maxFrames) return this.end(ws, 4005);
    // No await, storage writes or application-level buffer in the data path.
    ws.serializeAttachment(sender);
    try {
      peer.send(message);
    } catch {
      return this.end(ws, 4007);
    }
    if (bytes === maxBytes || frames === maxFrames) this.end(ws, 4005);
  }

  end(ws, code) {
    const tag = ws.deserializeAttachment()?.tag;
    close(ws, code);
    if (!tag) return;
    for (const other of this.ctx.getWebSockets(tag)) if (other !== ws) close(other, code);
  }

  webSocketClose(ws) {
    this.end(ws, 4007);
  }

  webSocketError(ws) {
    this.end(ws, 4007);
  }

  async alarm() {
    const now = Date.now();
    let next = Infinity;
    for (const ws of this.ctx.getWebSockets()) {
      if (!open(ws)) continue;
      const { until } = ws.deserializeAttachment();
      if (until <= now) close(ws, 4004);
      else next = Math.min(next, until);
    }
    const { kv } = this.ctx.storage;
    const used = kv.get('used') || [];
    const keep = used.filter((r) => r.until > now);
    if (keep.length !== used.length) kv.put('used', keep);
    for (const r of keep) next = Math.min(next, r.until);
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }
}
