<script setup lang="ts">
import { useModalScrimState } from '@/composables/useModalScrim';

const { visible, zIndex } = useModalScrimState();
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-scrim">
      <div
        v-if="visible"
        class="modal-scrim"
        :style="{ zIndex }"
        aria-hidden="true"
      ></div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-scrim {
  position: fixed;
  inset: 0;
  contain: strict;
  background: var(--surface-scrim);
  pointer-events: none;
}

.modal-scrim-enter-active {
  will-change: opacity;
  transition: opacity 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.modal-scrim-leave-active {
  will-change: opacity;
  transition: opacity 0.2s cubic-bezier(0.4, 0, 1, 1);
}

.modal-scrim-enter-from,
.modal-scrim-leave-to {
  opacity: 0;
}
</style>
