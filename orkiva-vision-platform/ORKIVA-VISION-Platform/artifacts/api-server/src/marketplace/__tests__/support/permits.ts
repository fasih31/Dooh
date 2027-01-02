import { governanceStore } from "../../../governance/store";

/** A permit its own country's office accepted, for tests about something else. */
export const acceptPermit = (screenId: string) =>
  governanceStore().reviewPermit(screenId, { permitReview: "accepted", permitReviewedAt: new Date().toISOString(), permitReviewedBy: "usr-office", permitReviewNote: null });
