<template>
  <div class="app">
    <header class="topbar">
      <h1>巡演器材管理系统</h1>
      <nav>
        <RouterLink to="/stops">巡演站点</RouterLink>
        <RouterLink to="/list">器材清单</RouterLink>
        <RouterLink to="/plan">装车方案</RouterLink>
        <RouterLink to="/confirm">装车确认</RouterLink>
      </nav>
      <span class="ws" :class="{ on: wsState.connected }">
        {{ wsState.connected ? '实时已连接' : '实时断开…' }}
      </span>
    </header>
    <main>
      <RouterView />
    </main>
  </div>
</template>

<script setup lang="ts">
import { wsState } from './ws';
</script>

<style>
* { box-sizing: border-box; }
body { margin: 0; font-family: 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif; background: #f4f5f7; color: #222; }
.app { min-height: 100vh; }
.topbar { display: flex; align-items: center; gap: 24px; padding: 0 20px; height: 56px; background: #1f2a44; color: #fff; flex-wrap: wrap; }
.topbar h1 { font-size: 17px; margin: 0; }
.topbar nav { display: flex; gap: 4px; flex: 1; flex-wrap: wrap; }
.topbar nav a { color: #c8d2e8; text-decoration: none; padding: 6px 12px; border-radius: 6px; font-size: 14px; }
.topbar nav a.router-link-active { background: #3560c8; color: #fff; }
.ws { font-size: 12px; color: #f0a0a0; }
.ws.on { color: #8fe3a8; }
main { padding: 20px; max-width: 1200px; margin: 0 auto; }
.card { background: #fff; border-radius: 10px; padding: 16px 20px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #eee; white-space: nowrap; }
th { background: #f7f8fa; color: #555; font-weight: 600; }
button { cursor: pointer; border: none; border-radius: 6px; padding: 6px 14px; font-size: 13px; background: #3560c8; color: #fff; }
button:disabled { background: #b9c2d6; cursor: not-allowed; }
button.ghost { background: #eef1f7; color: #345; }
button.danger { background: #c0392b; }
select, input { padding: 6px 8px; border: 1px solid #ccd; border-radius: 6px; font-size: 13px; }
.tag { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 12px; background: #eef1f7; color: #456; }
.tag.ok { background: #e2f6e6; color: #1c7a34; }
.tag.warn { background: #fdf1dc; color: #9a6200; }
.tag.bad { background: #fbe3e0; color: #b3261e; }
.progress { height: 8px; background: #e8ebf2; border-radius: 4px; overflow: hidden; min-width: 80px; }
.progress > div { height: 100%; background: #3560c8; transition: width .3s; }
.muted { color: #889; font-size: 12px; }
h2 { font-size: 16px; margin: 0 0 12px; }
h3 { font-size: 14px; margin: 16px 0 8px; }
.row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
</style>
