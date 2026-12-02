<script setup lang="ts">
import { computed, useId } from 'vue';
import {
  generateOpticalMaps,
  supportsSvgBackdropFilter,
  type OpticalFilterConfig,
} from './opticalEngine';

const props = withDefaults(
  defineProps<{
    config: OpticalFilterConfig;
    scaleRatio?: number;
  }>(),
  {
    scaleRatio: 1,
  }
);

const rawId = useId();
const filterId = computed(() => `vlg-filter-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`);
const isActive = supportsSvgBackdropFilter();
const maps = computed(() =>
  isActive
    ? generateOpticalMaps(props.config)
    : { dispUrl: '', specUrl: '', maxDisplacement: 0 }
);
const displacementScale = computed(() => maps.value.maxDisplacement * props.scaleRatio);

defineExpose({
  filterId,
});
</script>

<template>
  <svg
    v-if="isActive && maps.dispUrl && maps.specUrl"
    color-interpolation-filters="sRGB"
    aria-hidden="true"
    style="position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none"
  >
    <defs>
      <filter :id="filterId">
        <feGaussianBlur
          in="SourceGraphic"
          :stdDeviation="config.blur ?? 0"
          result="blurred_source"
        />
        <feImage
          :href="maps.dispUrl"
          x="0"
          y="0"
          :width="config.width"
          :height="config.height"
          preserveAspectRatio="none"
          result="displacement_map"
        />
        <feDisplacementMap
          in="blurred_source"
          in2="displacement_map"
          :scale="displacementScale"
          xChannelSelector="R"
          yChannelSelector="G"
          result="displaced"
        />
        <feColorMatrix
          in="displaced"
          type="saturate"
          :values="String(config.specularSaturation ?? 4)"
          result="displaced_saturated"
        />
        <feImage
          :href="maps.specUrl"
          x="0"
          y="0"
          :width="config.width"
          :height="config.height"
          preserveAspectRatio="none"
          result="specular_layer"
        />
        <feComposite
          in="displaced_saturated"
          in2="specular_layer"
          operator="in"
          result="specular_saturated"
        />
        <feComponentTransfer in="specular_layer" result="specular_faded">
          <feFuncA type="linear" :slope="config.specularOpacity ?? 0.4" />
        </feComponentTransfer>
        <feBlend
          in="specular_saturated"
          in2="displaced"
          mode="normal"
          result="withSaturation"
        />
        <feBlend in="specular_faded" in2="withSaturation" mode="normal" />
      </filter>
    </defs>
  </svg>
</template>
