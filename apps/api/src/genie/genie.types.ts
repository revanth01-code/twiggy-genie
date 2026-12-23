export type GenieApprovalStage = "NONE" | "NORMAL" | "HIGH_VALUE_FINAL";

export interface GeniePendingPreview {
  stage: GenieApprovalStage;
  confirmationId: string;
  challengeId: string | null;
  cartVersion: number;
  profileVersion: number;
  previewExpiresAt: string;
  previewHash: string;
  orderSnapshot: Record<string, unknown>;
}

export interface GenieSseEvent {
  event: string;
  id: string;
  data: Record<string, unknown>;
}
