import { db } from './db';

/** 13米厢式货车 */
export const TRUCK = {
  name: '13米厢式货车',
  length: 13.0,     // 车厢内长(米)
  width: 2.5,       // 内宽
  height: 2.8,      // 内高
  sideWidth: 1.2,   // 一侧长件区宽度(吊杆/布景片放平区)
  sideLayers: 6,    // 长件区最多叠几层(布景片薄, 可叠放)
  maxPayload: 18000 // 最大载重 kg
};

export interface PlanItem {
  item_id: number;
  code: string;
  name: string;
  dept: string;
  box_no: number;
  weight_kg: number;
  use_order: number;
}

export interface Placement extends PlanItem {
  load_seq: number;          // 装车顺序号, 1 = 最先装
  zone: 'side' | 'main';     // side=靠一侧放平长件区, main=主堆码区
  layer: number;             // 第几层(1=贴车底)
  stack: number;             // 主区第几垛 / 长件区第几段
  reason?: string;
}

export interface OverflowItem extends PlanItem {
  reason: string;
}

export interface PlanResult {
  truck: typeof TRUCK;
  placements: Placement[];
  overflow: OverflowItem[];
  stats: {
    total_boxes: number;
    loaded_boxes: number;
    overflow_boxes: number;
    total_weight_kg: number;
    main_stacks: number;
    side_layers_used: number;
    floor_used_m2: number;
    floor_total_m2: number;
  };
  rules: string[];
}

interface MainStack {
  no: number;
  footL: number;
  footW: number;
  heightUsed: number;
  topWeight: number;
  bottomIsFlat: boolean;
  count: number;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * 计算装车方案。规则:
 *  - 下一站先用的最后装: use_order 小的(装台时先用)排在装车顺序后面;
 *  - 重的压下面: 同使用顺序内重的先装; 堆码时只允许把箱子放到不轻于它的箱子上面;
 *  - 吊杆/布景片等长件靠车厢一侧放平, 可叠 sideLayers 层;
 *  - 灯具箱不能压在布景片上: 布景片只在长件区, 灯具箱只进主堆码区, 结构上保证;
 *  - 放不下的逐件列入 overflow 并说明原因。
 */
export async function computeLoadPlan(
  stopId: number,
  onProgress: (p: number, msg: string) => void
): Promise<PlanResult> {
  onProgress(5, '读取器材清单');
  const items = db.prepare(
    `SELECT si.id AS item_id, si.box_no, e.code, e.name, e.dept,
            e.weight_kg, e.length_m, e.width_m, e.height_m,
            e.is_long, e.is_flat, e.use_order, e.category
     FROM stop_items si JOIN equipment e ON e.id = si.equipment_id
     WHERE si.stop_id = ?`
  ).all(stopId) as any[];
  if (items.length === 0) throw new Error('该站还没有器材清单, 请先生成清单');

  await sleep(300);
  onProgress(15, `共 ${items.length} 箱, 按使用顺序与重量排序`);

  // 装车顺序: 先用的后装(use_order 升序的逆序) -> use_order 降序; 同级内重的先装(压下面)
  const sorted = [...items].sort((a, b) =>
    b.use_order - a.use_order || b.weight_kg - a.weight_kg || a.code.localeCompare(b.code)
  );

  await sleep(300);
  onProgress(30, '长件(吊杆/布景片)靠车厢一侧放平, 其余进主堆码区');

  const placements: Placement[] = [];
  const overflow: OverflowItem[] = [];
  let totalWeight = 0;
  let loadSeq = 0;

  // ---- 长件区: 沿车厢一侧放平, 分层 ----
  const sideLayerLen = new Array<number>(TRUCK.sideLayers).fill(0); // 每层已用长度

  // ---- 主堆码区 ----
  const floorTotal = TRUCK.length * (TRUCK.width - TRUCK.sideWidth);
  let floorUsed = 0;
  const stacks: MainStack[] = [];

  const fitsOn = (s: MainStack, it: any): boolean => {
    if (s.heightUsed + it.height_m > TRUCK.height) return false;
    if (s.topWeight < it.weight_kg) return false; // 重的要压在下面
    if (s.bottomIsFlat && it.category === 'lighting') return false; // 灯具箱不能压布景片
    const fitsDirect = it.length_m <= s.footL && it.width_m <= s.footW;
    const fitsRotated = it.width_m <= s.footL && it.length_m <= s.footW;
    return fitsDirect || fitsRotated;
  };

  // 单趟按装车顺序处理: 长件进侧放区, 箱件进主堆码区
  for (const it of sorted) {
    if (totalWeight + it.weight_kg > TRUCK.maxPayload) {
      overflow.push({ ...it, reason: '超过车辆最大载重' });
      continue;
    }

    if (it.is_long) {
      let placed = false;
      for (let L = 0; L < TRUCK.sideLayers; L++) {
        if (sideLayerLen[L] + it.length_m <= TRUCK.length) {
          sideLayerLen[L] += it.length_m;
          placements.push({ ...toPlanItem(it), load_seq: ++loadSeq, zone: 'side', layer: L + 1, stack: 1 });
          totalWeight += it.weight_kg;
          placed = true;
          break;
        }
      }
      if (!placed) {
        overflow.push({
          ...toPlanItem(it),
          reason: `长件区 ${TRUCK.sideLayers} 层都排不下这根 ${it.length_m}m 长件(每层剩余长度不足)`
        });
      }
    } else {
      // 最佳垛位: 放上去后剩余高度最小
      let best: MainStack | null = null;
      let bestSlack = Infinity;
      for (const s of stacks) {
        if (fitsOn(s, it)) {
          const slack = TRUCK.height - (s.heightUsed + it.height_m);
          if (slack < bestSlack) { bestSlack = slack; best = s; }
        }
      }
      if (best) {
        best.heightUsed += it.height_m;
        best.topWeight = it.weight_kg;
        best.count++;
        placements.push({ ...toPlanItem(it), load_seq: ++loadSeq, zone: 'main', layer: best.count, stack: best.no });
        totalWeight += it.weight_kg;
      } else {
        // 开新垛
        const foot = it.length_m * it.width_m;
        if (floorUsed + foot <= floorTotal) {
          const s: MainStack = {
            no: stacks.length + 1,
            footL: it.length_m, footW: it.width_m,
            heightUsed: it.height_m, topWeight: it.weight_kg,
            bottomIsFlat: !!it.is_flat, count: 1
          };
          stacks.push(s);
          floorUsed += foot;
          placements.push({ ...toPlanItem(it), load_seq: ++loadSeq, zone: 'main', layer: 1, stack: s.no });
          totalWeight += it.weight_kg;
        } else {
          overflow.push({ ...toPlanItem(it), reason: '车厢地面面积已排满, 没有可开新垛的位置' });
        }
      }
    }
    if (loadSeq % 15 === 0) {
      onProgress(30 + Math.round(55 * loadSeq / items.length), `排布中 (${loadSeq}/${items.length} 件)`);
      await sleep(60);
    }
  }

  await sleep(300);
  onProgress(90, '汇总方案');

  const result: PlanResult = {
    truck: TRUCK,
    placements,
    overflow,
    stats: {
      total_boxes: items.length,
      loaded_boxes: placements.length,
      overflow_boxes: overflow.length,
      total_weight_kg: Math.round(totalWeight),
      main_stacks: stacks.length,
      side_layers_used: sideLayerLen.filter(l => l > 0).length,
      floor_used_m2: Math.round(floorUsed * 100) / 100,
      floor_total_m2: Math.round(floorTotal * 100) / 100
    },
    rules: [
      '下一站先用的最后装(装台先用顺序倒序装车)',
      '重的压在下面(同级先装重的, 堆码只许上不轻于下)',
      '吊杆/布景片等长件靠车厢一侧放平, 最多叠 ' + TRUCK.sideLayers + ' 层',
      '灯具箱不压在布景片上(布景片只在长件区, 灯具箱只进主堆码区)',
      '放不下的器材逐件列在「装不下」清单里'
    ]
  };

  onProgress(100, '完成');
  return result;
}

function toPlanItem(it: any): PlanItem {
  return {
    item_id: it.item_id, code: it.code, name: it.name, dept: it.dept,
    box_no: it.box_no, weight_kg: it.weight_kg, use_order: it.use_order
  };
}
