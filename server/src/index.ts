import express from 'express';
import cors from 'cors';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { db, now } from './db';
import { generateList } from './listGen';
import { startPlanJob } from './jobs';

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const broadcast = (msg: any) => {
  const s = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(s);
};
wss.on('connection', ws => ws.send(JSON.stringify({ type: 'hello' })));

// ---------- 站点 ----------
app.get('/api/stops', (_req, res) => {
  const rows = db.prepare(`
    SELECT s.*, v.name AS venue_name, v.city, v.proscenium_width, sh.name AS show_name,
      (SELECT COUNT(*) FROM stop_items si WHERE si.stop_id = s.id) AS item_count,
      (SELECT COUNT(*) FROM stop_items si WHERE si.stop_id = s.id AND si.confirmed_by IS NOT NULL) AS confirmed_count,
      (SELECT status FROM load_plans lp WHERE lp.stop_id = s.id) AS plan_status
    FROM stops s JOIN venues v ON v.id = s.venue_id JOIN shows sh ON sh.id = s.show_id
    ORDER BY s.seq
  `).all();
  res.json(rows);
});

// 生成/重新生成清单
app.post('/api/stops/:id/generate-list', (req, res) => {
  try {
    const r = generateList(Number(req.params.id));
    broadcast({ type: 'list_generated', stop_id: Number(req.params.id) });
    res.json(r);
  } catch (e: any) { res.status(400).json({ error: String(e?.message ?? e) }); }
});

// 清单明细 + 生成说明
app.get('/api/stops/:id/items', (req, res) => {
  const stopId = Number(req.params.id);
  const items = db.prepare(`
    SELECT si.id, si.box_no, si.dept, si.source, si.confirmed_by, si.confirmed_at,
           e.id AS equipment_id, e.code, e.name, e.category, e.weight_kg,
           e.length_m, e.width_m, e.height_m, e.is_long, e.is_flat, e.use_order
    FROM stop_items si JOIN equipment e ON e.id = si.equipment_id
    WHERE si.stop_id = ? ORDER BY e.use_order, e.code, si.box_no
  `).all(stopId);
  const notes = db.prepare('SELECT kind, text FROM list_notes WHERE stop_id = ? ORDER BY id').all(stopId);
  res.json({ items, notes });
});

// ---------- 装车方案 ----------
app.post('/api/stops/:id/plan', (req, res) => {
  const stopId = Number(req.params.id);
  const ok = startPlanJob(stopId, broadcast);
  if (!ok) return res.status(409).json({ error: '该站方案正在计算中' });
  res.status(202).json({ started: true });
});

app.get('/api/stops/:id/plan', (req, res) => {
  const row = db.prepare('SELECT * FROM load_plans WHERE stop_id = ?').get(Number(req.params.id)) as any;
  if (!row) return res.json(null);
  res.json({ ...row, result: row.result_json ? JSON.parse(row.result_json) : null, result_json: undefined });
});

// ---------- 装车确认 ----------
app.post('/api/stops/:id/confirm', (req, res) => {
  const { item_id, name, dept } = req.body ?? {};
  if (!item_id || !name || !dept) return res.status(400).json({ error: '缺少 item_id / name / dept' });
  const item = db.prepare('SELECT * FROM stop_items WHERE id = ? AND stop_id = ?')
    .get(item_id, Number(req.params.id)) as any;
  if (!item) return res.status(404).json({ error: '器材不在该站清单里' });
  if (item.dept !== dept) return res.status(403).json({ error: `这件器材归${item.dept}部门确认` });
  if (item.confirmed_by) return res.status(409).json({ error: `已由 ${item.confirmed_by} 确认` });
  db.prepare('UPDATE stop_items SET confirmed_by = ?, confirmed_at = ? WHERE id = ?').run(name, now(), item_id);
  broadcast({ type: 'confirm', stop_id: Number(req.params.id), item_id, confirmed_by: name, dept });
  res.json({ ok: true });
});

app.post('/api/stops/:id/unconfirm', (req, res) => {
  const { item_id, name } = req.body ?? {};
  const item = db.prepare('SELECT * FROM stop_items WHERE id = ? AND stop_id = ?')
    .get(item_id, Number(req.params.id)) as any;
  if (!item) return res.status(404).json({ error: '器材不在该站清单里' });
  if (!item.confirmed_by) return res.json({ ok: true });
  if (item.confirmed_by !== name) return res.status(403).json({ error: `只能由确认人 ${item.confirmed_by} 本人取消` });
  db.prepare('UPDATE stop_items SET confirmed_by = NULL, confirmed_at = NULL WHERE id = ?').run(item_id);
  broadcast({ type: 'unconfirm', stop_id: Number(req.params.id), item_id });
  res.json({ ok: true });
});

// 发车: 全部确认才允许
app.post('/api/stops/:id/depart', (req, res) => {
  const stopId = Number(req.params.id);
  const left = db.prepare('SELECT COUNT(*) c FROM stop_items WHERE stop_id = ? AND confirmed_by IS NULL').get(stopId) as any;
  if (left.c > 0) return res.status(409).json({ error: `还有 ${left.c} 箱未确认, 不能发车` });
  db.prepare(`UPDATE stops SET status = 'departed' WHERE id = ?`).run(stopId);
  broadcast({ type: 'departed', stop_id: stopId });
  res.json({ ok: true });
});

// ---------- 报损 ----------
app.post('/api/stops/:id/damages', (req, res) => {
  const { equipment_id, qty, note } = req.body ?? {};
  if (!equipment_id || !qty) return res.status(400).json({ error: '缺少 equipment_id / qty' });
  db.prepare('INSERT INTO damages (stop_id, equipment_id, qty, note, created_at) VALUES (?,?,?,?,?)')
    .run(Number(req.params.id), equipment_id, qty, note ?? '', now());
  broadcast({ type: 'damage_reported', stop_id: Number(req.params.id) });
  res.json({ ok: true, hint: '后续站点重新生成清单时会自动扣除报损器材' });
});

app.get('/api/stops/:id/damages', (req, res) => {
  res.json(db.prepare(`
    SELECT d.*, e.name AS equipment_name, e.code FROM damages d
    JOIN equipment e ON e.id = d.equipment_id WHERE d.stop_id = ? ORDER BY d.id DESC
  `).all(Number(req.params.id)));
});

// ---------- 基础数据 ----------
app.get('/api/equipment', (_req, res) => {
  res.json(db.prepare('SELECT * FROM equipment ORDER BY category, code').all());
});
app.get('/api/venues', (_req, res) => res.json(db.prepare('SELECT * FROM venues ORDER BY id').all()));
app.get('/api/shows', (_req, res) => res.json(db.prepare('SELECT * FROM shows ORDER BY id').all()));

// 生产模式: 托管前端构建产物
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '..', '..', 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
server.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
