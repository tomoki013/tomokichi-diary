import { useState } from "react";
import { ACTIVITY_RESULTS, type ActivityItemDto } from "@tomokichi/contracts";
import { useOp, useTitle } from "../../data/hooks";
import { href } from "../../app/router";
import { describeAction, describeSource, outcomeOf } from "../../lib/activity";
import { formatDateTime } from "../../lib/labels";
import {
  Badge,
  Button,
  Check,
  Empty,
  Loaded,
  Page,
  Rows,
  Row,
  Select,
  TextInput,
} from "../../ui/parts";

const resultLabel = {
  succeeded: "成功",
  requested: "依頼済み",
  rejected: "拒否",
  failed: "失敗",
} as const;

/** Every operation run, by whom and from where. */
export function Activity({ targetType, targetId }: { targetType?: string; targetId?: string }) {
  useTitle("操作ログ");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<"" | (typeof ACTIVITY_RESULTS)[number]>("");
  const [client, setClient] = useState("");
  // Reads (an AI opening an article, list refreshes) outnumber changes many times over.
  const [changesOnly, setChangesOnly] = useState(true);
  const activity = useOp("activity.list", {
    page,
    limit: 50,
    ...(result ? { result } : {}),
    ...(client.trim() ? { client: client.trim() } : {}),
    ...(targetType ? { targetType } : {}),
    ...(targetId ? { targetId } : {}),
    changesOnly,
  });
  return (
    <Page title="操作ログ" back={{ href: href.more(), label: "その他" }}>
      {targetId && (
        <p className="muted">
          {targetType} {targetId} の操作だけ表示 · <a href={href.activity()}>すべて表示</a>
        </p>
      )}
      <div className="inline">
        <Select
          label="結果"
          value={result}
          options={[
            { value: "", label: "すべて" },
            ...ACTIVITY_RESULTS.map((r) => ({ value: r, label: resultLabel[r] })),
          ]}
          onChange={(value) => {
            setResult(value);
            setPage(1);
          }}
        />
        <TextInput
          label="接続先"
          value={client}
          onChange={setClient}
          placeholder="名前・ID・unknown"
        />
        <Check
          label="変更だけ（閲覧を除く）"
          checked={changesOnly}
          onChange={(on) => {
            setChangesOnly(on);
            setPage(1);
          }}
        />
      </div>
      <Loaded resource={activity} lines={8}>
        {(data) =>
          data.items.length === 0 ? (
            <Empty>記録はありません。</Empty>
          ) : (
            <>
              <Rows>
                {data.items.map((item: ActivityItemDto) => {
                  const outcome = outcomeOf(item);
                  return (
                    <Row
                      key={item.id}
                      title={describeAction(item.action)}
                      meta={[
                        formatDateTime(item.occurredAt),
                        describeSource(item),
                        item.mcpToolName,
                        item.targetId ? `${item.targetType} ${item.targetId.slice(0, 8)}` : null,
                        outcome.detail,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      aside={<Badge tone={outcome.tone}>{outcome.label}</Badge>}
                    />
                  );
                })}
              </Rows>
              <div className="spread">
                <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  前へ
                </Button>
                <span className="muted">
                  {page}/{Math.max(1, data.pages)}（{data.total}件）
                </span>
                <Button disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
                  次へ
                </Button>
              </div>
            </>
          )
        }
      </Loaded>
    </Page>
  );
}
