export type ParticipantVerifyResponse = {
  performanceId: string;
  token: string;
  released: boolean;
  status: "Pending" | "In Progress" | "Evaluated";
};

export type ParticipantSummaryResponse = {
  event: { id: string; title: string; date: string };
  performance: {
    id: string;
    name: string;
    classification: string | null;
    released: boolean;
    videoUrl: string | null;
    videoStartTs: number | null;
  };
  categories: Array<{
    categoryId: string;
    categoryName: string;
    color: string;
    weight: number;
    weightDisplay: string;
    blockId: string | null;
    judgeId: string | null;
    judgeDisplayName: string | null;
    score: number | null;
    weighted: number | null;
  }>;
  blocks?: Record<string, number>;
  total: number;
  computedAt: string;
};

export type ParticipantTimelineResponse = {
  timeline: {
    startedAt: string | null;
    durationMs: number | null;
    videoUrl: string | null;
    videoStartTs: number | null;
  };
  judges: Array<{
    judgeId: string;
    judgeDisplayName: string | null;
    color: string;
    audio: { audioUrl: string | null; offsetMs: number; durationSec: number | null };
    samples: Array<{ t: number; v: number }>;
  }>;
};
