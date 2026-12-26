import { createRouter, createWebHistory } from 'vue-router';
import OrderDetailView from '../views/OrderDetailView.vue';
import OrdersListView from '../views/OrdersListView.vue';

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) {
      return savedPosition;
    }
    return { top: 0 };
  },
  routes: [
    {
      path: '/',
      name: 'home-reference-order',
      component: OrderDetailView,
      props: { defaultOrderNumber: '853933' },
    },
    {
      path: '/orders',
      name: 'orders-list',
      component: OrdersListView,
    },
    {
      path: '/orders/:number',
      name: 'order-detail',
      component: OrderDetailView,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
});
