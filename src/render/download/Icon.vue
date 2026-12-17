<script setup lang="ts">
/** 24×24 的实心图标（src/render/shared/icons.ts 的 path） */
defineProps<{ d: string; size?: number }>()
</script>

<template>
  <svg :width="size ?? 20" :height="size ?? 20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path :d="d" fill="currentColor" />
  </svg>
</template>
