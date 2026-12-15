import { useEffect, useState } from 'react';
import { API } from './api';

/*
 * One websocket per tab to /api/ws/staff: queue snapshots, ringing chats and calls, ticket events.
 * Components subscribe with useLive(handler) or read the latest queue with useQueue().
 */
const handlers = new Set();
let ws = null;
let queue = { chats: [], calls: [], staff: [] };
let retry = 0;
let closing = false;

function url() {
  const base = API || window.location.origin;
  return base.replace(/^http/, 'ws') + '/api/ws/staff';
}

export function connect() {
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  closing = false;
  ws = new WebSocket(url());
  ws.onopen = () => { retry = 0; emit({ t: 'live.connected' }); };
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'queue') queue = m;
    emit(m);
  };
  ws.onclose = () => {
    emit({ t: 'live.disconnected' });
    if (closing) return;
    retry = Math.min(retry + 1, 6);
    setTimeout(connect, 600 * 2 ** retry);
  };
}

export function disconnect() { closing = true; try { ws && ws.close(); } catch { /* gone */ } ws = null; }
export function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function emit(m) { handlers.forEach((h) => { try { h(m); } catch (e) { console.error(e); } }); }

export function useLive(handler) {
  useEffect(() => { handlers.add(handler); return () => handlers.delete(handler); }, [handler]);
}

export function useQueue() {
  const [q, setQ] = useState(queue);
  const [online, setOnline] = useState(ws?.readyState === 1);
  useEffect(() => {
    const h = (m) => {
      if (m.t === 'queue') setQ(m);
      if (m.t === 'live.connected') setOnline(true);
      if (m.t === 'live.disconnected') setOnline(false);
    };
    handlers.add(h);
    return () => handlers.delete(h);
  }, []);
  return { ...q, online };
}
