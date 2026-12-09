<template>
  <div v-if="visible" class="up-bar" :class="state.status" role="status" aria-live="polite">
    <div class="up-head">
      <span class="up-name">
        <template v-if="state.status === 'uploading'">⏳</template>
        <template v-else-if="state.status === 'success'">✅</template>
        <template v-else-if="state.status === 'error'">⚠️</template>
        {{ state.fileName || fileName || '文件' }}
      </span>
      <span class="up-side">
        <template v-if="state.status === 'uploading'">{{ state.progress || 0 }}%</template>
        <template v-else-if="state.status === 'success'">上传成功</template>
        <template v-else>上传失败</template>
      </span>
    </div>

    <div v-if="state.status === 'uploading'" class="up-track">
      <div class="up-fill" :style="{ width: (state.progress || 0) + '%' }"></div>
    </div>

    <div v-if="state.status === 'error'" class="up-error">
      <span class="up-msg">{{ state.msg || msg || '上传失败，请重试' }}</span>
      <span class="up-actions">
        <button type="button" class="up-btn" @click="$emit('retry')">重试</button>
        <button type="button" class="up-btn ghost" @click="$emit('remove')">移除</button>
      </span>
    </div>

    <div v-if="state.status === 'success' && showSuccess" class="up-ok">已完成上传，提交后才会关联到本单据</div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

// 两种用法：
// 1) 传入 useUploadTask() 的 state（推荐）：<UploadProgress :state="att.state" @retry @remove />
// 2) 直接传 status/progress/fileName/msg（受控展示）
const props = defineProps({
  state: { type: Object, default: null },
  status: { type: String, default: 'idle' }, // idle | uploading | success | error
  progress: { type: Number, default: 0 },
  fileName: { type: String, default: '' },
  msg: { type: String, default: '' },
  showSuccess: { type: Boolean, default: false },
})
defineEmits(['retry', 'remove'])

const state = computed(() => props.state || {
  status: props.status,
  progress: props.progress,
  fileName: props.fileName,
  msg: props.msg,
})
const visible = computed(() => ['uploading', 'error'].includes(state.value.status)
  || (state.value.status === 'success' && props.showSuccess))
</script>

<style scoped>
.up-bar {
  margin-top: 6px;
  padding: 8px 10px;
  border: 1px solid var(--vp-c-divider, #e5e7eb);
  border-radius: 8px;
  background: var(--vp-c-bg-soft, #f8f9fb);
  font-size: 13px;
  line-height: 1.5;
}
.up-bar.error {
  border-color: #ffa8a8;
  background: #fff5f5;
}
.up-bar.success {
  border-color: #8ce99a;
  background: #f4fce3;
}
.up-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.up-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vp-c-text-1, #1f2937);
}
.up-side {
  flex: none;
  color: var(--vp-c-text-2, #6b7280);
  font-variant-numeric: tabular-nums;
}
.up-track {
  margin-top: 6px;
  height: 6px;
  border-radius: 999px;
  background: rgba(62, 123, 250, 0.15);
  overflow: hidden;
}
.up-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--vp-c-brand-1, #3e7bfa);
  transition: width 0.18s ease;
}
.up-error {
  margin-top: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.up-msg {
  color: #c92a2a;
  word-break: break-all;
}
.up-actions {
  flex: none;
  display: inline-flex;
  gap: 6px;
}
.up-btn {
  border: 1px solid #c92a2a;
  color: #c92a2a;
  background: #fff;
  border-radius: 6px;
  padding: 2px 10px;
  font-size: 12px;
  cursor: pointer;
}
.up-btn:hover { background: #fff0f0; }
.up-btn.ghost {
  border-color: var(--vp-c-divider, #d0d5dd);
  color: var(--vp-c-text-2, #4b5563);
}
.up-ok {
  margin-top: 4px;
  color: #2b8a3e;
  font-size: 12px;
}
</style>
