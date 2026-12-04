<template>
  <div>
    <div class="card">
      <h2>巡演站点</h2>
      <table>
        <thead>
          <tr>
            <th>场次</th><th>日期</th><th>城市</th><th>剧场</th><th>台口</th>
            <th>剧目</th><th>清单</th><th>装车方案</th><th>确认进度</th><th>状态</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in stops" :key="s.id">
            <td>{{ s.seq }}</td>
            <td>{{ s.performance_date }}</td>
            <td>{{ s.city }}</td>
            <td>{{ s.venue_name }}</td>
            <td>{{ s.proscenium_width }}m</td>
            <td>《{{ s.show_name }}》</td>
            <td>
              <span v-if="s.item_count" class="tag ok">{{ s.item_count }} 箱</span>
              <span v-else class="tag">未生成</span>
            </td>
            <td>
              <span v-if="s.plan_status === 'done'" class="tag ok">已完成</span>
              <span v-else-if="s.plan_status === 'running'" class="tag warn">计算中</span>
              <span v-else-if="s.plan_status === 'failed'" class="tag bad">失败</span>
              <span v-else class="tag">—</span>
            </td>
            <td>
              <div v-if="s.item_count" class="row" style="gap:6px">
                <div class="progress"><div :style="{ width: pct(s) + '%' }"></div></div>
                <span class="muted">{{ s.confirmed_count }}/{{ s.item_count }}</span>
              </div>
              <span v-else class="muted">—</span>
            </td>
            <td>
              <span v-if="s.status === 'departed'" class="tag ok">已发车</span>
              <span v-else class="tag">未发车</span>
            </td>
            <td>
              <div class="row" style="gap:6px">
                <button class="ghost" @click="genList(s)">生成清单</button>
                <button class="ghost" @click="openDamage(s)">报损</button>
                <RouterLink :to="`/list/${s.id}`"><button class="ghost">清单</button></RouterLink>
                <RouterLink :to="`/plan/${s.id}`"><button class="ghost">方案</button></RouterLink>
                <RouterLink :to="`/confirm/${s.id}`"><button class="ghost">确认</button></RouterLink>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="damageStop" class="card">
      <h3>第 {{ damageStop.seq }} 站 · {{ damageStop.venue_name }} 器材报损</h3>
      <div class="row">
        <select v-model.number="damageForm.equipment_id" style="min-width:260px">
          <option :value="0" disabled>选择器材</option>
          <option v-for="e in equipment" :key="e.id" :value="e.id">
            {{ e.code }} · {{ e.name }}(库存 {{ e.owned_qty }})
          </option>
        </select>
        <input v-model.number="damageForm.qty" type="number" min="1" style="width:80px" placeholder="数量" />
        <input v-model="damageForm.note" placeholder="报损说明" style="width:220px" />
        <button @click="submitDamage">提交报损</button>
        <button class="ghost" @click="damageStop = null">取消</button>
      </div>
      <p class="muted">报损后, 后续站点重新生成清单时会自动扣除这些器材。</p>
      <div v-if="damages.length">
        <h3>本站报损记录</h3>
        <table>
          <thead><tr><th>器材</th><th>数量</th><th>说明</th><th>时间</th></tr></thead>
          <tbody>
            <tr v-for="d in damages" :key="d.id">
              <td>{{ d.code }} · {{ d.equipment_name }}</td><td>{{ d.qty }}</td><td>{{ d.note }}</td><td>{{ d.created_at?.slice(0, 16).replace('T', ' ') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p v-if="toast" class="card">{{ toast }}</p>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { api, post } from '../api';
import { onWs } from '../ws';

const stops = ref<any[]>([]);
const equipment = ref<any[]>([]);
const damageStop = ref<any>(null);
const damages = ref<any[]>([]);
const damageForm = ref({ equipment_id: 0, qty: 1, note: '' });
const toast = ref('');

const pct = (s: any) => s.item_count ? Math.round(100 * s.confirmed_count / s.item_count) : 0;

async function load() {
  stops.value = await api('/api/stops');
}

async function genList(s: any) {
  const r = await post(`/api/stops/${s.id}/generate-list`);
  toast.value = `第 ${s.seq} 站清单已生成: ${r.items} 箱`;
  await load();
}

async function openDamage(s: any) {
  damageStop.value = s;
  damages.value = await api(`/api/stops/${s.id}/damages`);
  if (!equipment.value.length) equipment.value = await api('/api/equipment');
}

async function submitDamage() {
  if (!damageForm.value.equipment_id || damageForm.value.qty < 1) return;
  await post(`/api/stops/${damageStop.value.id}/damages`, damageForm.value);
  damageForm.value = { equipment_id: 0, qty: 1, note: '' };
  damages.value = await api(`/api/stops/${damageStop.value.id}/damages`);
}

const off = onWs(msg => {
  if (['confirm', 'unconfirm', 'departed', 'job_progress', 'list_generated', 'damage_reported'].includes(msg.type)) load();
});

onMounted(load);
onUnmounted(off);
</script>
