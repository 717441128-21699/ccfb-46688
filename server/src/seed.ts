import { db } from './db';
import { generateList } from './listGen';

// 确定性伪随机, 保证每次 seed 结果一致
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261205);
const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
const ri = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));

function reset() {
  db.exec(`
    DELETE FROM load_plans; DELETE FROM list_notes; DELETE FROM stop_items;
    DELETE FROM damages; DELETE FROM stops; DELETE FROM show_equipment;
    DELETE FROM equipment; DELETE FROM shows; DELETE FROM venues;
  `);
}

const DEPT: Record<string, string> = {
  lighting: '灯光', audio: '音响', scenery: '舞美', props: '舞美', rigging: '舞美'
};
// 装台使用顺序: 1 = 最先用(最后装车)
const USE: Record<string, number> = {
  rigging: 1, scenery: 2, lighting: 3, audio: 4, props: 5
};

let eqId = 0;
function addEq(code: string, name: string, category: string, owned: number,
  weight: number, l: number, w: number, h: number, isLong = 0, isFlat = 0): number {
  const r = db.prepare(
    `INSERT INTO equipment (code, name, category, dept, owned_qty, weight_kg, length_m, width_m, height_m, is_long, is_flat, use_order)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(code, name, category, DEPT[category], owned, weight, l, w, h, isLong, isFlat, USE[category]);
  return Number(r.lastInsertRowid);
}

function seed() {
  reset();

  // ---------- 剧场(台口宽度各异) ----------
  const venueDefs: [string, string, number, number][] = [
    ['北京保利剧院', '北京', 16, 18], ['上海文化广场', '上海', 15, 16],
    ['广州大剧院', '广州', 14.5, 16], ['深圳滨海艺术中心', '深圳', 13, 14],
    ['杭州运河大剧院', '杭州', 12, 13], ['南京保利大剧院', '南京', 13.5, 14],
    ['苏州文化艺术中心', '苏州', 11, 12], ['成都城市音乐厅', '成都', 12.5, 13],
    ['重庆国泰艺术中心', '重庆', 10.5, 12], ['武汉琴台大剧院', '武汉', 14, 15],
    ['长沙梅溪湖大剧院', '长沙', 13, 14], ['西安浐灞保利大剧院', '西安', 12, 13],
    ['郑州大剧院', '郑州', 9.5, 11], ['合肥大剧院', '合肥', 10, 11],
    ['宁波文化广场大剧院', '宁波', 8.5, 10], ['佛山大剧院', '佛山', 9, 10],
    ['青岛大剧院', '青岛', 12, 13], ['天津大剧院', '天津', 14, 15],
  ];
  const venueIds: number[] = [];
  for (const [name, city, pw, sd] of venueDefs) {
    const r = db.prepare('INSERT INTO venues (name, city, proscenium_width, stage_depth) VALUES (?,?,?,?)')
      .run(name, city, pw, sd);
    venueIds.push(Number(r.lastInsertRowid));
  }

  // ---------- 剧目 ----------
  const showNames = ['茶馆', '雷雨', '恋爱的犀牛', '哈姆雷特', '牡丹亭'];
  const showIds = showNames.map(n =>
    Number(db.prepare('INSERT INTO shows (name) VALUES (?)').run(n).lastInsertRowid));

  // ---------- 器材 ----------
  // 灯光
  const ledPar = addEq('LT-PAR', 'LED帕灯(箱装4只)', 'lighting', 26, 38, 0.62, 0.62, 0.55);
  const beam = addEq('LT-BEAM', '摇头光束灯', 'lighting', 22, 46, 0.7, 0.55, 0.6);
  const profile = addEq('LT-PROF', '成像灯', 'lighting', 20, 28, 0.6, 0.45, 0.5);
  const follow = addEq('LT-FOL', '追光灯', 'lighting', 4, 85, 1.1, 0.6, 0.7);
  const lconsole = addEq('LT-CON', '灯光控制台', 'lighting', 3, 32, 0.9, 0.6, 0.35);
  const dimmer = addEq('LT-DIM', '调光硅箱', 'lighting', 6, 95, 0.8, 0.6, 0.9);
  const lcable = addEq('LT-CAB', '灯光电缆盘', 'lighting', 16, 55, 0.8, 0.8, 0.5);
  // 音响
  const lineArray = addEq('AU-LA', '线阵音箱', 'audio', 20, 62, 0.75, 0.55, 0.5);
  const sub = addEq('AU-SUB', '超低音音箱', 'audio', 8, 88, 0.8, 0.7, 0.6);
  const aconsole = addEq('AU-CON', '数字调音台', 'audio', 3, 26, 0.85, 0.6, 0.3);
  const amp = addEq('AU-AMP', '功放机柜', 'audio', 6, 110, 0.7, 0.7, 1.1);
  const micBox = addEq('AU-MIC', '话筒箱', 'audio', 10, 18, 0.55, 0.45, 0.4);
  const monitor = addEq('AU-MON', '舞台返送音箱', 'audio', 12, 34, 0.6, 0.5, 0.45);
  const acable = addEq('AU-CAB', '音频电缆盘', 'audio', 12, 48, 0.75, 0.75, 0.45);
  // 舞美共用
  const platform = addEq('SC-PLAT', '演出平台板', 'scenery', 14, 120, 2.0, 1.0, 0.15, 1, 0);
  const curtain = addEq('SC-CUR', '幕布包', 'scenery', 10, 60, 1.2, 0.8, 0.8);
  const stairs = addEq('SC-STAIR', '舞台台阶', 'scenery', 8, 90, 1.5, 0.9, 0.6);
  // 吊杆/机械(长件)
  const batten6 = addEq('RG-B06', '吊杆 6m', 'rigging', 8, 45, 6.0, 0.15, 0.15, 1, 0);
  const batten9 = addEq('RG-B09', '吊杆 9m', 'rigging', 8, 68, 9.0, 0.15, 0.15, 1, 0);
  const batten12 = addEq('RG-B12', '吊杆 12m', 'rigging', 4, 92, 12.0, 0.15, 0.15, 1, 0);
  const hoist = addEq('RG-HOIST', '电动葫芦', 'rigging', 14, 40, 0.5, 0.4, 0.5);
  const rope = addEq('RG-ROPE', '钢丝绳包', 'rigging', 8, 52, 0.7, 0.7, 0.5);
  // 道具
  const propBox = addEq('PR-BOX', '道具箱', 'props', 20, 30, 0.7, 0.55, 0.55);
  const table = addEq('PR-TABLE', '道具桌', 'props', 8, 22, 1.2, 0.7, 0.75);
  const chair = addEq('PR-CHAIR', '道具椅(4把装)', 'props', 12, 26, 0.8, 0.6, 0.9);

  // 每剧专属布景片(幅宽 4~12m, 长件放平, 灯具箱不能压)
  const showFlats: number[][] = [];
  const flatNames: Record<string, string[]> = {
    '茶馆': ['茶馆门面', '茶馆内景', '街道背景', '牌楼', '后院墙'],
    '雷雨': ['周公馆客厅', '周公馆书房', '鲁家小屋', '庭院', '窗棂背景'],
    '恋爱的犀牛': ['犀牛笼', '城市剪影', '天台', '街道'],
    '哈姆雷特': ['城堡大厅', '城堡走廊', '墓地', '王后寝宫', '城墙'],
    '牡丹亭': ['牡丹亭', '杜府花园', '梅花观', '闺房', '梦境背景'],
  };
  showNames.forEach((sn, i) => {
    const flats: number[] = [];
    for (const fn of flatNames[sn]) {
      const span = pick([4, 5, 6, 6, 7, 8, 9, 10, 12]); // 幅宽(米), 台口窄的剧场带不了大幅宽
      flats.push(addEq(`SC-F${i + 1}-${fn}`, `《${sn}》布景片·${fn}(${span}m)`, 'scenery',
        1, 40 + span * 12, span, 1.0, 0.2, 1, 1));
    }
    showFlats.push(flats);
  });

  // ---------- 剧目标配 ----------
  const setReq = (showId: number, eq: number, qty: number) =>
    db.prepare('INSERT INTO show_equipment (show_id, equipment_id, qty) VALUES (?,?,?)').run(showId, eq, qty);

  showIds.forEach((sid, i) => {
    const big = i === 0 || i === 3; // 大戏
    setReq(sid, ledPar, big ? 10 : 7);
    setReq(sid, beam, big ? 8 : 5);
    setReq(sid, profile, big ? 8 : 6);
    setReq(sid, follow, 2);
    setReq(sid, lconsole, 1);
    setReq(sid, dimmer, big ? 2 : 1);
    setReq(sid, lcable, big ? 6 : 4);
    setReq(sid, lineArray, big ? 8 : 6);
    setReq(sid, sub, big ? 4 : 2);
    setReq(sid, aconsole, 1);
    setReq(sid, amp, big ? 2 : 1);
    setReq(sid, micBox, 2);
    setReq(sid, monitor, 4);
    setReq(sid, acable, big ? 5 : 3);
    setReq(sid, platform, big ? 6 : 4);
    setReq(sid, curtain, 3);
    setReq(sid, stairs, 2);
    setReq(sid, batten6, 2);
    setReq(sid, batten9, big ? 3 : 2);
    if (big) setReq(sid, batten12, 1);
    setReq(sid, hoist, big ? 6 : 4);
    setReq(sid, rope, 2);
    setReq(sid, propBox, big ? 8 : 5);
    setReq(sid, table, 2);
    setReq(sid, chair, big ? 4 : 3);
    for (const f of showFlats[i]) setReq(sid, f, 1);
  });

  // ---------- 巡演站点(30站, 部分剧场去两次) ----------
  const stopPlan: { venue: number; show: number }[] = [];
  const order = [...venueIds];
  // 第一轮 18 站
  for (let i = 0; i < order.length; i++) stopPlan.push({ venue: order[i], show: showIds[i % showIds.length] });
  // 第二轮 12 站: 回访部分剧场(有的换剧目, 有的同剧目复演)
  const revisit = [0, 2, 4, 6, 8, 10, 12, 14, 1, 5, 7, 9];
  revisit.forEach((vi, k) => {
    const sameShow = k % 3 === 0; // 1/3 同剧目复演
    stopPlan.push({
      venue: venueIds[vi],
      show: sameShow ? showIds[vi % showIds.length] : showIds[(vi + 2) % showIds.length]
    });
  });

  const start = new Date('2026-01-10');
  stopPlan.forEach((sp, i) => {
    const d = new Date(start.getTime() + i * 3 * 86400000);
    db.prepare('INSERT INTO stops (seq, venue_id, show_id, performance_date) VALUES (?,?,?,?)')
      .run(i + 1, sp.venue, sp.show, d.toISOString().slice(0, 10));
  });

  // ---------- 前几站的报损 ----------
  const dmg = (stopSeq: number, eq: number, qty: number, note: string) => {
    db.prepare('INSERT INTO damages (stop_id, equipment_id, qty, note, created_at) VALUES (?,?,?,?,?)')
      .run(stopSeq, eq, qty, note, new Date().toISOString());
  };
  dmg(3, micBox, 1, '装车时摔落, 一箱话筒受损');
  dmg(5, ledPar, 1, '运输途中进水');
  dmg(8, beam, 2, '灯体故障无法修复');
  dmg(11, monitor, 1, '单元烧坏');
  dmg(1, showFlats[0][1], 1, '布景片撕裂无法修复'); // 《茶馆》茶馆内景, 后续《茶馆》各站带不了

  // 预生成前两站清单, 方便打开页面就有数据
  generateList(1);
  generateList(2);

  const counts = {
    venues: (db.prepare('SELECT COUNT(*) c FROM venues').get() as any).c,
    shows: (db.prepare('SELECT COUNT(*) c FROM shows').get() as any).c,
    equipment_types: (db.prepare('SELECT COUNT(*) c FROM equipment').get() as any).c,
    equipment_boxes: (db.prepare('SELECT SUM(owned_qty) c FROM equipment').get() as any).c,
    stops: (db.prepare('SELECT COUNT(*) c FROM stops').get() as any).c,
  };
  console.log('seed 完成:', counts);
}

seed();
