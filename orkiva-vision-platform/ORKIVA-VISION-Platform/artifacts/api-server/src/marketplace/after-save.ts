import { logger } from "../lib/logger";

/**
 * Work that follows a saved money action: the log line, the email, the workflows. The money has moved by then,
 * so a failure here is written to the server's log and never reported as if the action itself had failed. A person
 * told "it failed" presses again.
 */
export async function afterSave(what: string, work: () => Promise<unknown>): Promise<void> {
  try { await work(); }
  catch (error) { logger.error({ err: error, event: "after_save.failed", what }, "A step after a saved action failed; the action itself stands"); }
}
