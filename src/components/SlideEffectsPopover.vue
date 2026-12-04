<script setup lang="ts">
import { computed, ref } from 'vue'
import { RotateCcw, X } from 'lucide-vue-next'
import type {
  ColorLook,
  FitMode,
  LabeledOption,
  SlideEffectOverrides,
  SmartEffectsConfig,
} from '../types/slideshow'
import { COLOR_LOOK_OPTIONS, FIT_MODE_OPTIONS } from '../types/slideshow'
import {
  getColorLookLabel,
  getFitModeLabel,
  hasSlideEffectOverrides,
} from '../engine/slideEffects'

type ToggleOverrideChoice = 'default' | 'on' | 'off'

const TOGGLE_OVERRIDE_CHOICES: LabeledOption<ToggleOverrideChoice>[] = [
  { id: 'default', label: 'Default' },
  { id: 'on', label: 'On' },
  { id: 'off', label: 'Off' },
]

const props = defineProps<{
  overrides: SlideEffectOverrides
  globalEffects: SmartEffectsConfig
  thumbnailUrl: string | null
  slideNumber: number
  caption?: string
  holdSeconds?: number
  cropAdjusted: boolean
  titleCard?: boolean
  duration: number
  slideName: string
}>()

const emit = defineEmits<{
  (e: 'text', value: string, beginEdit: boolean): void
  (e: 'hold', value?: number): void
  (e: 'update', overrides: SlideEffectOverrides): void
  (e: 'reset' | 'centerCrop'): void
  (e: 'close'): void
}>()

const draftOutline = ref<NonNullable<SlideEffectOverrides['foregroundOutline']> | null>(null)
function addOutlinePoint(event: MouseEvent) {
  if (!draftOutline.value || draftOutline.value.length >= 128) return
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  draftOutline.value.push({
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
  })
}

const isEditingText = ref(false)
const hasAnyOverride = computed(() => hasSlideEffectOverrides(props.overrides))
const effectiveFitMode = computed<FitMode>(
  () => props.overrides.fitMode ?? props.globalEffects.fitMode,
)

/**
 * Emits a new overrides object with `key` set, or removed entirely when `value` is undefined,
 * so "Default" always means "inherit the sequence-wide setting" rather than a pinned copy of it.
 */
function applyOverridePatch<TKey extends keyof SlideEffectOverrides>(
  key: TKey,
  value: SlideEffectOverrides[TKey] | undefined,
) {
  const nextOverrides: SlideEffectOverrides = { ...props.overrides }
  if (value === undefined) {
    delete nextOverrides[key]
  } else {
    nextOverrides[key] = value
  }
  emit('update', nextOverrides)
}

function changeHold(input: HTMLInputElement) {
  if (!input.value) emit('hold')
  else if (input.reportValidity()) emit('hold', input.valueAsNumber)
  else input.value = props.holdSeconds?.toString() ?? ''
}

function resolveToggleChoice(overrideValue: boolean | undefined): ToggleOverrideChoice {
  if (overrideValue === undefined) return 'default'
  return overrideValue ? 'on' : 'off'
}

function convertToggleChoiceToOverride(choice: ToggleOverrideChoice): boolean | undefined {
  if (choice === 'default') return undefined
  return choice === 'on'
}

function formatToggleDefaultLabel(globalValue: boolean): string {
  return `Default (${globalValue ? 'On' : 'Off'})`
}

function optionButtonClass(isSelected: boolean): string {
  return isSelected
    ? 'border-indigo-500/70 bg-indigo-500/20 text-indigo-200'
    : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
}
</script>

<template>
  <div
    role="dialog"
    @keydown.esc.stop="emit('close')"
    aria-label="This photo"
    class="flex max-h-[min(57dvh,30rem)] w-72 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/95 text-left shadow-2xl shadow-black/70 backdrop-blur"
  >
    <!-- Header -->
    <div class="flex shrink-0 items-start justify-between gap-2 border-b border-zinc-800/80 px-3 py-2.5">
      <div class="min-w-0">
        <div class="text-xs font-semibold text-zinc-100">{{ titleCard ? 'Title card' : 'This photo' }} · {{ props.slideNumber }}</div>
        <div class="truncate text-[11px] text-zinc-500" :title="props.slideName">
          {{ props.slideName }}
        </div>
      </div>
      <button
        type="button"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
        aria-label="Close slide effects"
        @click="emit('close')"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3">
      <p v-if="!titleCard" class="text-[11px] leading-relaxed text-zinc-400">
        Overrides apply to this photo only. "Default" follows the Smart Effects settings.
      </p>

      <label class="block text-xs">{{ titleCard ? 'Title' : 'Caption' }}
        <input class="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 p-2" maxlength="160" :value="caption ?? ''"
          @input="emit('text', ($event.target as HTMLInputElement).value, !isEditingText); isEditingText = true"
          @blur="isEditingText = false" />
      </label>
      <label class="block text-xs">Hold for (seconds)
        <input type="number" min="0.4" max="600" step="any" class="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 p-2"
          :value="holdSeconds" :placeholder="duration.toFixed(1) + ' · slideshow timing'"
          @change="changeHold($event.target as HTMLInputElement)" />
      </label>
      <button v-if="holdSeconds !== undefined" class="text-xs text-indigo-300" @click="emit('hold')">Use slideshow timing</button>
      <p class="text-[11px] text-zinc-400">A fixed hold keeps its length during beat sync. Match Music Length divides the remaining time among the other slides, with a minimum of 0.4 seconds each.</p>
      <template v-if="!titleCard">
        <section v-if="thumbnailUrl" class="space-y-2 text-xs">
          <div class="font-medium">Foreground parallax</div>
          <template v-if="draftOutline">
            <p class="text-zinc-400">Tap around one subject’s outline, then apply to animate it.</p>
            <div class="relative cursor-crosshair" @click="addOutlinePoint">
              <img :src="thumbnailUrl" class="block w-full" draggable="false" alt="Photo for outlining the foreground subject" />
              <svg class="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                <polygon :points="draftOutline.map(p => p.x + ',' + p.y).join(' ')" fill="rgba(99,102,241,0.3)" stroke="white" stroke-width="1.5" vector-effect="non-scaling-stroke" />
                <circle v-for="(point, index) in draftOutline" :key="index" :cx="point.x" :cy="point.y" r=".009" fill="white" />
              </svg>
            </div>
            <div class="flex gap-3 text-indigo-300">
              <button :disabled="draftOutline.length < 3" class="disabled:opacity-40" @click="applyOverridePatch('foregroundOutline', draftOutline); draftOutline = null">Apply</button>
              <button :disabled="!draftOutline.length" @click="draftOutline.pop()">Undo point</button>
              <button @click="draftOutline = null">Cancel</button>
            </div>
          </template>
          <div v-else class="flex gap-3 text-indigo-300">
            <button @click="draftOutline = []">{{ overrides.foregroundOutline ? 'Redraw outline' : 'Outline a subject' }}</button>
            <button v-if="overrides.foregroundOutline" @click="applyOverridePatch('foregroundOutline', undefined)">Remove</button>
          </div>
        </section>
        <!-- Framing -->
        <div>
          <div class="mb-1.5 text-[11px] font-medium text-zinc-300">Framing</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              class="col-span-2 rounded-md border px-2 py-1.5 text-[11px] font-medium transition"
              :class="optionButtonClass(props.overrides.fitMode === undefined)"
              @click="applyOverridePatch('fitMode', undefined)"
            >
              Default ({{ getFitModeLabel(props.globalEffects.fitMode) }})
            </button>
            <button
              v-for="fitOption in FIT_MODE_OPTIONS"
              :key="fitOption.id"
              type="button"
              class="rounded-md border px-2 py-1.5 text-[11px] font-medium transition"
              :class="optionButtonClass(props.overrides.fitMode === fitOption.id)"
              @click="applyOverridePatch('fitMode', fitOption.id)"
            >
              {{ fitOption.label }}
            </button>
          </div>
          <p v-if="effectiveFitMode === 'cover'" class="mt-1.5 text-[10px] text-zinc-500">
            Drag the photo in the preview to reframe the crop.
            <button v-if="cropAdjusted" class="ml-1 text-indigo-300" @click="emit('centerCrop')">Center crop</button>
          </p>
        </div>

        <!-- Ken Burns -->
        <div>
          <div class="mb-1.5 text-[11px] font-medium text-zinc-300">Ken Burns Motion</div>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="choice in TOGGLE_OVERRIDE_CHOICES"
              :key="choice.id"
              type="button"
              class="rounded-md border px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition"
              :class="optionButtonClass(resolveToggleChoice(props.overrides.kenBurns) === choice.id)"
              :title="choice.id === 'default' ? formatToggleDefaultLabel(props.globalEffects.kenBurns) : undefined"
              @click="applyOverridePatch('kenBurns', convertToggleChoiceToOverride(choice.id))"
            >
              {{ choice.id === 'default' ? formatToggleDefaultLabel(props.globalEffects.kenBurns) : choice.label }}
            </button>
          </div>
        </div>

        <!-- Color Look -->
        <div>
          <div class="mb-1.5 text-[11px] font-medium text-zinc-300">Color Look</div>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              class="col-span-3 rounded-md border px-2 py-1.5 text-[11px] font-medium transition"
              :class="optionButtonClass(props.overrides.colorLook === undefined)"
              @click="applyOverridePatch('colorLook', undefined)"
            >
              Default ({{ getColorLookLabel(props.globalEffects.colorLook) }})
            </button>
            <button
              v-for="lookOption in COLOR_LOOK_OPTIONS"
              :key="lookOption.id"
              type="button"
              class="rounded-md border px-1.5 py-1.5 text-[11px] font-medium transition"
              :class="optionButtonClass(props.overrides.colorLook === lookOption.id)"
              @click="applyOverridePatch('colorLook', lookOption.id as ColorLook)"
            >
              {{ lookOption.label }}
            </button>
          </div>
        </div>

        <!-- Vignette -->
        <div>
          <div class="mb-1.5 text-[11px] font-medium text-zinc-300">Vignette</div>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="choice in TOGGLE_OVERRIDE_CHOICES"
              :key="choice.id"
              type="button"
              class="rounded-md border px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition"
              :class="optionButtonClass(resolveToggleChoice(props.overrides.vignette) === choice.id)"
              :title="choice.id === 'default' ? formatToggleDefaultLabel(props.globalEffects.vignette) : undefined"
              @click="applyOverridePatch('vignette', convertToggleChoiceToOverride(choice.id))"
            >
              {{ choice.id === 'default' ? formatToggleDefaultLabel(props.globalEffects.vignette) : choice.label }}
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- Footer -->
    <div v-if="!titleCard" class="flex shrink-0 items-center justify-end border-t border-zinc-800/80 px-3 py-2">
      <button
        type="button"
        :disabled="!hasAnyOverride"
        class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-indigo-300 transition hover:bg-indigo-500/15 hover:text-indigo-100 disabled:pointer-events-none disabled:opacity-40"
        @click="emit('reset')"
      >
        <RotateCcw class="h-3 w-3" />
        Reset to defaults
      </button>
    </div>
  </div>
</template>
