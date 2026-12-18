import { maskUpi } from '../lib/mask';
import { orgsOf } from '../lib/scope';
import { emit, caseRooms, paymentRooms } from '../realtime';
import { ALERT_STREAM, newRedis } from '../lib/streams';
import { pushHighAlert } from '../lib/push';

/**
 * Pushes what the scoring worker produced to signed-in browsers and phones. Every API instance reads
 * the whole stream (no consumer group), so each one reaches its own Socket.IO clients.
 */
export const relayEvent = async (type: string, data: any) => {
  if (type === 'txn.scored') {
    emit('new_transaction', {
      transaction_id: data.txn_id, sender_id: data.sender_id, receiver_id: data.receiver_id, amount: data.amount,
      timestamp: new Date(data.ts).toISOString(), upi_id: maskUpi(data.upi_id), risk_level: data.tier,
    }, paymentRooms(await orgsOf([data.sender_id, data.receiver_id])));
  } else if (type === 'alert.created' || type === 'alert.updated') {
    emit(type.replace('.', '_'), data, caseRooms(data.org_id));
    if (type === 'alert.created' && data.tier === 'High') await pushHighAlert(data.org_id, data.alert_id);
  }
};

export const startRelay = () => {
  const redis = newRedis({ blocking: true });
  // Redis down is not fatal: the API keeps working, and live pushes resume when it is back. Say so once a minute.
  let lastWarn = 0;
  redis.on('error', (e) => {
    if (Date.now() - lastWarn > 60_000) {
      lastWarn = Date.now();
      console.warn('[relay] Redis unavailable, live scoring pushes paused:', e.message || String(e));
    }
  });
  let running = true;
  const loop = (async () => {
    let last = '$';
    while (running) {
      try {
        const res = (await redis.xread('COUNT', 100, 'BLOCK', 1000, 'STREAMS', ALERT_STREAM, last)) as [string, [string, string[]][]][] | null;
        for (const [id, f] of res?.[0][1] ?? []) {
          last = id;
          const fields: Record<string, string> = {};
          for (let i = 0; i < f.length; i += 2) fields[f[i]] = f[i + 1];
          await relayEvent(fields.type, JSON.parse(fields.data)).catch((e) => console.error('[relay]', e.message));
        }
      } catch (e) {
        if (running) console.error('[relay] error:', (e as Error).message);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  })();
  return async () => {
    running = false;
    redis.disconnect();
    await loop;
  };
};
