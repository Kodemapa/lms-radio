import { type LiveClassroomState, type LiveQuestion, type WatermarkPayload } from '@obgyn/types';
import { useSyncExternalStore } from 'react';

/**
 * Shared state between the learner's classroom screen (LiveClassroomScreen, which polls the live
 * state) and the Class Activities panel drawn inside Zoom's meeting screen
 * (ClassActivitiesSurface: a separate React root in the same JS runtime). Everything the learner
 * types or picks lives here (or in LiveQuizPanel's draft map), so it survives switching tabs,
 * collapsing the panel and the panel being re-created.
 */
export type ClassActivitiesTab = 'qa' | 'quiz';

export interface ClassActivitiesSnapshot {
  liveClassId: string | null;
  classTitle: string;
  state: LiveClassroomState | null;
  watermark: WatermarkPayload | null;
  /** Panel open (split screen) or collapsed (meeting full screen). */
  open: boolean;
  tab: ClassActivitiesTab;
  /** Unsent Q&A text. */
  draft: string;
  /** The quiz paper open in the Quiz tab. */
  quizLaunchId: string | null;
}

const initial: ClassActivitiesSnapshot = {
  liveClassId: null,
  classTitle: '',
  state: null,
  watermark: null,
  open: false,
  tab: 'qa',
  draft: '',
  quizLaunchId: null,
};

let snapshot: ClassActivitiesSnapshot = initial;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): ClassActivitiesSnapshot {
  return snapshot;
}

export function updateClassActivities(patch: Partial<ClassActivitiesSnapshot>): void {
  let changed = false;
  for (const key of Object.keys(patch) as (keyof ClassActivitiesSnapshot)[]) {
    if (snapshot[key] !== patch[key]) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}

/** A different class (or none): start clean. Same class keeps drafts and the open quiz. */
export function resetClassActivities(liveClassId: string | null): void {
  if (snapshot.liveClassId === liveClassId) return;
  snapshot = { ...initial, liveClassId };
  listeners.forEach((l) => l());
}

export function getClassActivities(): ClassActivitiesSnapshot {
  return snapshot;
}

export function useClassActivities(): ClassActivitiesSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// ---- Notification dot -------------------------------------------------------------------------

/** What counts as new in the Q&A: others' posts and any answer (not the learner's own question). */
export function qaSignature(questions: readonly LiveQuestion[]): string {
  return questions
    .filter((q) => !q.mine || q.answer)
    .map((q) => `${q.id}:${q.answeredAt ?? ''}`)
    .join('|');
}

export interface BadgeInput {
  open: boolean;
  tab: ClassActivitiesTab;
  qaSignature: string;
  /** The running quiz the learner hasn't submitted, if any. */
  activeQuizId: string | null;
  /** Q&A as last seen (null: not baselined yet, i.e. just joined). */
  seenQa: string | null;
  seenQuiz: string | null;
}

/**
 * The dot on the Class Activities button: something new in the Q&A, or a quiz the learner hasn't
 * looked at. Looking at a tab (panel open on it) marks it seen; on joining, what's already there
 * isn't new.
 */
export function classActivitiesBadge(input: BadgeInput): { badge: boolean; seenQa: string; seenQuiz: string | null } {
  let seenQa = input.seenQa ?? input.qaSignature;
  let seenQuiz = input.seenQuiz;
  if (input.open && input.tab === 'qa') seenQa = input.qaSignature;
  if (input.open && input.tab === 'quiz') seenQuiz = input.activeQuizId;
  const newQa = input.qaSignature !== seenQa;
  const newQuiz = !!input.activeQuizId && input.activeQuizId !== seenQuiz;
  return { badge: !input.open && (newQa || newQuiz), seenQa, seenQuiz };
}
