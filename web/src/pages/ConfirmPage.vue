<template>
  <div>
    <div class="card">
      <div class="row">
        <h2 style="margin:0">装车确认</h2>
        <select v-model.number="stopId" @change="load">
          <option :value="0" disabled>选择站点</option>
          <option v-for="s in stops" :key="s.id" :value="s.id">
            第{{ s.seq }}站 · {{ s.city }} {{ s.venue_name }} · 《{{ s.show_name }}》
          </option>
        </select>
      </div>
      <div class="row" style="margin-top:12px">
        <label>我是</label>
        <input v-model="me.name" placeholder="姓名" style="width:120px" @change="saveMe" />
        <select v-model="me.dept" @change="saveMe">
          <option v-for="d in ['灯光', '音响', '舞美']" :key="d" :value="d">{{ d }}部门</option>
        </select>
        <span class="muted">只能确认本部门的器材; 确认后其他人实时可见。</span>
      </div>
    </div>

    <div v-if="items.length" class="card">
      <div class="row">
        <div v-for="g in deptStats" :key="g.dept" style="min-width:180px">
          <div class="row" style="gap:6px">
            <b>{{ g.dept }}</b>
            <div class="progress" style="flex:1"><div :style="{ width: g.pct + '%' }"></div></div>
            <span class="muted">{{ g.done }}/{{ g.total }}</span>
          </div>
        </div>
        <div style="flex:1"></div>
        <button v-if="!departed" :disabled="!allConfirmed" @click="depart">
          {{ allConfirmed ? '全部确认完毕 · 发车' : '全部确认完才能发车' }}
        </button>
        <span v-else class="tag ok">已发车</span>
      </div>
    </div>

    <div v-for="g in groups" :key="g.dept" class="card">
      <h3>{{ g.dept }}部门 · {{ g.items.filter(i => i.confirmed_by).length }}/{{ g.items.length }}</h3>
      <table>
        <thead><tr><th></th><th>编号</th><th>器材</th><th>箱号</th><th>重量</th><th>确认人</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="it in g.items" :key="it.id" :class="{ confirmed: it.confirmed_by }">
            <td>
              <input type="checkbox" :checked="!!it.confirmed_by"
                :disabled="!me.name || (!it.confirmed_by && it.dept !== me.dept) || (!!it.confirmed_by && it.confirmed_by !== me.name)"
                @change="toggle(it)" />
            </td>
            <td>{{ it.code }}</td>
            <td>{{ it.name }}</td>
            <td>#{{ it.box_no }}</td>
            <td>{{ it.weight_kg }}kg</td>
            <td>
              <span v-if="it.confirmed_by" class="tag ok">{{ it.confirmed_by }}</span>
              <span v-else class="muted">未确认</span>
            </td>
            <td class="muted">{{ it.confirmed_at ? it.confirmed_at.slice(11, 19) : '' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="stopId && !items.length" class="card muted">该站还没有器材清单, 请先在「巡演站点」页生成清单。</div>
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
const departed = ref(false);

const me = ref(JSON.parse(localStorage.getItem('confirm-me') ?? '{"name":"","dept":"灯光"}'));
function saveMe() { localStorage.setItem('confirm-me', JSON.stringify(me.value)); }

const groups = computed(() => {
  const m = new Map<string, any[]>();
  for (const it of items.value) {
    if (!m.has(it.dept)) m.set(it.dept, []);
    m.get(it.dept)!.push(it);
  }
  return [...m.entries()].map(([dept, items]) => ({ dept, items }));
});

const deptStats = computed(() => groups.value.map(g => {
  const done = g.items.filter(i => i.confirmed_by).length;
  return { dept: g.dept, done, total: g.items.length, pct: g.items.length ? Math.round(100 * done / g.items.length) : 0 };
}));

const allConfirmed = computed(() => items.value.length > 0 && items.value.every(i => i.confirmed_by));

async function load() {
  if (!stopId.value) return;
  router.replace(`/confirm/${stopId.value}`);
  const r = await api(`/api/stops/${stopId.value}/items`);
  items.value = r.items;
  const s = stops.value.find(x => x.id === stopId.value);
  departed.value = s?.status === 'departed';
}

async function toggle(it: any) {
  try {
    if (it.confirmed_by) {
      await post(`/api/stops/${stopId.value}/unconfirm`, { item_id: it.id, name: me.value.name });
    } else {
      await post(`/api/stops/${stopId.value}/confirm`, { item_id: it.id, name: me.value.name, dept: me.value.dept });
    }
  } catch (e: any) { alert(e.message); await load(); }
}

async function depart() {
  try {
    await post(`/api/stops/${stopId.value}/depart`);
    departed.value = true;
  } catch (e: any) { alert(e.message); }
}

const off = onWs(msg => {
  if (msg.stop_id !== stopId.value) return;
  if (msg.type === 'confirm') {
    const it = items.value.find(i => i.id === msg.item_id);
    if (it) { it.confirmed_by = msg.confirmed_by; it.confirmed_at = new Date().toISOString(); }
  } else if (msg.type === 'unconfirm') {
    const it = items.value.find(i => i.id === msg.item_id);
    if (it) { it.confirmed_by = null; it.confirmed_at = null; }
  } else if (msg.type === 'departed') {
    departed.value = true;
  } else if (msg.type === 'list_generated') {
    load();
  }
});

onMounted(async () => {
  stops.value = await api('/api/stops');
  if (!stopId.value && stops.value.length) stopId.value = stops.value[0].id;
  await load();
});
onUnmounted(off);
watch(() => route.params.stopId, v => { const n = Number(v) || 0; if (n && n !== stopId.value) { stopId.value = n; load(); } });
</script>

<style scoped>
tr.confirmed td { background: #f2faf3; }
</style>
