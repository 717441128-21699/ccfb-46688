import { db, now } from './db';

interface EquipmentRow {
  id: number;
  code: string;
  name: string;
  category: string;
  dept: string;
  owned_qty: number;
  is_flat: number;
  length_m: number;
}

/**
 * 生成某一站的器材清单:
 * 1. 同一剧场来过的, 以上一次实带清单为基础, 再按本次剧目增减;
 *    第一次来则按剧目标配生成。
 * 2. 布景片幅宽 > 剧场台口宽度的, 不进清单。
 * 3. 之前站报损的器材, 从可用库存里扣除, 不够的部分不进清单。
 */
export function generateList(stopId: number): { items: number; notes: string[] } {
  const stop = db.prepare(
    `SELECT s.*, v.proscenium_width, v.name AS venue_name, v.city
     FROM stops s JOIN venues v ON v.id = s.venue_id WHERE s.id = ?`
  ).get(stopId) as any;
  if (!stop) throw new Error(`stop ${stopId} not found`);

  const tx = (fn: () => void) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

  let itemCount = 0;
  const noteTexts: string[] = [];

  tx(() => {
    db.prepare('DELETE FROM stop_items WHERE stop_id = ?').run(stopId);
    db.prepare('DELETE FROM list_notes WHERE stop_id = ?').run(stopId);
    // 重新生成清单后, 旧装车方案作废
    db.prepare(`DELETE FROM load_plans WHERE stop_id = ?`).run(stopId);

    const addNote = (kind: string, text: string) => {
      db.prepare('INSERT INTO list_notes (stop_id, kind, text) VALUES (?,?,?)').run(stopId, kind, text);
      noteTexts.push(text);
    };

    // 本次剧目标配
    const showReq = new Map<number, number>();
    for (const r of db.prepare('SELECT equipment_id, qty FROM show_equipment WHERE show_id = ?').all(stop.show_id) as any[]) {
      showReq.set(r.equipment_id, r.qty);
    }

    // 目标数量: equipment_id -> qty
    const target = new Map<number, { qty: number; source: 'generated' | 'carried' }>();

    // 同一剧场最近一次实际带过的清单
    const prev = db.prepare(
      `SELECT s2.id, s2.seq FROM stops s2
       WHERE s2.venue_id = ? AND s2.seq < ? AND EXISTS (SELECT 1 FROM stop_items si WHERE si.stop_id = s2.id)
       ORDER BY s2.seq DESC LIMIT 1`
    ).get(stop.venue_id, stop.seq) as any;

    if (prev) {
      const base = new Map<number, number>();
      for (const r of db.prepare(
        'SELECT equipment_id, COUNT(*) AS c FROM stop_items WHERE stop_id = ? GROUP BY equipment_id'
      ).all(prev.id) as any[]) {
        base.set(r.equipment_id, r.c);
      }
      addNote('carried', `本剧场第 ${prev.seq} 站来过, 先沿用上次实带器材, 再按本次剧目增减`);
      // 增: 本次剧目需要而上次的不足
      for (const [eqId, qty] of showReq) {
        const had = base.get(eqId) ?? 0;
        target.set(eqId, { qty, source: 'carried' });
        if (qty > had) {
          const eq = db.prepare('SELECT name FROM equipment WHERE id=?').get(eqId) as any;
          addNote('added', `本次剧目新增: ${eq.name} × ${qty - had}`);
        }
      }
      // 减: 上次带了但本次剧目不需要的
      for (const [eqId, had] of base) {
        if (!showReq.has(eqId)) {
          const eq = db.prepare('SELECT name FROM equipment WHERE id=?').get(eqId) as any;
          addNote('removed', `本次剧目不用, 不带: ${eq.name} × ${had}`);
        }
      }
    } else {
      for (const [eqId, qty] of showReq) target.set(eqId, { qty, source: 'generated' });
    }

    // 规则: 台口比布景片窄 -> 这块布景不进清单
    for (const [eqId, t] of [...target.entries()]) {
      const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(eqId) as any as EquipmentRow;
      if (eq.is_flat && eq.length_m > stop.proscenium_width) {
        addNote('excluded_proscenium',
          `台口 ${stop.proscenium_width}m < 「${eq.name}」幅宽 ${eq.length_m}m, 本站不带`);
        target.delete(eqId);
      }
    }

    // 规则: 之前站报损的器材不再出现; 库存 = 拥有量 - 累计报损
    const damaged = new Map<number, number>();
    for (const r of db.prepare(
      `SELECT d.equipment_id, SUM(d.qty) AS q FROM damages d
       JOIN stops s ON s.id = d.stop_id WHERE s.seq < ? GROUP BY d.equipment_id`
    ).all(stop.seq) as any[]) {
      damaged.set(r.equipment_id, r.q);
    }
    for (const [eqId, t] of [...target.entries()]) {
      const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(eqId) as any as EquipmentRow;
      const broken = damaged.get(eqId) ?? 0;
      const available = eq.owned_qty - broken;
      if (t.qty > available) {
        const keep = Math.max(0, available);
        if (broken > 0) {
          addNote('damaged_out', `「${eq.name}」此前报损 ${broken} 件, 本站只能带 ${keep} 件(原需 ${t.qty} 件)`);
        } else {
          addNote('stock_short', `「${eq.name}」库存不足, 本站只能带 ${keep} 件(原需 ${t.qty} 件)`);
        }
        if (keep === 0) target.delete(eqId);
        else target.set(eqId, { ...t, qty: keep });
      }
    }

    // 逐箱展开写入
    const ins = db.prepare(
      'INSERT INTO stop_items (stop_id, equipment_id, box_no, dept, source) VALUES (?,?,?,?,?)'
    );
    for (const [eqId, t] of target) {
      const eq = db.prepare('SELECT dept FROM equipment WHERE id = ?').get(eqId) as any;
      for (let i = 1; i <= t.qty; i++) {
        ins.run(stopId, eqId, i, eq.dept, t.source);
        itemCount++;
      }
    }

    db.prepare(`UPDATE stops SET status = 'listed' WHERE id = ? AND status != 'departed'`).run(stopId);
  });

  return { items: itemCount, notes: noteTexts };
}
