import { reactive } from 'vue';

export interface WsMessage {
  type: string;
  stop_id?: number;
  [k: string]: any;
}

type Handler = (msg: WsMessage) => void;

const handlers = new Set<Handler>();
let ws: WebSocket | null = null;
let retry = 0;

export const wsState = reactive({ connected: false });

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => { wsState.connected = true; retry = 0; };
  ws.onmessage = ev => {
    try {
      const msg = JSON.parse(ev.data);
      handlers.forEach(h => h(msg));
    } catch { /* ignore */ }
  };
  ws.onclose = () => {
    wsState.connected = false;
    setTimeout(connect, Math.min(5000, 500 * ++retry));
  };
  ws.onerror = () => ws?.close();
}

export function onWs(h: Handler): () => void {
  handlers.add(h);
  return () => handlers.delete(h);
}

connect();
