import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import type {
  ProjectSaveProgress,
  ProjectSavePayload,
  ProjectStorageRepository,
  RestoredProjectData,
  SavedProjectRecord,
  SavedProjectSummary,
  StorageQuotaInfo,
} from '../types/project'
import type {
  DuplicateDetectionConfig,
  MusicConfig,
  OutputConfig,
  SlideImage,
  SmartEffectsConfig,
  TimingConfig,
  TransitionOrderMode,
  TransitionType,
} from '../types/slideshow'
import { projectStorageRepository } from '../engine/projectStorage'
import { serializeSlideEffectOverrides } from '../engine/slideEffects'

const SAVED_BADGE_RESET_DELAY_MS = 2600

export interface ProjectLibraryBindings {
  slides: Ref<SlideImage[]>
  timing: TimingConfig
  selectedTransitions: Ref<TransitionType[]>
  transitionOrder: Ref<TransitionOrderMode>
  effects: SmartEffectsConfig
  music: MusicConfig
  output: OutputConfig
  duplicateDetection: DuplicateDetectionConfig
  captureProjectSnapshot: (
    name: string,
    projectId?: string,
  ) => ProjectSavePayload
  restoreProject: (restored: RestoredProjectData) => Promise<void>
  onBeforeProjectRestore?: () => void
  repository?: ProjectStorageRepository
}

function createDefaultProjectName(): string {
  const formattedDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(new Date())
  return `Slideshow – ${formattedDate}`
}

export function useProjectLibrary(bindings: ProjectLibraryBindings) {
  const repository = bindings.repository ?? projectStorageRepository

  const isStorageSupported = ref(repository.isSupported())
  const recoveryDrafts = ref<SavedProjectSummary[]>([])
  const draftError = ref('')
  let draftId = newDraftId()
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  let draftQueue = Promise.resolve()
  let revision = 0
  let draftPending = false

  function newDraftId() {
    return 'draft-' + (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2))
  }

  // Serialize draft manifests and media cleanup so a slower write cannot replace a newer edit.
  function queueDraft(operation: () => Promise<unknown>) {
    draftQueue = draftQueue.then(async () => {
      await operation()
      draftError.value = ''
    }).catch(error => {
      draftError.value = error instanceof Error ? error.message : 'Could not save recovery draft.'
    })
    return draftQueue
  }

  function flushDraft() {
    clearTimeout(draftTimer)
    if (!draftPending || !isStorageSupported.value) return
    draftPending = false
    const id = draftId
    if (!bindings.slides.value.length) {
      void queueDraft(async () => {
        await repository.deleteProject(id)
        const removed = recoveryDrafts.value.filter(draft => draft.id === id)
        revokeCoverThumbnailUrls(removed)
        recoveryDrafts.value = recoveryDrafts.value.filter(draft => draft.id !== id)
      })
      return
    }
    const payload = bindings.captureProjectSnapshot(activeProjectName.value || 'Untitled slideshow', id)
    payload.isDraft = true
    payload.sourceProjectId = activeProjectId.value ?? undefined
    void queueDraft(() => repository.saveProject(payload))
  }

  function scheduleDraft() {
    revision++
    draftPending = true
    clearTimeout(draftTimer)
    draftTimer = setTimeout(flushDraft, 450)
  }

  function flushOnHide() {
    if (document.hidden) flushDraft()
  }

  const savedProjects = ref<SavedProjectSummary[]>([])
  const activeProjectId = ref<string | null>(null)
  const activeProjectName = ref<string>('')
  const hasUnsavedChanges = ref(false)
  const isProjectsModalOpen = ref(false)
  const isLoadingList = ref(false)
  const isSaving = ref(false)
  const isOpeningProjectId = ref<string | null>(null)
  const saveProgress = ref<ProjectSaveProgress | null>(null)
  const storageError = ref<string | null>(null)
  const justSavedFeedback = ref(false)
  const storageQuota = ref<StorageQuotaInfo>({
    projectsTotalBytes: 0,
    browserUsedBytes: null,
    browserQuotaBytes: null,
  })

  let suppressDirtyTracking = false
  let savedFeedbackTimeoutId: ReturnType<typeof setTimeout> | null = null

  function revokeCoverThumbnailUrls(summaries: SavedProjectSummary[]) {
    for (const summary of summaries) {
      if (summary.coverThumbnailUrl) {
        URL.revokeObjectURL(summary.coverThumbnailUrl)
      }
    }
  }

  function toProjectSummaries(records: SavedProjectRecord[]): SavedProjectSummary[] {
    return records.map((record) => ({
      id: record.id,
      name: record.name,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      slideCount: record.slideCount,
      totalDurationSeconds: record.totalDurationSeconds,
      totalMediaBytes: record.totalMediaBytes,
      hasMusic: record.hasMusic,
      musicName: record.musicName,
      coverThumbnailUrl: record.coverThumbnailBlob
        ? URL.createObjectURL(record.coverThumbnailBlob)
        : null,
    }))
  }

  function triggerSavedFeedback() {
    if (savedFeedbackTimeoutId !== null) {
      clearTimeout(savedFeedbackTimeoutId)
    }
    justSavedFeedback.value = true
    savedFeedbackTimeoutId = setTimeout(() => {
      justSavedFeedback.value = false
      savedFeedbackTimeoutId = null
    }, SAVED_BADGE_RESET_DELAY_MS)
  }

  async function refreshProjectList() {
    if (!isStorageSupported.value) return
    isLoadingList.value = true
    storageError.value = null
    try {
      const records = await repository.listProjectRecords()
      const previousSummaries = savedProjects.value
      revokeCoverThumbnailUrls(recoveryDrafts.value)
      recoveryDrafts.value = toProjectSummaries(records.filter(record => record.isDraft))
      savedProjects.value = toProjectSummaries(records.filter(record => !record.isDraft))
      revokeCoverThumbnailUrls(previousSummaries)
      storageQuota.value = await repository.getStorageEstimate(records)
    } catch (err) {
      storageError.value =
        err instanceof Error ? err.message : 'Could not load saved projects from local storage.'
    } finally {
      isLoadingList.value = false
    }
  }

  function openProjectsModal() {
    storageError.value = null
    isProjectsModalOpen.value = true
    void refreshProjectList()
  }

  function closeProjectsModal() {
    if (isSaving.value || isOpeningProjectId.value !== null) return
    isProjectsModalOpen.value = false
    storageError.value = null
  }

  async function saveCurrentProject(options: { name: string; saveAsNew?: boolean }): Promise<boolean> {
    if (bindings.slides.value.length === 0) {
      storageError.value = 'Add at least one photo before saving a project.'
      return false
    }

    isSaving.value = true
    storageError.value = null
    saveProgress.value = {
      completedAssets: 0,
      totalAssets: 0,
      message: 'Preparing project…',
    }

    try {
      const savedRevision = revision
      const targetProjectId = options.saveAsNew ? undefined : activeProjectId.value ?? undefined
      const payload = bindings.captureProjectSnapshot(options.name, targetProjectId)
      const savedRecord = await repository.saveProject(payload, (progress) => {
        saveProgress.value = progress
      })

      activeProjectId.value = savedRecord.id
      activeProjectName.value = savedRecord.name
      hasUnsavedChanges.value = savedRevision !== revision
      if (!hasUnsavedChanges.value) {
        clearTimeout(draftTimer)
        draftPending = false
        const savedDraftId = draftId
        await queueDraft(() => repository.deleteProject(savedDraftId))
      } else {
        scheduleDraft()
      }
      triggerSavedFeedback()
      await refreshProjectList()
      return true
    } catch (err) {
      storageError.value =
        err instanceof Error ? err.message : 'Failed to save project locally.'
      return false
    } finally {
      isSaving.value = false
      saveProgress.value = null
    }
  }

  async function quickSaveProject() {
    if (bindings.slides.value.length === 0 || isSaving.value) return

    if (activeProjectId.value && activeProjectName.value) {
      const succeeded = await saveCurrentProject({
        name: activeProjectName.value,
        saveAsNew: false,
      })
      if (!succeeded) {
        isProjectsModalOpen.value = true
      }
      return
    }

    openProjectsModal()
  }

  async function openSavedProject(projectId: string): Promise<boolean> {
    if (isOpeningProjectId.value !== null || isSaving.value) return false
    isOpeningProjectId.value = projectId
    storageError.value = null

    try {
      flushDraft()
      await draftQueue
      const restored = await repository.loadProject(projectId)
      suppressDirtyTracking = true
      try {
        bindings.onBeforeProjectRestore?.()
        await bindings.restoreProject(restored)
        draftId = restored.isDraft ? restored.id : newDraftId()
        const source = savedProjects.value.find(project => project.id === restored.sourceProjectId)
        activeProjectId.value = restored.isDraft ? source?.id ?? null : restored.id
        activeProjectName.value = restored.isDraft ? source?.name ?? '' : restored.name
        hasUnsavedChanges.value = Boolean(restored.isDraft)
      } finally {
        // Keep suppression through the microtask flush triggered by reactive updates during restore
        queueMicrotask(() => {
          suppressDirtyTracking = false
        })
      }
      isProjectsModalOpen.value = false
      return true
    } catch (err) {
      storageError.value =
        err instanceof Error ? err.message : 'Could not open this saved project.'
      return false
    } finally {
      isOpeningProjectId.value = null
    }
  }

  async function renameSavedProject(projectId: string, newName: string): Promise<boolean> {
    storageError.value = null
    try {
      const updatedRecord = await repository.renameProject(projectId, newName)
      if (activeProjectId.value === projectId) {
        activeProjectName.value = updatedRecord.name
      }
      await refreshProjectList()
      return true
    } catch (err) {
      storageError.value =
        err instanceof Error ? err.message : 'Could not rename project.'
      return false
    }
  }

  async function deleteSavedProject(projectId: string): Promise<boolean> {
    storageError.value = null
    try {
      await repository.deleteProject(projectId)
      if (activeProjectId.value === projectId) {
        activeProjectId.value = null
        activeProjectName.value = ''
        hasUnsavedChanges.value = bindings.slides.value.length > 0
      }
      await refreshProjectList()
      return true
    } catch (err) {
      storageError.value =
        err instanceof Error ? err.message : 'Could not delete saved project.'
      return false
    }
  }

  function detachActiveProject() {
    activeProjectId.value = null
    activeProjectName.value = ''
    hasUnsavedChanges.value = false
    storageError.value = null
  }

  function suggestProjectName(): string {
    if (activeProjectName.value.trim()) return activeProjectName.value
    return createDefaultProjectName()
  }

  // Watch meaningful project state changes to track unsaved edits without deep-watching File/AudioBuffer internals
  watch(
    () => [
      bindings.slides.value
        .map(
          (slide) =>
            `${JSON.stringify([slide.id, slide.caption, slide.holdSeconds])}:${slide.rotation}:${slide.cropPosition.offsetX.toFixed(4)}:${slide.cropPosition.offsetY.toFixed(4)}:${serializeSlideEffectOverrides(slide.effectOverrides)}`,
        )
        .join(','),
      bindings.timing.slideDuration,
      bindings.timing.transitionDuration,
      bindings.timing.matchMusicLength,
      bindings.selectedTransitions.value.join(','),
      bindings.transitionOrder.value,
      bindings.effects.kenBurns,
      bindings.effects.kenBurnsIntensity,
      bindings.effects.fitMode,
      bindings.effects.beatSync,
      bindings.effects.colorLook,
      bindings.effects.autoParallax,
      bindings.effects.vignette,
      bindings.music.audioBuffer,
      bindings.music.sourceType,
      bindings.music.name,
      bindings.music.url,
      bindings.music.loop,
      bindings.music.fadeIn,
      bindings.music.fadeOut,
      bindings.music.startOffset,
      bindings.music.volume,
      bindings.output.format,
      bindings.output.presetId,
      bindings.output.width,
      bindings.output.height,
      bindings.output.fps,
      bindings.output.quality,
      bindings.duplicateDetection.enabled,
      bindings.duplicateDetection.similarityThresholdPercent,
    ],
    () => {
      if (suppressDirtyTracking) return
      scheduleDraft()
      if (bindings.slides.value.length === 0) {
        if (!activeProjectId.value) {
          hasUnsavedChanges.value = false
        } else {
          hasUnsavedChanges.value = true
        }
        return
      }
      hasUnsavedChanges.value = true
    },
  )

  watch(() => bindings.slides.value[0]?.thumbnailUrl, url => {
    if (url && hasUnsavedChanges.value && !suppressDirtyTracking) scheduleDraft()
  })
  onMounted(() => {
    document.addEventListener('visibilitychange', flushOnHide)
    window.addEventListener('pagehide', flushDraft)
    void refreshProjectList()
  })

  onBeforeUnmount(() => {
    flushDraft()
    document.removeEventListener('visibilitychange', flushOnHide)
    window.removeEventListener('pagehide', flushDraft)
    revokeCoverThumbnailUrls(recoveryDrafts.value)
    if (savedFeedbackTimeoutId !== null) {
      clearTimeout(savedFeedbackTimeoutId)
    }
    revokeCoverThumbnailUrls(savedProjects.value)
  })

  return {
    isStorageSupported,
    recoveryDrafts,
    draftError,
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
    refreshProjectList,
    openProjectsModal,
    closeProjectsModal,
    saveCurrentProject,
    quickSaveProject,
    openSavedProject,
    renameSavedProject,
    deleteSavedProject,
    detachActiveProject,
    suggestProjectName,
  }
}
