import { useOp, useTitle } from "../../data/hooks";
import { href } from "../../app/router";
import { Badge, Page, Row, Rows } from "../../ui/parts";

/**
 * The few screens that are not on the bottom bar. Everything else the admin
 * used to show (analytics, curation, monetization, site publication, the
 * activity log) is reached through the operator MCP.
 */
export function More() {
  useTitle("その他");
  const pending = useOp("knowledge.pending");
  const count = pending.data?.items.length ?? 0;
  return (
    <Page title="その他">
      <Rows>
        <Row
          href={href.articles("pages")}
          title="固定ページ"
          meta="プライバシーポリシー・利用規約など"
        />
        <Row
          href={href.knowledge()}
          title="旅の知識"
          meta="記事の事実の確認"
          aside={count > 0 ? <Badge tone="accent">確認待ち {count}</Badge> : undefined}
        />
        <Row
          href={href.affiliate()}
          title="アフィリエイトの取り込み"
          meta="Trip.com などの実レポートのファイル"
        />
        <Row href={href.connections()} title="MCP 接続" meta="ChatGPT・Claude などの接続と失効" />
      </Rows>
    </Page>
  );
}
