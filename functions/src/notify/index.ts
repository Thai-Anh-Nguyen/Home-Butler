/**
 * The only module that talks to FCM or Zalo (architecture §5).
 *
 * Stub: logs only. Push (PLAN step 6) and Zalo (step 9) plug in here, and
 * nothing that calls `notify` has to change.
 */
import { logger } from "firebase-functions/v2";

export interface Notice {
  houseId: string;
  /** Members to push to. Empty = nobody individually. */
  to: string[];
  text: string;
  /** Also post to the house Zalo group. */
  group?: boolean;
}

export async function notify(notice: Notice): Promise<void> {
  logger.info("notify", notice);
}
