import { useState } from "react";
import { op } from "../../data/client";
import { useResource } from "../../data/hooks";
import { href } from "../../app/router";
import { describeAction, describeSource, outcomeOf } from "../../lib/activity";
import { formatDateTime } from "../../lib/labels";
import { Badge, Empty, Loaded, Panel } from "../../ui/parts";

const SHOWN = 12;

/**
 * What was done to this piece and whether each publish reached the site.
 * Reads (an AI opening the article, the publish check) are left out: they
 * changed nothing and used to bury the few entries that matter.
 */
export function HistoryPanel({ kind, id }: { kind: "article" | "note"; id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Panel
      id="history"
      title="履歴"
      hint="保存・公開・サイト反映"
      collapsible
      onOpen={() => setOpen(true)}
    >
      {open && <History kind={kind} id={id} />}
    </Panel>
  );
}

function History({ kind, id }: { kind: "article" | "note"; id: string }) {
  // Refreshed by this piece's own writes and by the site's publication.
  const log = useResource(
    () => op("activity.list", { targetType: kind, targetId: id, changesOnly: true, limit: SHOWN }),
    `history:${kind}:${id}`,
    ["activity.list", kind, "publication"],
  );
  return (
    <Loaded resource={log} lines={4}>
      {(data) =>
        data.items.length === 0 ? (
          <Empty>まだ記録はありません。</Empty>
        ) : (
          <>
            <ol className="history">
              {data.items.map((item) => {
                const outcome = outcomeOf(item);
                const buildUrl = item.delivery?.buildUrl;
                return (
                  <li key={item.id} className={`history__item history__item--${outcome.tone}`}>
                    <div className="history__line">
                      <strong>{describeAction(item.action)}</strong>
                      <Badge tone={outcome.tone}>{outcome.label}</Badge>
                    </div>
                    <div className="history__meta">
                      <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time>
                      <span>{describeSource(item)}</span>
                      {outcome.detail && <span>{outcome.detail}</span>}
                      {buildUrl && (
                        <a href={buildUrl} target="_blank" rel="noreferrer">
                          ビルドのログ
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {data.total > SHOWN && (
              <a className="muted" href={href.activity(kind, id)}>
                すべての記録を見る（{data.total}件）
              </a>
            )}
          </>
        )
      }
    </Loaded>
  );
}
