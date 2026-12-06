import { createRouter, createWebHistory } from 'vue-router';
import {
  consumePendingAppUpdateAndNavigate,
  hasPendingAppUpdate,
  isChunkLoadError,
  recoverFromChunkError,
  setPendingChunkRecoveryTarget,
} from '@/platform/chunkRecovery';
import { hasCompletedOnboarding } from '@/platform/onboardingState';
import { useAuthStore } from '@/stores/auth';
import ScheduleView from '@/views/ScheduleView.vue';

export const FEATURE_KEYS = [
  'duty',
  'couple',
  'grades',
  'social-grades',
  'exams',
  'training-plan',
  'teaching-progress',
  'academic-warnings',
  'textbooks',
  'classrooms',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const MINE_SECTIONS = [
  'appearance',
  'schedule',
  'language',
  'accounts',
  'cache',
  'agreement',
  'privacy',
  'about',
] as const;

export type MineSectionKey = (typeof MINE_SECTIONS)[number];

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      redirect: '/schedule',
    },
    {
      path: '/onboarding',
      name: 'onboarding',
      component: () => import('@/views/OnboardingView.vue'),
      meta: { public: true },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/schedule',
      name: 'schedule',
      component: ScheduleView,
    },
    {
      path: '/features/:feature?',
      name: 'features',
      component: () => import('@/views/FeaturesView.vue'),
    },
    {
      path: '/mine/:section?',
      name: 'mine',
      component: () => import('@/views/MineView.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/schedule',
    },
  ],
});

router.beforeEach((to, from) => {
  const authStore = useAuthStore();
  const onboarded = hasCompletedOnboarding();

  if (!onboarded) {
    if (to.name !== 'onboarding') {
      return {
        path: '/onboarding',
        query:
          to.fullPath && to.fullPath !== '/' && to.fullPath !== '/schedule'
            ? { redirect: to.fullPath }
            : undefined,
        replace: true,
      };
    }
    return true;
  }

  if (to.name === 'onboarding' && to.query.preview !== '1') {
    return {
      path: authStore.isLoggedIn ? '/schedule' : '/login',
      replace: true,
    };
  }

  if (!to.meta.public && !authStore.isLoggedIn) {
    return {
      path: '/login',
      query: to.fullPath !== '/schedule' ? { redirect: to.fullPath } : undefined,
      replace: true,
    };
  }
  if (
    hasPendingAppUpdate() &&
    from.matched.length > 0 &&
    to.fullPath !== from.fullPath &&
    consumePendingAppUpdateAndNavigate(to.fullPath)
  ) {
    return false;
  }
  setPendingChunkRecoveryTarget(to.fullPath);
  return true;
});

router.afterEach(() => {
  setPendingChunkRecoveryTarget('');
});

router.onError((err, to) => {
  if (isChunkLoadError(err)) {
    recoverFromChunkError(to?.fullPath);
  }
});

export default router;
