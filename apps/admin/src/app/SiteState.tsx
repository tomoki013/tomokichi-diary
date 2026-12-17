import type { SitePublicationStatus } from "@tomokichi/contracts";
import { op } from "../data/client";
import { useAction, useOp } from "../data/hooks";

export const siteStateLabel = (status: SitePublicationStatus): string =>
  ({
    deployed: "サイト反映済み",
    queued: "反映待ち",
    building: "反映中",
    failed: "反映に失敗",
    unconfigured: "自動反映が未設定",
  })[status.state];

/**
 * The site's one publication, always in view: every screen's writes end up there.
 * A failed build is retried from here; its steps and log are read over the
 * operator MCP (`publication_status`), the admin has no screen for them.
 */
export function SiteState() {
  const status = useOp("publication.status");
  const { busy, run } = useAction();
  const data = status.data;
  if (!data) return null;
  const tone =
    data.state === "failed" || data.state === "unconfigured"
      ? "failed"
      : data.state === "deployed"
        ? "ok"
        : "busy";
  if (data.state === "failed")
    return (
      <button
        type="button"
        className={`site-state site-state--${tone}`}
        disabled={busy === "retry"}
        onClick={() =>
          void run("retry", () => op("publication.run"), {
            done: "サイトの反映をやり直しています",
            touches: ["publication"],
          })
        }
      >
        {busy === "retry" ? "やり直しています…" : "反映に失敗・やり直す"}
      </button>
    );
  return <span className={`site-state site-state--${tone}`}>{siteStateLabel(data)}</span>;
}
