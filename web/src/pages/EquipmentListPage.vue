<template>
  <div>
    <div class="card">
      <div class="row">
        <h2 style="margin:0">器材清单</h2>
        <select v-model.number="stopId" @change="load">
          <option :value="0" disabled>选择站点</option>
          <option v-for="s in stops" :key="s.id" :value="s.id">
            第{{ s.seq }}站 · {{ s.performance_date }} · {{ s.city }} {{ s.venue_name }} · 《{{ s.show_name }}》
          </option>
        </select>
        <button @click="genList" :disabled="!stopId">重新生成清单</button>
      </div>
    </div>

    <div v-if="notes.length" class="card">
      <h3>生成说明</h3>
      <p v-for="(n, i) in notes" :key="i" class="note">
        <span class="tag" :class="tagClass(n.kind)">{{ kindLabel(n.kind) }}</span> {{ n.text }}
      </p>
    </div>

    <div v-if="groups.length" class="card">
      <h3>共 {{ items.length }} 箱</h3>
      <div v-for="g in groups" :key="g.dept">
        <h3>{{ g.dept }}部门 · {{ g.items.length }} 箱</h3>
        <table>
          <thead>
            <tr><th>编号</th><th>器材</th><th>箱号</th><th>单重</th><th>尺寸(m)</th><th>来源</th></tr>
          </thead>
          <tbody>
            <tr v-for="it in g.items" :key="it.id">
              <td>{{ it.code }}</td>
              <td>{{ it.name }}<span v-if="it.is_long" class="tag" style="margin-left:6px">长件</span></td>
              <td>#{{ it.box_no }}</td>
              <td>{{ it.weight_kg }}kg</td>
              <td>{{ it.length_m }}×{{ it.width_m }}×{{ it.height_m }}</td>
              <td><span class="tag" :class="it.source === 'carried' ? 'warn' : ''">{{ it.source === 'carried' ? '沿用上站' : '标配' }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div v-else-if="stopId" class="card muted">该站还没有清单, 点「重新生成清单」。</div>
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
const items = ref<any[]>([]);
const notes = ref<any[]>([]);

const groups = computed(() => {
  const m = new Map<string, any[]>();
  for (const it of items.value) {
    if (!m.has(it.dept)) m.set(it.dept, []);
    m.get(it.dept)!.push(it);
  }
  return [...m.entries()].map(([dept, items]) => ({ dept, items }));
});

const kindLabel = (k: string) => ({
  carried: '沿用', added: '新增', removed: '减带',
  excluded_proscenium: '台口排除', damaged_out: '报损扣除', stock_short: '库存不足'
}[k] ?? k);
const tagClass = (k: string) =>
  k === 'excluded_proscenium' || k === 'damaged_out' || k === 'stock_short' ? 'bad'
  : k === 'carried' || k === 'added' ? 'warn' : '';

async function load() {
  if (!stopId.value) return;
  router.replace(`/list/${stopId.value}`);
  const r = await api(`/api/stops/${stopId.value}/items`);
  items.value = r.items;
  notes.value = r.notes;
}

async function genList() {
  await post(`/api/stops/${stopId.value}/generate-list`);
  await load();
}

const off = onWs(msg => { if (msg.type === 'list_generated' && msg.stop_id === stopId.value) load(); });

onMounted(async () => {
  stops.value = await api('/api/stops');
  if (!stopId.value && stops.value.length) stopId.value = stops.value[0].id;
  await load();
});
onUnmounted(off);
watch(() => route.params.stopId, v => { const n = Number(v) || 0; if (n && n !== stopId.value) { stopId.value = n; load(); } });
</script>

<style scoped>
.note { margin: 4px 0; font-size: 13px; }
</style>
