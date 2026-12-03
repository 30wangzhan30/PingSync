import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { PingSyncServer } from './core';
import type { ClientMessage, ServerMessage } from '@pingsync/shared';

function connectClient(url: string): Promise<{
  ws: WebSocket;
  send: (msg: ClientMessage) => void;
  nextOfType: <T extends ServerMessage['type']>(
    type: T,
    timeoutMs?: number,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue: ServerMessage[] = [];
    const waiters: Array<{
      type: ServerMessage['type'];
      resolve: (msg: ServerMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as ServerMessage;
      const idx = waiters.findIndex((w) => w.type === msg.type);
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        send: (msg) => ws.send(JSON.stringify(msg)),
        nextOfType: (type, timeoutMs = 3000) => {
          const queuedIdx = queue.findIndex((m) => m.type === type);
          if (queuedIdx >= 0) {
            const [found] = queue.splice(queuedIdx, 1);
            return Promise.resolve(found as Extract<ServerMessage, { type: typeof type }>);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              rej(new Error(`Timed out waiting for message type "${type}"`));
            }, timeoutMs);
            waiters.push({
              type,
              resolve: (m) => {
                clearTimeout(timer);
                res(m as Extract<ServerMessage, { type: typeof type }>);
              },
            });
          });
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.once('error', reject);
  });
}

test('PingSyncServer full room, ping, chat, custom asset sync, and rate limit flow', async () => {
  const server = new PingSyncServer();
  const { port } = await server.start({ host: '127.0.0.1', port: 0 });
  const url = `ws://127.0.0.1:${port}`;

  let alice: Awaited<ReturnType<typeof connectClient>> | null = null;
  let bob: Awaited<ReturnType<typeof connectClient>> | null = null;

  try {
    alice = await connectClient(url);
    bob = await connectClient(url);
    // 1. Alice creates a password-protected room
    alice.send({
      type: 'room:create',
      roomId: 'TEST01',
      password: 'secret',
      nickname: 'Alice',
      color: '#38BDF8',
    });
    const created = await alice.nextOfType('room:state');
    assert.equal(created.state.roomId, 'TEST01');
    assert.equal(created.state.hasPassword, true);
    assert.equal(created.state.members.length, 1);

    // 2. Bob fails with wrong password
    bob.send({
      type: 'room:join',
      roomId: 'TEST01',
      password: 'wrong',
      nickname: 'Bob',
      color: '#F5C451',
    });
    const err = await bob.nextOfType('error');
    assert.equal(err.code, 'INVALID_PASSWORD');

    // 3. Bob joins with correct password
    bob.send({
      type: 'room:join',
      roomId: 'TEST01',
      password: 'secret',
      nickname: 'Bob',
      color: '#F5C451',
    });
    const bobState = await bob.nextOfType('room:state');
    assert.equal(bobState.state.members.length, 2);

    // 4. Alice uploads custom icon asset and Bob fetches it by hash
    const fakeHash = 'abc123def456';
    const fakeDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    alice.send({
      type: 'asset:upload',
      asset: {
        hash: fakeHash,
        kind: 'icon',
        mimeType: 'image/png',
        dataUrl: fakeDataUrl,
      },
    });
    const avail = await bob.nextOfType('asset:available');
    assert.equal(avail.hash, fakeHash);

    bob.send({ type: 'asset:request', hash: fakeHash });
    const assetData = await bob.nextOfType('asset:data');
    assert.equal(assetData.asset.dataUrl, fakeDataUrl);

    // 5. Alice sends a ping and Bob receives normalized coordinates + custom hash
    alice.send({
      type: 'ping:send',
      x: 0.42,
      y: 0.77,
      pingId: 'custom-1',
      label: '打大龙',
      color: '#F5C451',
      customIconHash: fakeHash,
    });
    const pingBroadcast = await bob.nextOfType('ping:broadcast');
    assert.equal(pingBroadcast.ping.senderName, 'Alice');
    assert.equal(pingBroadcast.ping.x, 0.42);
    assert.equal(pingBroadcast.ping.y, 0.77);
    assert.equal(pingBroadcast.ping.customIconHash, fakeHash);

    // 6. Bob sends chat message and Alice receives it (skip earlier system messages)
    bob.send({ type: 'chat:send', text: '来了来了！' });
    let chatMsg = await alice.nextOfType('chat:broadcast');
    while (chatMsg.message.isSystem) {
      chatMsg = await alice.nextOfType('chat:broadcast');
    }
    assert.equal(chatMsg.message.text, '来了来了！');
    assert.equal(chatMsg.message.senderName, 'Bob');

    // 7. Non-host cannot modify room meta
    bob.send({
      type: 'room:update_meta',
      patch: { title: '非法修改' },
    });
    const notHostErr = await bob.nextOfType('error');
    assert.equal(notHostErr.code, 'NOT_HOST');

    // 8. Host updates room title, announcement, and online background URL -> broadcast to all
    alice.send({
      type: 'room:update_meta',
      patch: {
        title: '峡谷战术板',
        announcement: '今晚五排冲大师',
        backgroundUrl: 'https://example.com/map.png',
        backgroundFit: 'cover',
      },
    });
    const metaUpdate = await bob.nextOfType('room:meta');
    assert.equal(metaUpdate.meta.title, '峡谷战术板');
    assert.equal(metaUpdate.meta.announcement, '今晚五排冲大师');
    assert.equal(metaUpdate.meta.backgroundUrl, 'https://example.com/map.png');
    assert.equal(metaUpdate.meta.backgroundFit, 'cover');

    // 9. Late joiner immediately receives current room meta in room:state
    const charlie = await connectClient(url);
    try {
      charlie.send({
        type: 'room:join',
        roomId: 'TEST01',
        password: 'secret',
        nickname: 'Charlie',
        color: '#34D399',
      });
      const charlieState = await charlie.nextOfType('room:state');
      assert.equal(charlieState.state.meta.title, '峡谷战术板');
      assert.equal(charlieState.state.meta.announcement, '今晚五排冲大师');
      assert.equal(charlieState.state.meta.backgroundUrl, 'https://example.com/map.png');
      assert.equal(charlieState.state.meta.backgroundFit, 'cover');
    } finally {
      await charlie.close();
    }

    // 10. Rate limiting after 6 rapid pings
    for (let i = 0; i < 6; i++) {
      alice.send({
        type: 'ping:send',
        x: 0.5,
        y: 0.5,
        pingId: 'missing',
        label: '问号',
        color: '#F5C451',
      });
    }
    const rateLimited = await alice.nextOfType('ping:rate_limited');
    assert.ok(rateLimited.retryAfterMs > 0);
  } finally {
    if (alice) await alice.close();
    if (bob) await bob.close();
    await server.stop();
  }
});
