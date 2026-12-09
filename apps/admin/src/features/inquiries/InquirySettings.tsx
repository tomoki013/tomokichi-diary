import { useState } from "react";
import type { InquiryMcpAccessDto, InquiryReplyTemplateDto } from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction, useOp, useTitle } from "../../data/hooks";
import { href } from "../../app/router";
import {
  Badge,
  Button,
  Check,
  Loaded,
  Page,
  Panel,
  Row,
  Rows,
  TextArea,
  TextInput,
} from "../../ui/parts";

/** The signature and reply templates for answering readers. */
export function InquirySettings() {
  useTitle("返信の設定");
  const signature = useOp("inquiry.signature");
  const templates = useOp("inquiry.templates");
  const access = useOp("inquiry.mcpAccess");
  const [editing, setEditing] = useState<InquiryReplyTemplateDto | "new" | null>(null);
  return (
    <Page title="返信の設定" back={{ href: href.inquiries(), label: "問い合わせ" }}>
      <Loaded resource={signature}>
        {(data) => (
          <Signature
            key={`${data.fromName}\n${data.signature}`}
            value={data.signature}
            fromName={data.fromName}
            usesDefault={data.usesDefault}
          />
        )}
      </Loaded>
      <Loaded resource={access}>{(data) => <McpAccess access={data} />}</Loaded>
      <Panel title="テンプレート" actions={<Button onClick={() => setEditing("new")}>追加</Button>}>
        <Loaded resource={templates}>
          {(data) => (
            <Rows>
              {data.items.map((t) => (
                <Row
                  key={t.id}
                  onClick={() => setEditing(t)}
                  title={t.name}
                  meta={t.role === "opening" ? "書き出し" : (t.subject ?? "")}
                  aside={t.isActive ? undefined : <Badge>停止中</Badge>}
                />
              ))}
            </Rows>
          )}
        </Loaded>
      </Panel>
      {editing && (
        <TemplateForm
          key={editing === "new" ? "new" : editing.id}
          template={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

/** The sender name and signature: used by replies to readers and by external mail. */
function Signature({
  value,
  fromName,
  usesDefault,
}: {
  value: string;
  fromName: string;
  usesDefault: boolean;
}) {
  const [text, setText] = useState(value);
  const [name, setName] = useState(fromName);
  const { busy, run } = useAction();
  const invalidName = /[\r\n<>"]/.test(name);
  return (
    <Panel title="差出人と署名" hint={usesDefault ? "基盤の既定の署名を使っています" : undefined}>
      <p className="muted">問い合わせへの返信と、対外メール（新規メール）の両方に使われます。</p>
      <TextInput
        label="差出人の表示名"
        value={name}
        onChange={setName}
        max={80}
        hint={invalidName ? '< > " は使えません' : "空にすると基盤の既定の名前になります"}
      />
      <TextArea label="署名" value={text} onChange={setText} rows={4} max={2000} />
      <Button
        busy={busy === "save"}
        disabled={(text === value && name === fromName) || invalidName || name.length > 80}
        onClick={() =>
          void run("save", () => op("inquiry.saveSignature", { signature: text, fromName: name }), {
            done: "保存しました",
            touches: ["inquiry"],
          })
        }
      >
        保存
      </Button>
    </Panel>
  );
}

/** Whether the Operator MCP (an AI connected to the admin) may read the inbox. */
function McpAccess({ access }: { access: InquiryMcpAccessDto }) {
  const { busy, run } = useAction();
  const set = (allowed: boolean) =>
    void run("access", () => op("inquiry.setMcpAccess", { allowed }), {
      done: allowed ? "MCP から読めるようにしました" : "MCP から読めないようにしました",
      touches: ["inquiry"],
    });
  return (
    <Panel
      title="AI・MCP への公開"
      hint={access.allowed ? "許可中" : "許可していません"}
      actions={
        <Badge tone={access.allowed ? "warn" : "neutral"}>
          {access.allowed ? "全件読める" : "読めない"}
        </Badge>
      }
    >
      <p className="muted">
        {access.allowed
          ? "管理用 MCP につないだ AI が、問い合わせの一覧・やり取り・相手のアドレスを読めます。返信や状態の変更はできません。"
          : "管理用 MCP からは問い合わせを読めません。返信テンプレートの編集はできます。"}
      </p>
      <p className="muted">
        一部だけを AI に見せたいときは、全件を許可せずに、各問い合わせの「AI
        への共有を準備」から見せる部分を選んでください。
      </p>
      <div className="inline">
        <Button
          kind={access.allowed ? "secondary" : "primary"}
          busy={busy === "access"}
          onClick={() => set(!access.allowed)}
        >
          {access.allowed ? "全件の閲覧をやめる" : "全件の閲覧を許可する"}
        </Button>
      </div>
    </Panel>
  );
}

function TemplateForm({
  template,
  onDone,
}: {
  template: InquiryReplyTemplateDto | null;
  onDone: () => void;
}) {
  const [name, setName] = useState(template?.name ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [active, setActive] = useState(template?.isActive ?? true);
  const [sortOrder, setSortOrder] = useState(String(template?.sortOrder ?? 100));
  const { busy, run } = useAction();
  async function save() {
    const input = {
      name,
      subject: subject.trim() || null,
      body,
      isActive: active,
      sortOrder: Number(sortOrder) || 0,
    };
    const done = await run(
      "save",
      () =>
        template
          ? op("inquiry.updateTemplate", { templateId: template.id, ...input })
          : op("inquiry.createTemplate", input),
      { done: "保存しました", touches: ["inquiry"] },
    );
    if (done) onDone();
  }
  return (
    <dialog open className="sheet" aria-label="テンプレート">
      <div className="sheet__body">
        <div className="spread">
          <h2>{template ? template.name : "新しいテンプレート"}</h2>
          <Button kind="quiet" onClick={onDone}>
            閉じる
          </Button>
        </div>
        <TextInput label="名前" value={name} onChange={setName} max={160} />
        <TextInput
          label={
            template?.role === "receipt"
              ? "フォームからの自動受付メールの件名（任意）"
              : "件名（初回返信のときだけ使われる）"
          }
          value={subject}
          onChange={setSubject}
          max={200}
        />
        <TextArea
          label="本文"
          value={body}
          onChange={setBody}
          rows={8}
          max={20000}
          hint={
            template?.role === "receipt"
              ? "受付番号は {{ticketNumber}} で差し込めます"
              : "{{userName}} {{appName}} {{siteUrl}} が使えます"
          }
        />
        <TextInput label="表示順" type="number" value={sortOrder} onChange={setSortOrder} />
        <Check label="使う" checked={active} onChange={setActive} />
        <Button
          kind="primary"
          busy={busy === "save"}
          disabled={!name || !body}
          onClick={() => void save()}
        >
          保存
        </Button>
      </div>
    </dialog>
  );
}
