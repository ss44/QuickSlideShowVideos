<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TopBar from './components/TopBar.vue'
import PreviewStage from './components/PreviewStage.vue'
import SettingsSidebar from './components/SettingsSidebar.vue'
import MobileSettingsBar from './components/MobileSettingsBar.vue'
import MobileSettingsDrawer from './components/MobileSettingsDrawer.vue'
import Filmstrip from './components/Filmstrip.vue'
import ExportModal from './components/ExportModal.vue'
import ProjectsModal from './components/ProjectsModal.vue'
import WelcomeModal from './components/WelcomeModal.vue'
import { useExportPreparation } from './composables/useExportPreparation'
import { useSlideshow } from './composables/useSlideshow'
import { usePwaInstall } from './composables/usePwaInstall'
import { useProjectLibrary } from './composables/useProjectLibrary'
import { useFirstVisitWelcome } from './composables/useFirstVisitWelcome'
import { exportPhotoArchive } from './engine/photoArchive'
import { exportSlideshowVideo, probeExportSupport } from './engine/exporter'
import type { SettingsSectionId } from './config/settingsSections'
import type { ExportProgress } from './types/slideshow'

const {
  slides,
  currentTime,
  isPlaying,
  isMuted,
  rejectedFilesNotice,
  timing,
  selectedTransitions,
  transitionOrder,
  effects,
  music,
  output,
  duplicateDetection,
  timeline,
  estimatedSizeMB,
  activeSlideIndex,
  duplicateAnalysis,
  qualityAnalysis,
  addFiles,
  rememberEdit,
  updateSlideHold,
  updateSlideText,
  addTitleCard,
  sortingDates,
  canUndo,
  canRedo,
  undo,
  redo,
  dismissRejectedFilesNotice,
  removeSlide,
  removeDuplicateSlides,
  rotateSlide,
  setSlideCropPosition,
  resetSlideCropPosition,
  setSlideEffectOverrides,
  clearSlideEffectOverrides,
  reorderSlides,
  sortSlides,
  clearAllSlides,
  toggleTransition,
  selectAllTransitions,
  loadMusicFile,
  loadMusicUrl,
  clearMusic,
  setResolutionPreset,
  jumpToSlide,
  captureProjectSnapshot,
  restoreProject,
} = useSlideshow({
  current: (): { id: string | null; name: string } => ({ id: activeProjectId.value, name: activeProjectName.value }),
  restore: identity => {
    activeProjectId.value = identity.id
    activeProjectName.value = identity.name
  },
})

const {
  canOfferInstall,
  isInstalling,
  isIosInstructionsOpen,
  promptInstall,
  closeIosInstructions,
} = usePwaInstall()

const { isWelcomeOpen, dismissWelcome } = useFirstVisitWelcome()

const previewStageRef = ref<InstanceType<typeof PreviewStage> | null>(null)
const isExportModalOpen = ref(false)
const exportProgress = ref<ExportProgress | null>(null)
const activeMobileSettingsSection = ref<SettingsSectionId | null>(null)
let activeExportAbortController: AbortController | null = null

const preparation = useExportPreparation(() => ({
  slides: slides.value, timeline: timeline.value, effects, output,
}), isPlaying)
watch(() => output.format, format => {
  if (format === 'zip') preparation.finish()
})
const { enabled: preparationEnabled, status: preparationStatus } = preparation

function toggleMobileSettingsSection(sectionId: SettingsSectionId) {
  activeMobileSettingsSection.value =
    activeMobileSettingsSection.value === sectionId ? null : sectionId
}

function closeMobileSettingsDrawer() {
  activeMobileSettingsSection.value = null
}

const {
  isStorageSupported,
  savedProjects,
  activeProjectId,
  activeProjectName,
  hasUnsavedChanges,
  isProjectsModalOpen,
  isLoadingList,
  isSaving,
  isOpeningProjectId,
  saveProgress,
  storageError,
  justSavedFeedback,
  storageQuota,
  openProjectsModal,
  closeProjectsModal,
  saveCurrentProject,
  quickSaveProject,
  openSavedProject,
  renameSavedProject,
  deleteSavedProject,
  recoveryDrafts,
  draftError,
  detachActiveProject,
  suggestProjectName,
} = useProjectLibrary({
  slides,
  timing,
  selectedTransitions,
  transitionOrder,
  effects,
  music,
  output,
  duplicateDetection,
  captureProjectSnapshot,
  restoreProject,
  onBeforeProjectRestore: () => {
    previewStageRef.value?.clearBitmapCache()
  },
})

function discardDraft(id: string) {
  if (window.confirm('Discard this recovery draft?')) void deleteSavedProject(id)
}

function triggerBrowserDownload(blobUrl: string, fileName: string) {
  const downloadAnchor = document.createElement('a')
  downloadAnchor.href = blobUrl
  downloadAnchor.download = fileName
  document.body.appendChild(downloadAnchor)
  downloadAnchor.click()
  document.body.removeChild(downloadAnchor)
}

function revokePreviousExportBlobUrl() {
  if (exportProgress.value?.blobUrl) {
    URL.revokeObjectURL(exportProgress.value.blobUrl)
  }
}

const exportSupport = ref<{ video: boolean; audio: boolean; alternative?: 'mp4' | 'webm' } | null>(null)
watch(() => [output.format, output.width, output.height, output.fps, output.quality, music.audioBuffer, slides.value.length > 0], async (_, __, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  exportSupport.value = null
  if (output.format === 'zip' || !slides.value.length) return
  const settings = { ...output }
  const withMusic = Boolean(music.audioBuffer)
  const support = await probeExportSupport(settings, withMusic)
  if (!current) return
  if (support.video && support.audio) {
    exportSupport.value = support
    return
  }
  const alternative = settings.format === 'mp4' ? 'webm' : 'mp4'
  const other = await probeExportSupport({ ...settings, format: alternative }, withMusic)
  if (current) exportSupport.value = { ...support, alternative: other.video && other.audio ? alternative : undefined }
}, { immediate: true })

async function startExport(withoutMusic = false) {
  if (slides.value.length === 0 || activeExportAbortController) return
  if (output.format !== 'zip' && (!exportSupport.value?.video || (!withoutMusic && !exportSupport.value.audio))) return

  // Pause live preview playback before starting offline WebCodecs render
  isPlaying.value = false
  revokePreviousExportBlobUrl()

  activeExportAbortController = new AbortController()
  isExportModalOpen.value = true
  const exportStartTimeMs = performance.now()

  try {
    const onProgress = (update: ExportProgress) => { exportProgress.value = update }
    const signal = activeExportAbortController.signal
    const exportResult = output.format === 'zip'
      ? await exportPhotoArchive(slides.value.filter(slide => !slide.titleCard).map(slide => slide.file), signal, onProgress)
      : await exportSlideshowVideo({
          slides: slides.value,
          timeline: timeline.value,
          effects: { ...effects },
          music: { ...music, audioBuffer: withoutMusic ? null : music.audioBuffer },
          output: { ...output },
          signal,
          acquirePreparedVideo: preparation.acquire(signal, onProgress),
          onProgress,
        })

    const blobUrl = URL.createObjectURL(exportResult.blob)
    exportProgress.value = {
      phase: 'done',
      currentFrame: exportProgress.value?.totalFrames ?? 0,
      totalFrames: exportProgress.value?.totalFrames ?? 0,
      percent: 100,
      elapsedMs: performance.now() - exportStartTimeMs,
      estimatedRemainingMs: 0,
      message: 'Export complete!',
      blobUrl,
      fileName: exportResult.fileName,
      fileSizeBytes: exportResult.blob.size,
    }
    triggerBrowserDownload(blobUrl, exportResult.fileName)
  } catch (err) {
    const isCancelled = err instanceof DOMException && err.name === 'AbortError'
    exportProgress.value = {
      phase: isCancelled ? 'cancelled' : 'error',
      currentFrame: 0,
      totalFrames: 0,
      percent: 0,
      elapsedMs: performance.now() - exportStartTimeMs,
      estimatedRemainingMs: null,
      message: isCancelled
        ? 'Export was cancelled.'
        : err instanceof Error
          ? err.message
          : 'An unexpected error occurred during export.',
    }
  } finally {
    preparation.finish()
    activeExportAbortController = null
  }
}

function cancelExport() {
  activeExportAbortController?.abort()
}

function closeExportModal() {
  isExportModalOpen.value = false
}

function downloadExportAgain() {
  if (exportProgress.value?.blobUrl && exportProgress.value?.fileName) {
    triggerBrowserDownload(exportProgress.value.blobUrl, exportProgress.value.fileName)
  }
}

function onGlobalKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented || isWelcomeOpen.value || isExportModalOpen.value) return

  const isSaveShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's'
  if (isSaveShortcut && !isProjectsModalOpen.value) {
    if (slides.value.length > 0) {
      event.preventDefault()
      void quickSaveProject()
    }
    return
  }

  if (event.code === 'Escape') {
    if (isProjectsModalOpen.value) {
      closeProjectsModal()
      return
    }
    if (activeMobileSettingsSection.value !== null) {
      closeMobileSettingsDrawer()
      return
    }
  }

  if (activeMobileSettingsSection.value !== null || isProjectsModalOpen.value) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('input, textarea, select') || (target instanceof HTMLElement && target.isContentEditable)) return
  if ((event.metaKey || event.ctrlKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
    event.preventDefault()
    if (event.shiftKey || event.key.toLowerCase() === 'y') redo()
    else undo()
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey || target?.closest('button, a, summary, [role="button"], [role="dialog"]')) return
  if (slides.value.length === 0) return

  if (event.code === 'Space') {
    event.preventDefault()
    isPlaying.value = !isPlaying.value
  } else if (event.code === 'ArrowRight') {
    event.preventDefault()
    jumpToSlide(Math.min(slides.value.length - 1, activeSlideIndex.value + 1))
  } else if (event.code === 'ArrowLeft') {
    event.preventDefault()
    jumpToSlide(Math.max(0, activeSlideIndex.value - 1))
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeyDown)
})

onBeforeUnmount(() => {
  activeExportAbortController?.abort()
  window.removeEventListener('keydown', onGlobalKeyDown)
  revokePreviousExportBlobUrl()
})
</script>

<template>
  <div class="flex h-dvh w-full flex-col overflow-hidden bg-zinc-950 text-zinc-100">
    <TopBar
      :slide-count="slides.length"
      :total-duration="timeline.totalDuration"
      :estimated-size-m-b="estimatedSizeMB"
      :output="output"
      :can-export="output.format === 'zip' ? slides.some(slide => !slide.titleCard) : Boolean(slides.length && exportSupport?.video && exportSupport.audio)"
      :beat-snapped="timeline.beatSnapped"
      :can-offer-install="canOfferInstall"
      :is-installing="isInstalling"
      :is-ios-instructions-open="isIosInstructionsOpen"
      :active-project-name="activeProjectName"
      :has-unsaved-changes="hasUnsavedChanges"
      :saved-project-count="savedProjects.length"
      :is-saving-project="isSaving"
      :just-saved-feedback="justSavedFeedback"
      @export="startExport()"
      @install="promptInstall"
      @close-ios-instructions="closeIosInstructions"
      @save-project="quickSaveProject"
      @open-projects="openProjectsModal"
    />

    <div v-if="!slides.length && recoveryDrafts.length" class="max-h-32 overflow-auto border-b border-zinc-800 px-4 py-2 text-xs">
      <div v-for="draft in recoveryDrafts" :key="draft.id" class="flex items-center gap-3 py-1">
        <img v-if="draft.coverThumbnailUrl" :src="draft.coverThumbnailUrl" alt="" class="h-9 w-12 rounded object-cover" />
        <span>{{ draft.name }} · {{ draft.slideCount }} slides · {{ new Date(draft.updatedAt).toLocaleString() }}</span>
        <button class="text-indigo-300" :disabled="!!isOpeningProjectId" @click="openSavedProject(draft.id)">Resume draft</button>
        <button class="text-zinc-400" @click="discardDraft(draft.id)">Discard</button>
      </div>
    </div>
    <p v-if="storageError && !isProjectsModalOpen" role="status" class="px-4 text-xs text-amber-300">{{ storageError }}</p>
    <p v-if="draftError" role="status" class="px-4 text-xs text-amber-300">Recovery draft · {{ draftError }}</p>
    <div v-if="slides.length && exportSupport && (!exportSupport.video || !exportSupport.audio)" role="status" class="flex flex-wrap items-center gap-3 bg-amber-950 px-4 py-2 text-xs">
      <span>{{ !exportSupport.video ? 'Video encoding is unavailable at these output settings.' : 'This device cannot include your soundtrack in this format.' }}</span>
      <button v-if="exportSupport.alternative" class="underline" @click="output.format = exportSupport.alternative">Use {{ exportSupport.alternative.toUpperCase() }}</button>
      <button v-if="exportSupport.video && !exportSupport.audio" class="underline" @click="startExport(true)">Export without music</button>
    </div>
    <div v-if="slides.length && preparation.supported && output.format !== 'zip'" class="flex flex-wrap items-center gap-x-3 border-b border-zinc-800 px-4 py-1.5 text-xs">
      <label class="inline-flex cursor-pointer items-center gap-2">
        <input type="checkbox" class="accent-indigo-500" :checked="preparationEnabled" @change="preparation.toggle()" />
        Prepare export while idle
      </label>
      <span class="text-zinc-400">{{ preparationStatus }}</span>
    </div>

    <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      <!-- Left/Center Workspace: Preview + Filmstrip -->
      <main class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <PreviewStage
          ref="previewStageRef"
          :slides="slides"
          :timeline="timeline"
          :effects="effects"
          :music="music"
          :output="output"
          :current-time="currentTime"
          :is-playing="isPlaying"
          :is-muted="isMuted"
          :active-slide-index="activeSlideIndex"
          :quality-analysis="qualityAnalysis"
          :saved-projects="savedProjects"
          :opening-project-id="isOpeningProjectId"
          :rejected-files-notice="rejectedFilesNotice"
          @update:current-time="currentTime = $event"
          @update:is-playing="isPlaying = $event"
          @update:is-muted="isMuted = $event"
          @crop-start="rememberEdit"
          @update-slide-text="updateSlideText"
          @update-slide-hold="updateSlideHold"
          @update-slide-crop="setSlideCropPosition"
          @reset-slide-crop="resetSlideCropPosition"
          @update-slide-effect-overrides="setSlideEffectOverrides"
          @reset-slide-effect-overrides="clearSlideEffectOverrides"
          @add-files="addFiles"
          @dismiss-rejected-files-notice="dismissRejectedFilesNotice"
          @open-saved-project="openSavedProject"
          @open-projects-modal="openProjectsModal"
        />

        <Filmstrip
          :slides="slides"
          :timeline="timeline"
          :active-slide-index="activeSlideIndex"
          :duplicate-analysis="duplicateAnalysis"
          :quality-analysis="qualityAnalysis"
          :output="output"
          @add-more="previewStageRef?.openFilePicker()"
          @remove-duplicates="removeDuplicateSlides"
          @jump-to="jumpToSlide"
          @remove="removeSlide"
          @rotate="rotateSlide"
          @reorder="reorderSlides"
          @sort="sortSlides"
          :can-undo="canUndo" :can-redo="canRedo" :sorting-dates="sortingDates"
          @arrange="isPlaying = false"
          @undo="undo"
          @redo="redo"
          @add-title="addTitleCard"
          @clear-all="clearAllSlides(); detachActiveProject()"
        />
      </main>

      <!-- Desktop Right Sidebar: Collapsible Controls -->
      <SettingsSidebar
        :timing="timing"
        :selected-transitions="selectedTransitions"
        :transition-order="transitionOrder"
        :effects="effects"
        :music="music"
        :output="output"
        :duplicate-detection="duplicateDetection"
        :removable-duplicate-count="duplicateAnalysis.removableCount"
        :slide-count="slides.length"
        :total-duration="timeline.totalDuration"
        @toggle-transition="toggleTransition"
        @select-all-transitions="selectAllTransitions"
        @update:transition-order="transitionOrder = $event"
        @load-music-file="loadMusicFile"
        @load-music-url="loadMusicUrl"
        @clear-music="clearMusic"
        @set-resolution-preset="setResolutionPreset"
      />

      <!-- Mobile Slide-Out Settings Drawer (slides in from the right above the bottom tab bar) -->
      <MobileSettingsDrawer
        :active-section="activeMobileSettingsSection"
        :timing="timing"
        :selected-transitions="selectedTransitions"
        :transition-order="transitionOrder"
        :effects="effects"
        :music="music"
        :output="output"
        :duplicate-detection="duplicateDetection"
        :removable-duplicate-count="duplicateAnalysis.removableCount"
        @close="closeMobileSettingsDrawer"
        @toggle-transition="toggleTransition"
        @select-all-transitions="selectAllTransitions"
        @update:transition-order="transitionOrder = $event"
        @load-music-file="loadMusicFile"
        @load-music-url="loadMusicUrl"
        @clear-music="clearMusic"
        @set-resolution-preset="setResolutionPreset"
      />
    </div>

    <!-- Mobile Fixed Bottom Settings Tab Bar -->
    <MobileSettingsBar
      :active-section="activeMobileSettingsSection"
      :selected-transition-count="selectedTransitions.length"
      :has-music-loaded="Boolean(music.audioBuffer)"
      :duplicate-finder-enabled="duplicateDetection.enabled"
      :removable-duplicate-count="duplicateAnalysis.removableCount"
      @toggle-section="toggleMobileSettingsSection"
    />

    <ExportModal
      :open="isExportModalOpen"
      :progress="exportProgress"
      :output="output"
      :slide-count="output.format === 'zip' ? slides.filter(slide => !slide.titleCard).length : slides.length"
      :total-duration="timeline.totalDuration"
      @cancel="cancelExport"
      @close="closeExportModal"
      @download-again="downloadExportAgain"
    />

    <ProjectsModal
      :open="isProjectsModalOpen"
      :is-storage-supported="isStorageSupported"
      :saved-projects="savedProjects"
      :active-project-id="activeProjectId"
      :active-project-name="activeProjectName"
      :suggested-project-name="suggestProjectName()"
      :has-unsaved-changes="hasUnsavedChanges"
      :slide-count="slides.length"
      :total-duration="timeline.totalDuration"
      :is-loading-list="isLoadingList"
      :is-saving="isSaving"
      :is-opening-project-id="isOpeningProjectId"
      :save-progress="saveProgress"
      :storage-error="storageError"
      :just-saved-feedback="justSavedFeedback"
      :storage-quota="storageQuota"
      @close="closeProjectsModal"
      @save="saveCurrentProject"
      @open-project="openSavedProject"
      @rename-project="({ projectId, name }) => renameSavedProject(projectId, name)"
      @delete-project="deleteSavedProject"
    />

    <WelcomeModal :open="isWelcomeOpen" @get-started="dismissWelcome" />
  </div>
</template>
