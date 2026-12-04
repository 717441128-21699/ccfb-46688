import { db, now } from './db';
import { computeLoadPlan } from './planner';

type Broadcast = (msg: any) => void;

const running = new Set<number>();

/** 后台任务: 计算装车方案, 进度写库并广播 */
export function startPlanJob(stopId: number, broadcast: Broadcast): boolean {
  if (running.has(stopId)) return false;
  running.add(stopId);

  db.prepare(
    `INSERT INTO load_plans (stop_id, status, progress, message, updated_at)
     VALUES (?, 'running', 0, '排队中', ?)
     ON CONFLICT(stop_id) DO UPDATE SET status='running', progress=0, message='排队中', result_json=NULL, updated_at=excluded.updated_at`
  ).run(stopId, now());
  broadcast({ type: 'job_progress', stop_id: stopId, status: 'running', progress: 0, message: '排队中' });

  const report = (p: number, message: string) => {
    db.prepare('UPDATE load_plans SET progress=?, message=?, updated_at=? WHERE stop_id=?')
      .run(p, message, now(), stopId);
    broadcast({ type: 'job_progress', stop_id: stopId, status: 'running', progress: p, message });
  };

  (async () => {
    try {
      const result = await computeLoadPlan(stopId, report);
      db.prepare(`UPDATE load_plans SET status='done', progress=100, message='完成', result_json=?, updated_at=? WHERE stop_id=?`)
        .run(JSON.stringify(result), now(), stopId);
      db.prepare(`UPDATE stops SET status='planned_ok' WHERE id=? AND status != 'departed'`).run(stopId);
      broadcast({ type: 'job_progress', stop_id: stopId, status: 'done', progress: 100, message: '完成' });
    } catch (e: any) {
      db.prepare(`UPDATE load_plans SET status='failed', message=?, updated_at=? WHERE stop_id=?`)
        .run(String(e?.message ?? e), now(), stopId);
      broadcast({ type: 'job_progress', stop_id: stopId, status: 'failed', progress: 0, message: String(e?.message ?? e) });
    } finally {
      running.delete(stopId);
    }
  })();

  return true;
}
