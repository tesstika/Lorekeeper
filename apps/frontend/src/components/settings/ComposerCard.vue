<script setup lang="ts" vapor>
import { computed } from 'vue';
import NumberStepper from '@/components/ui/NumberStepper.vue';
import RangeSlider from '@/components/ui/RangeSlider.vue';
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue';
import { useSettingsStore } from '@/stores/settings';
import IconEditNote from '~icons/lucide/pen-tool';
import SectionHeader from './SectionHeader.vue';

const store = useSettingsStore();

const composer = computed(() => store.composer);

/** Readable timeout unit: 45 → "45s", 60 → "1m", 90 → "1m 30s", 360 → "6m". */
function timeoutLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

function update(patch: Parameters<typeof store.updateComposer>[0]): void {
  store.updateComposer(patch).catch(() => {
    // Re-sync from the server so the UI reflects the stored state after a failure.
    void store.load(true);
  });
}
</script>

<template>
  <section class="space-y-2">
    <SectionHeader :icon="IconEditNote" title="Composer Behavior" caption="Typing & Stream" />
    <div class="divide-y divide-outline-variant/25 overflow-hidden rounded-xl border border-outline-variant/40 bg-surface-container shadow-sm">
      <!-- Enter sends message -->
      <div class="flex items-center justify-between p-3.5">
        <div class="pr-4">
          <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Enter sends message</span>
          <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
            Shift + Enter creates a new paragraph line.
          </p>
        </div>
        <ToggleSwitch
          v-model="composer.enterToSend"
          label="Enter sends message"
          @update:model-value="update({ enterToSend: composer.enterToSend })"
        />
      </div>

      <!-- Auto-scroll -->
      <div class="flex items-center justify-between p-3.5">
        <div class="pr-4">
          <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Auto-scroll on response stream</span>
          <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
            Keeps the view anchored to the prose generation front.
          </p>
        </div>
        <ToggleSwitch
          v-model="composer.autoScroll"
          label="Auto-scroll on response stream"
          @update:model-value="update({ autoScroll: composer.autoScroll })"
        />
      </div>

      <!-- Edit default regenerate (D8) -->
      <div class="flex items-center justify-between p-3.5">
        <div class="pr-4">
          <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Edit defaults to regenerate</span>
          <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
            The edit dialog defaults to “Save &amp; regenerate after” instead of Save.
          </p>
        </div>
        <ToggleSwitch
          v-model="composer.editDefaultRegenerate"
          label="Edit defaults to regenerate after saving"
          @update:model-value="update({ editDefaultRegenerate: composer.editDefaultRegenerate })"
        />
      </div>

      <!-- Caret blink interval -->
      <div class="space-y-2 p-3.5">
        <div class="flex items-center justify-between">
          <div>
            <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Caret blink interval</span>
            <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
              Streaming caret blink period while text arrives.
            </p>
          </div>
          <span class="rounded-full border border-outline-variant/40 bg-surface-container-highest px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
            {{ composer.caretBlinkMs }}ms
          </span>
        </div>
        <RangeSlider
          v-model="composer.caretBlinkMs"
          label="Caret blink interval"
          :min="100"
          :max="2000"
          :step="50"
          :scale-labels="['100ms', '500ms', '2000ms']"
          @update:model-value="update({ caretBlinkMs: composer.caretBlinkMs })"
        />
      </div>

      <!-- Delivered blink interval -->
      <div class="space-y-2 p-3.5">
        <div class="flex items-center justify-between">
          <div>
            <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Delivered blink interval</span>
            <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
              Post-stream “delivered” dot blink period.
            </p>
          </div>
          <span class="rounded-full border border-outline-variant/40 bg-surface-container-highest px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
            {{ composer.deliveredBlinkMs }}ms
          </span>
        </div>
        <RangeSlider
          v-model="composer.deliveredBlinkMs"
          label="Delivered blink interval"
          :min="50"
          :max="2000"
          :step="50"
          :scale-labels="['50ms', '250ms', '2000ms']"
          @update:model-value="update({ deliveredBlinkMs: composer.deliveredBlinkMs })"
        />
      </div>

      <!-- Delivered blink count -->
      <div class="flex items-center justify-between p-3.5">
        <div>
          <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Delivered blink count</span>
          <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
            How many times the delivered dot blinks before settling.
          </p>
        </div>
        <NumberStepper
          v-model="composer.deliveredBlinks"
          label="delivered blink count"
          :min="1"
          :max="30"
          :step="1"
          @update:model-value="update({ deliveredBlinks: composer.deliveredBlinks })"
        />
      </div>

      <!-- Request & stream timeout -->
      <div class="space-y-2 p-3.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[16px] font-semibold leading-5.5 text-on-surface">Request &amp; stream timeout</span>
            <p class="mt-0.5 text-[11px] leading-3.5 text-secondary">
              Maximum duration to wait for the initial response or between stream tokens before timing
              out. Increase this up to 360s (6 min) for heavy thinking models or congested queues.
            </p>
          </div>
          <span class="shrink-0 whitespace-nowrap rounded-full border border-outline-variant/40 bg-surface-container-highest px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
            {{ timeoutLabel(composer.idleTimeoutSeconds) }}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <div class="min-w-0 flex-1">
            <RangeSlider
              v-model="composer.idleTimeoutSeconds"
              label="Request & stream timeout"
              :min="30"
              :max="360"
              :step="5"
              :scale-labels="['30s', '3m 15s', '6m']"
              @update:model-value="update({ idleTimeoutSeconds: composer.idleTimeoutSeconds })"
            />
          </div>
          <NumberStepper
            v-model="composer.idleTimeoutSeconds"
            label="request & stream timeout"
            :min="30"
            :max="360"
            :step="5"
            :format="timeoutLabel"
            @update:model-value="update({ idleTimeoutSeconds: composer.idleTimeoutSeconds })"
          />
        </div>
      </div>
    </div>
  </section>
</template>
