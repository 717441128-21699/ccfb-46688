import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import App from './App.vue';
import StopsPage from './pages/StopsPage.vue';
import EquipmentListPage from './pages/EquipmentListPage.vue';
import LoadPlanPage from './pages/LoadPlanPage.vue';
import ConfirmPage from './pages/ConfirmPage.vue';

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/stops' },
    { path: '/stops', component: StopsPage },
    { path: '/list/:stopId?', component: EquipmentListPage },
    { path: '/plan/:stopId?', component: LoadPlanPage },
    { path: '/confirm/:stopId?', component: ConfirmPage },
  ]
});

createApp(App).use(router).mount('#app');
