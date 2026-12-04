<template>
  <div>
    <div class="card">
      <div class="row">
        <h2 style="margin:0">装车方案</h2>
        <select v-model.number="stopId" @change="load">
          <option :value="0" disabled>选择站点</option>
          <option v-for="s in stops" :key="s.id" :value="s.id">
            第{{ s.seq }}站 · {{ s.city }} {{ s.venue_name }} · 《{{ s.show_name }}》
          </option>
        </select>
        <button @click="startPlan" :disabled="!stopId || running">计算装车方案</button>
        <span v-if="running" class="muted">{{ progressMsg }}</span>
      </div>
      <div v-if="plan" class="row" style="margin-top:12px">
        <div class="progress" style="flex:1;max-width:400px">
          <div :style="{ width: plan.progress + '%' }"></div>
        </div>
        <span class="muted">{{ plan.progress }}% · {{ plan.message }}</span>
        <span class="tag" :class="plan.status === 'done' ? 'ok' : plan.status === 'failed' ? 'bad' : 'warn'">
          {{ { running: '计算中', done: '已完成', failed: '失败' }[plan.status as string] }}
        </span>
      </div>
    </div>

    <template v-if="result">
      <div class="card">
        <h3>车辆与装载概况 · {{ result.truck.name }}</h3>
        <div class="row">
          <span class="tag">车厢 {{ result.truck.length }}m × {{ result.truck.width }}m × {{ result.truck.height }}m</span>
          <span class="tag">总重 {{ result.stats.total_weight_kg }}kg / {{ result.truck.maxPayload }}kg</span>
          <span class="tag">已装 {{ result.stats.loaded_boxes }} / {{ result.stats.total_boxes }} 箱</span>
          <span class="tag">主区 {{ result.stats.main_stacks }} 垛 · 地面 {{ result.stats.floor_used_m2 }}/{{ result.stats.floor_total_m2 }}㎡</span>
          <span class="tag">长件区用了 {{ result.stats.side_layers_used }} 层</span>
          <span v-if="result.stats.overflow_boxes" class="tag bad">装不下 {{ result.stats.overflow_boxes }} 件</span>
        </div>
        <h3>装载规则</h3>
        <p v-for="(r, i) in result.rules" :key="i" class="muted" style="margin:2px 0">· {{ r }}</p>
      </div>

      <div v-if="result.overflow.length" class="card">
        <h3 style="color:#b3261e">车厢装不下的器材(需另想办法: 减带/换车/第二批)</h3>
        <table>
          <thead><tr><th>编号</th><th>器材</th><th>箱号</th><th>部门</th><th>重量</th><th>原因</th></tr></thead>
          <tbody>
            <tr v-for="(o, i) in result.overflow" :key="i">
              <td>{{ o.code }}</td><td>{{ o.name }}</td><td>#{{ o.box_no }}</td>
              <td>{{ o.dept }}</td><td>{{ o.weight_kg }}kg</td><td>{{ o.reason }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="card">
        <h3>装车顺序(1 = 最先装, 靠里; 数字大的后装, 靠车门先卸)</h3>
        <table>
          <thead>
            <tr><th>装车序</th><th>编号</th><th>器材</th><th>箱号</th><th>部门</th><th>重量</th><th>区域</th><th>位置</th><th>装台使用顺序</th></tr>
          </thead>
          <tbody>
            <tr v-for="p in result.placements" :key="p.item_id">
              <td>{{ p.load_seq }}</td>
              <td>{{ p.code }}</td>
              <td>{{ p.name }}</td>
              <td>#{{ p.box_no }}</td>
              <td>{{ p.dept }}</td>
              <td>{{ p.weight_kg }}kg</td>
              <td><span class="tag" :class="p.zone === 'side' ? 'warn' : ''">{{ p.zone === 'side' ? '长件区(侧放平)' : '主堆码区' }}</span></td>
              <td>{{ p.zone === 'side' ? `第${p.layer}层` : `第${p.stack}垛 第${p.layer}层` }}</td>
              <td>{{ useLabel(p.use_order) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <div v-else-if="plan?.status !== 'running'" class="card muted">还没有方案, 点「计算装车方案」。计算在后台任务里跑, 进度实时显示。</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, post } from '../api';
import { onWs } from '../ws';

const route = useRoute();
const router = useRouter();
const stops = ref<any[]>([]);
const stopId = ref(Number(route.params.stopId) || 0);
const plan = ref<any>(null);
const progressMsg = ref('');

const running = computed(() => plan.value?.status === 'running');
const result = computed(() => plan.value?.result ?? null);

const useLabel = (u: number) => ({ 1: '1·最先装台用', 2: '2', 3: '3', 4: '4', 5: '5·最后才用' }[u] ?? u);

async function load() {
  if (!stopId.value) return;
  router.replace(`/plan/${stopId.value}`);
  plan.value = await api(`/api/stops/${stopId.value}/plan`);
}

async function startPlan() {
  try {
    await post(`/api/stops/${stopId.value}/plan`);
    plan.value = { status: 'running', progress: 0, message: '排队中', result: null };
  } catch (e: any) { alert(e.message); }
}

const off = onWs(msg => {
  if (msg.type === 'job_progress' && msg.stop_id === stopId.value) {
    progressMsg.value = msg.message;
    if (msg.status === 'running') {
      plan.value = { ...(plan.value ?? {}), status: 'running', progress: msg.progress, message: msg.message };
    } else {
      load(); // done / failed: 拉完整结果
    }
  }
  if (msg.type === 'list_generated' && msg.stop_id === stopId.value) load();
});

onMounted(async () => {
  stops.value = await api('/api/stops');
  if (!stopId.value && stops.value.length) stopId.value = stops.value[0].id;
  await load();
});
onUnmounted(off);
watch(() => route.params.stopId, v => { const n = Number(v) || 0; if (n && n !== stopId.value) { stopId.value = n; load(); } });
</script>
