import type { OperatorNotice, OperatorNotices } from "@tomokichi/application";

/** This Worker's service on the notification hub (tomokichi-studio `deploy/notification`). */
export const NOTICE_SERVICE = "tomokichi-diary-api";

export interface NotificationHub {
  publish(service: string, event: OperatorNotice): Promise<{ status: string }>;
}

export function createOperatorNotices(hub: NotificationHub): OperatorNotices {
  return {
    publish: async (notice) => {
      const result = await hub.publish(NOTICE_SERVICE, notice).catch(() => null);
      // conflict: the hub already has this id.
      return result?.status === "accepted" || result?.status === "conflict";
    },
  };
}
