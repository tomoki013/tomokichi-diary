import { useState, type FormEvent } from "react";
import { href } from "../../app/router";
import { useOp, useResource, useTitle } from "../../data/hooks";
import { Button, Empty, LinkButton, Loaded, Page, Tabs } from "../../ui/parts";

type Import = {
  id: string;
  source: "manual" | "eml" | "forwarded" | "direct";
  state: "pending" | "quarantined" | "approved" | "discarded";
  createdAt: string;
  threadId?: string;
  messageId?: string;
};
type Original = {
  from?: { address: string; name?: string };
  replyTo: Array<{ address: string }>;
  to: Array<{ address: string }>;
  cc: Array<{ address: string }>;
  subject: string;
  sentAt?: string;
  bodyText: string;
  messageId?: string;
  attachments: Array<{ index: number; filename?: string; allowed: boolean; size: number }>;
};
type Detail = Import & {
  forwardedBy?: string;
  receivedAt?: string;
  candidates: Original[];
};
export type Identity = { address: string; name: string; replyTo?: string; signature: string };
export type Draft = {
  id: string;
  revision: number;
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  bodyText: string;
  includeSignature?: boolean;
  threadId?: string;
  parentId?: string;
};
export type Preview = Draft & {
  inReplyTo?: string;
  references?: string[];
  identity: Identity;
  attachments: Array<{ filename: string }>;
};
export type Delivery = {
  id: string;
  revision: number;
  threadId: string;
  state: "draft" | "queued" | "sent" | "delivered" | "failed" | "bounced";
  updatedAt: string;
  canRetry: boolean;
  failureCode?: string;
  draft?: Preview;
};

export async function request<T>(project: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/external-mail/${encodeURIComponent(project)}${path}`, init);
  const value = (await response.json().catch(() => null)) as
    { ok: true; data: T } | { ok: false; error?: { message?: string } } | null;
  if (!value?.ok)
    throw new Error(
      value?.error?.message ??
        (response.status === 404
          ? "このサービスでは対外メールを利用できません。"
          : "操作に失敗しました。"),
    );
  return value.data;
}

export function json(method: string, body: unknown) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
function field(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}
function recipients(form: FormData, name: string) {
  return field(form, name)
    .split(/[,;\s]+/)
    .filter(Boolean);
}
async function attachments(form: FormData) {
  return encodeAttachments(
    form.getAll("attachments").filter((value): value is File => value instanceof File),
  );
}
/** Files as the gateway takes them: base64, within its limits. */
export async function encodeAttachments(all: readonly File[]) {
  const files = all.filter((file) => file.size > 0);
  if (!files.length) return undefined;
  if (
    files.length > 10 ||
    files.some((file) => file.size > 3 * 1024 * 1024) ||
    files.reduce((sum, file) => sum + file.size, 0) > 8 * 1024 * 1024
  ) {
    throw new Error("添付は10件、1件3 MiB、合計8 MiBまでです。");
  }
  return Promise.all(
    files.map(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192)
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      return { filename: file.name, contentType: file.type || "text/plain", content: btoa(binary) };
    }),
  );
}
function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (work: () => Promise<void>) => {
    setError(undefined);
    setPending(true);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作に失敗しました。");
    } finally {
      setPending(false);
    }
  };
  return { pending, error, run };
}

export function ExternalMail() {
  useTitle("対外メール");
  const status = useOp("inquiry.status");
  return (
    <Page title="対外メール" back={{ href: href.inquiries(), label: "問い合わせ" }}>
      <Loaded resource={status}>
        {(data) =>
          data.projectId ? (
            <Workspace project={data.projectId} />
          ) : (
            <Empty>対象サービスを取得できません。</Empty>
          )
        }
      </Loaded>
    </Page>
  );
}

function Workspace({ project }: { project: string }) {
  const [tab, setTab] = useState<"conversations" | "imports" | "compose" | "history">(
    "conversations",
  );
  const [id, setId] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const imports = useResource(() => request<Import[]>(project, "/imports"), `imports:${project}`);
  const delivery = useResource(
    () => request<Delivery[]>(project, "/outbound"),
    `outbound:${project}`,
  );
  const identities = useResource(
    () => request<Identity[]>(project, "/identities"),
    `identities:${project}`,
  );
  const action = useAction();
  return (
    <div className="external-mail-workspace">
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "conversations", label: "会話" },
          { value: "imports", label: "メール取り込み", count: imports.data?.length },
          { value: "compose", label: "新規メール" },
          { value: "history", label: "送信履歴" },
        ]}
      />
      {tab === "conversations" && (
        <Conversations
          project={project}
          reply={(item) => {
            if (!item.requester_email) return;
            const subject = item.subject.trim();
            setDraft({
              id: crypto.randomUUID(),
              revision: 0,
              from: "",
              to: [item.requester_email],
              subject: /^(?:re|aw|sv|返信)\s*[:：]/i.test(subject) ? subject : `Re: ${subject}`,
              bodyText: "",
              threadId: item.id,
            });
            setTab("compose");
          }}
        />
      )}
      {tab === "imports" && (
        <>
          <ImportForm
            project={project}
            saved={(item) => {
              setId(item.id);
              void imports.reload();
            }}
          />
          <h2>確認待ち</h2>
          <Loaded resource={imports}>
            {(rows) =>
              rows.length ? (
                <ul>
                  {rows.map((item) => (
                    <li key={item.id}>
                      <Button onClick={() => setId(item.id)}>
                        {sourceLabels[item.source]} ·{" "}
                        {new Date(item.createdAt).toLocaleString("ja")} ·{" "}
                        {item.state === "quarantined" ? "隔離" : "未確認"}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>確認待ちのメールはありません。</Empty>
              )
            }
          </Loaded>
          {id ? (
            <Review
              key={id}
              project={project}
              id={id}
              changed={() => void imports.reload()}
              reply={(input) => {
                setDraft(input);
                setTab("compose");
              }}
            />
          ) : null}
        </>
      )}
      {tab === "compose" && (
        <Loaded resource={identities}>
          {(items) =>
            items.length ? (
              <Compose
                key={draft?.id ?? "new"}
                project={project}
                identities={items}
                initial={draft}
                sent={() => {
                  setDraft(undefined);
                  setTab("history");
                  void delivery.reload();
                }}
              />
            ) : (
              <Empty>確認済みの送信元がありません。</Empty>
            )
          }
        </Loaded>
      )}
      {tab === "history" && (
        <>
          <Button onClick={() => void delivery.reload()}>更新</Button>
          {action.error && <p role="alert">{action.error}</p>}
          <Loaded resource={delivery}>
            {(rows) =>
              rows.length ? (
                <ul>
                  {rows.map((item) => (
                    <li key={item.id}>
                      {stateLabels[item.state]} · {new Date(item.updatedAt).toLocaleString("ja")}
                      {item.failureCode ? ` · ${item.failureCode}` : ""}
                      {item.state !== "draft" && item.state !== "queued" && (
                        <LinkButton href={href.inquiry(item.threadId)}>会話</LinkButton>
                      )}
                      {item.draft && (
                        <Button
                          onClick={() => {
                            if (item.draft) setDraft(draftFields(item.draft, item.revision));
                            setTab("compose");
                          }}
                        >
                          下書きを開く
                        </Button>
                      )}
                      {item.canRetry && (
                        <Button
                          disabled={action.pending}
                          onClick={() =>
                            void action.run(async () => {
                              await request(
                                project,
                                `/outbound/${item.id}/retry`,
                                json("POST", {}),
                              );
                              await delivery.reload();
                            })
                          }
                        >
                          再試行
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>送信履歴はありません。</Empty>
              )
            }
          </Loaded>
        </>
      )}
    </div>
  );
}

type Conversation = {
  id: string;
  ticket_number: string;
  requester_email: string | null;
  subject: string;
  status: string;
  resolution: string | null;
  category_id: string | null;
  mail_origin: string;
  unread: number;
};

const originLabels: Record<string, string> = {
  web_form: "フォーム",
  direct: "通常受信",
  manual: "手入力",
  eml: ".eml",
  forwarded: "転送",
  operator: "運営発信",
};
const statusOptions = [
  ["NEW", "未確認"],
  ["TRIAGE", "分類中"],
  ["ACKNOWLEDGED", "対応待ち"],
  ["IN_PROGRESS", "対応中"],
  ["WAITING_CUSTOMER", "先方返信待ち"],
  ["WAITING_INTERNAL", "保留"],
  ["RESOLVED", "対応完了"],
  ["CLOSED", "終了"],
];
const statusLabels = Object.fromEntries(statusOptions);

function Conversations({
  project,
  reply,
}: {
  project: string;
  reply: (item: Conversation) => void;
}) {
  const [filters, setFilters] = useState("");
  const [offset, setOffset] = useState(0);
  const pageSize = 30;
  const action = useAction();
  const page = useResource(
    () =>
      request<{ items: Conversation[]; total: number }>(
        project,
        `/conversations?${filters}&limit=${pageSize}&offset=${offset}`,
      ),
    `${project}:${filters}:${offset}`,
  );
  return (
    <section>
      <h2>会話一覧</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const entries = new FormData(event.currentTarget);
          const query = new URLSearchParams();
          for (const key of ["query", "status", "category_id", "origin", "unread"]) {
            const value = field(entries, key);
            if (value) query.set(key, value);
          }
          setOffset(0);
          setFilters(query.toString());
        }}
      >
        <label>
          送信者・件名・本文を検索 <input type="search" name="query" />
        </label>
        <label>
          対応状況{" "}
          <select name="status">
            <option value="">すべて</option>
            {statusOptions.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          経路{" "}
          <select name="origin">
            <option value="">すべて</option>
            {Object.entries(originLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          分類{" "}
          <select name="category_id">
            <option value="">すべて</option>
            {categories.map(([key, label]) => (
              <option key={key} value={`external-${key}`}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" name="unread" value="true" />
          未読だけ表示
        </label>
        <button>絞り込む</button>
      </form>
      {action.error && <p role="alert">{action.error}</p>}
      <Loaded resource={page}>
        {(result) =>
          result.items.length ? (
            <>
              <ul>
                {result.items.map((item) => (
                  <li key={item.id}>
                    <Button
                      disabled={action.pending}
                      onClick={() =>
                        void action.run(async () => {
                          if (item.unread)
                            await request(
                              project,
                              `/conversations/${item.id}/read`,
                              json("PUT", {}),
                            );
                          window.location.hash = href.inquiry(item.id).slice(1);
                        })
                      }
                    >
                      {item.subject}
                    </Button>
                    <span>
                      {item.ticket_number} ·{" "}
                      {item.category_id === "external-outbound"
                        ? "運営発信"
                        : (originLabels[item.mail_origin] ?? item.mail_origin)}{" "}
                      ·{" "}
                      {item.resolution === "SPAM"
                        ? "スパム"
                        : item.resolution === "NO_ACTION_REQUIRED"
                          ? "対応不要"
                          : (statusLabels[item.status] ?? item.status)}
                      {item.unread ? " · 未読" : ""}
                      {item.requester_email ? ` · ${item.requester_email}` : ""}
                    </span>
                    <Button disabled={!item.requester_email} onClick={() => reply(item)}>
                      メールで返信
                    </Button>
                  </li>
                ))}
              </ul>
              {offset > 0 && <Button onClick={() => setOffset(offset - pageSize)}>前へ</Button>}
              {offset + pageSize < result.total && (
                <Button onClick={() => setOffset(offset + pageSize)}>次へ</Button>
              )}
            </>
          ) : (
            <Empty>該当する会話はありません。</Empty>
          )
        }
      </Loaded>
    </section>
  );
}

const sourceLabels = { manual: "手入力", eml: ".eml", forwarded: "転送", direct: "通常受信" };
const stateLabels = {
  draft: "下書き",
  queued: "送信待ち",
  sent: "送信受付済み",
  delivered: "配信済み",
  failed: "送信失敗",
  bounced: "バウンス",
};

function ImportForm({ project, saved }: { project: string; saved: (item: Import) => void }) {
  const action = useAction();
  const [manual, setManual] = useState(false);
  const [id, setId] = useState(() => crypto.randomUUID());
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const done = (item: Import) => {
      saved(item);
      setId(crypto.randomUUID());
      element.reset();
    };
    void action.run(async () => {
      if (!manual) {
        const file = form.get("eml");
        if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024)
          throw new Error("5 MiB 以下の .eml ファイルを選んでください。");
        done(
          await request(project, `/imports/${id}/eml`, {
            method: "PUT",
            headers: { "Content-Type": "message/rfc822" },
            body: file,
          }),
        );
        return;
      }
      const date = field(form, "receivedAt");
      done(
        await request(
          project,
          "/imports",
          json("POST", {
            idempotencyKey: id,
            from: field(form, "from"),
            name: field(form, "name") || undefined,
            organization: field(form, "organization") || undefined,
            inbox: field(form, "inbox") || undefined,
            subject: field(form, "subject"),
            bodyText: field(form, "bodyText"),
            note: field(form, "note") || undefined,
            receivedAt: date ? new Date(date).toISOString() : undefined,
            attachments: await attachments(form),
          }),
        ),
      );
    });
  };
  return (
    <section>
      <h2>取り込みを追加</h2>
      <Button onClick={() => setManual(!manual)}>
        {manual ? ".eml を取り込む" : "手入力する"}
      </Button>
      <form onSubmit={submit}>
        {manual ? (
          <>
            <label>
              相手のメールアドレス <input name="from" type="email" required />
            </label>
            <label>
              相手の名前 <input name="name" />
            </label>
            <label>
              会社名 <input name="organization" />
            </label>
            <label>
              受信元アドレス <input name="inbox" type="email" />
            </label>
            <label>
              元の受信日時 <input name="receivedAt" type="datetime-local" />
            </label>
            <label>
              件名 <input name="subject" maxLength={500} />
            </label>
            <label>
              本文 <textarea name="bodyText" required rows={6} />
            </label>
            <label>
              内部メモ <textarea name="note" rows={3} />
            </label>
            <label>
              添付{" "}
              <input name="attachments" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.txt" />
            </label>
          </>
        ) : (
          <label>
            .eml ファイル <input name="eml" type="file" accept=".eml,message/rfc822" required />
          </label>
        )}
        {action.error && <p role="alert">{action.error}</p>}
        <button disabled={action.pending}>確認待ちに追加</button>
      </form>
    </section>
  );
}

function Review({
  project,
  id,
  changed,
  reply,
}: {
  project: string;
  id: string;
  changed: () => void;
  reply: (draft: Draft) => void;
}) {
  const detail = useResource(() => request<Detail>(project, `/imports/${id}`), id);
  const action = useAction();
  const [index, setIndex] = useState(0);
  const [accepted, setAccepted] = useState<Import>();
  const [confirmedTo, setConfirmedTo] = useState("");
  const [confirmedSubject, setConfirmedSubject] = useState("");
  return (
    <Loaded resource={detail}>
      {(item) => {
        const original = item.candidates[index];
        if (item.state === "quarantined")
          return (
            <section>
              <h2>転送元を確認できなかったメール</h2>
              <p>元の受信箱でメールを確認し、必要な場合は .eml を取り込んでください。</p>
              {action.error && <p role="alert">{action.error}</p>}
              <Button
                disabled={action.pending}
                onClick={() =>
                  void action.run(async () => {
                    await request(project, `/imports/${id}`, { method: "DELETE" });
                    changed();
                    await detail.reload();
                  })
                }
              >
                隔離から削除
              </Button>
            </section>
          );
        if (!original) return <Empty>元のメールを確認できません。</Empty>;
        if (accepted?.threadId) {
          const start = (all: boolean) =>
            reply({
              id: crypto.randomUUID(),
              revision: 0,
              from: "",
              to: [confirmedTo],
              subject: /^(?:re|aw|sv|返信)\s*[:：]/i.test(confirmedSubject)
                ? confirmedSubject
                : `Re: ${confirmedSubject}`,
              bodyText: "",
              threadId: accepted.threadId,
              parentId: accepted.messageId,
              cc: all
                ? original.cc
                    .map(({ address }) => address)
                    .filter((address) => address !== item.forwardedBy)
                : [],
            });
          return (
            <section>
              <output>会話に取り込みました。</output>
              <LinkButton href={href.inquiry(accepted.threadId)}>会話を開く</LinkButton>
              <Button onClick={() => start(false)}>返信</Button>
              <Button onClick={() => start(true)}>全員に返信</Button>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const values = new FormData(event.currentTarget);
                  void action.run(async () => {
                    setAccepted(
                      await request(
                        project,
                        `/imports/${id}/relink`,
                        json("POST", {
                          threadId: field(values, "threadId"),
                        }),
                      ),
                    );
                    changed();
                  });
                }}
              >
                <label>
                  付け替え先の会話ID <input name="threadId" required />
                </label>
                <button disabled={action.pending}>既存会話に付け替える</button>
              </form>
              {action.error && <p role="alert">{action.error}</p>}
            </section>
          );
        }
        return (
          <section>
            <h2>取り込み内容の確認</h2>
            {item.forwardedBy && <p>転送元 {item.forwardedBy}</p>}
            {item.candidates.length > 1 && (
              <label>
                元メール
                <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
                  {item.candidates.map((candidate, n) => (
                    <option
                      key={`${candidate.messageId ?? candidate.subject}-${candidate.from?.address ?? ""}-${candidate.sentAt ?? ""}`}
                      value={n}
                    >
                      {candidate.subject || "件名なし"}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>元の送信者 {original.from?.address ?? "不明"}</p>
            {original.sentAt && <p>送信日時 {new Date(original.sentAt).toLocaleString("ja")}</p>}
            <p>
              元の宛先 {[...original.to, ...original.cc].map(({ address }) => address).join(", ")}
            </p>
            <pre className="mail-plain-text">{original.bodyText}</pre>
            <form
              key={index}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void action.run(async () => {
                  const replyTo = field(data, "replyTo");
                  const subject = field(data, "subject");
                  setAccepted(
                    await request(
                      project,
                      `/imports/${id}/approve`,
                      json("POST", {
                        candidate: index,
                        replyTo,
                        subject,
                        senderName: field(data, "senderName") || undefined,
                        threadId: field(data, "threadId") || undefined,
                        categoryId: field(data, "categoryId") || undefined,
                        attachments: data.getAll("attachment").map(Number),
                      }),
                    ),
                  );
                  setConfirmedTo(replyTo);
                  setConfirmedSubject(subject);
                  changed();
                });
              }}
            >
              <label>
                送信者名 <input name="senderName" defaultValue={original.from?.name} />
              </label>
              <label>
                確認する返信先{" "}
                <input
                  name="replyTo"
                  type="email"
                  required
                  defaultValue={
                    original.replyTo.length === 1
                      ? original.replyTo[0]?.address
                      : original.replyTo.length
                        ? ""
                        : original.from?.address
                  }
                />
              </label>
              <label>
                件名 <input name="subject" defaultValue={original.subject} maxLength={500} />
              </label>
              <label>
                分類{" "}
                <select name="categoryId">
                  <option value="">指定なし</option>
                  {categories.map(([key, label]) => (
                    <option key={key} value={`external-${key}`}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                既存の会話ID <input name="threadId" />
              </label>
              {original.attachments.map((part) => (
                <label key={part.index}>
                  <input
                    name="attachment"
                    type="checkbox"
                    value={part.index}
                    disabled={!part.allowed}
                  />
                  {part.filename ?? "添付ファイル"} · {Math.ceil(part.size / 1024)} KiB
                </label>
              ))}
              {action.error && <p role="alert">{action.error}</p>}
              <button disabled={action.pending}>承認して会話に登録</button>
            </form>
          </section>
        );
      }}
    </Loaded>
  );
}

const categories = [
  ["general", "一般問い合わせ"],
  ["support", "サポート"],
  ["bug", "不具合報告"],
  ["sales", "営業・勧誘"],
  ["partnership", "提携・協業"],
  ["pr", "広告・PR"],
  ["affiliate", "アフィリエイト"],
  ["vendor", "取引先連絡"],
  ["outbound", "運営発信"],
  ["spam", "スパム"],
  ["other", "その他"],
];

function draftFields(preview: Preview, revision: number): Draft {
  const {
    id,
    from,
    to,
    cc,
    bcc,
    replyTo,
    subject,
    bodyText,
    includeSignature,
    threadId,
    parentId,
  } = preview;
  return {
    id,
    revision,
    from,
    to,
    cc,
    bcc,
    replyTo,
    subject,
    bodyText,
    includeSignature,
    threadId,
    parentId,
  };
}

function Compose({
  project,
  identities,
  initial,
  sent,
}: {
  project: string;
  identities: Identity[];
  initial?: Draft;
  sent: () => void;
}) {
  const action = useAction();
  const [draft, setDraft] = useState<Draft>(
    () =>
      initial ?? {
        id: crypto.randomUUID(),
        revision: 0,
        from: "",
        to: [],
        subject: "",
        bodyText: "",
      },
  );
  const [preview, setPreview] = useState<Preview>();
  return (
    <section>
      <h2>{draft.threadId ? "メールで返信" : "新規メール"}</h2>
      {action.error && <p role="alert">{action.error}</p>}
      {preview ? (
        <>
          <h3>送信前の確認</h3>
          <dl>
            <dt>From</dt>
            <dd>{preview.from}</dd>
            <dt>Reply-To</dt>
            <dd>{preview.replyTo || preview.from}</dd>
            <dt>To</dt>
            <dd>{preview.to.join(", ")}</dd>
            <dt>Cc</dt>
            <dd>{preview.cc?.join(", ") || "—"}</dd>
            <dt>Bcc</dt>
            <dd>{preview.bcc?.join(", ") || "—"}</dd>
            <dt>件名</dt>
            <dd>{preview.subject}</dd>
            <dt>添付</dt>
            <dd>{preview.attachments.map((item) => item.filename).join(", ") || "—"}</dd>
          </dl>
          <pre className="mail-plain-text">
            {preview.bodyText}
            {preview.includeSignature ? `\n\n${preview.identity.signature}` : ""}
          </pre>
          {draft.parentId && !preview.inReplyTo && (
            <p>元の Message-ID が取得できなかったため、同じ会話に記録します。</p>
          )}
          <Button onClick={() => setPreview(undefined)} disabled={action.pending}>
            下書きに戻る
          </Button>
          <Button
            disabled={action.pending}
            onClick={() =>
              void action.run(async () => {
                await request(
                  project,
                  `/outbound/${draft.id}/send`,
                  json("POST", { revision: draft.revision }),
                );
                sent();
              })
            }
          >
            確認して送信
          </Button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const review =
              (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "review";
            void action.run(async () => {
              const input = {
                ...draft,
                from: field(data, "from"),
                replyTo: field(data, "replyTo") || undefined,
                to: recipients(data, "to"),
                cc: recipients(data, "cc"),
                bcc: recipients(data, "bcc"),
                subject: field(data, "subject"),
                bodyText: field(data, "bodyText"),
                includeSignature: data.has("signature"),
                attachments: await attachments(data),
              };
              const result = await request<{ revision: number; preview: Preview }>(
                project,
                "/outbound",
                json("PUT", input),
              );
              // Send only the immutable saved revision from the confirmation screen.
              setDraft(draftFields(result.preview, result.revision));
              if (review) setPreview(result.preview);
            });
          }}
        >
          <label>
            From{" "}
            <select name="from" defaultValue={draft.from || identities[0]?.address}>
              {identities.map((identity) => (
                <option key={identity.address} value={identity.address}>
                  {identity.address}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reply-To{" "}
            <select name="replyTo" defaultValue={draft.replyTo || ""}>
              <option value="">送信元の設定に従う</option>
              {identities.map((identity) => (
                <option key={identity.address} value={identity.address}>
                  {identity.address}
                </option>
              ))}
            </select>
          </label>
          <label>
            To <input name="to" defaultValue={draft.to.join(", ")} required />
          </label>
          <label>
            Cc <input name="cc" defaultValue={draft.cc?.join(", ")} />
          </label>
          <label>
            Bcc <input name="bcc" defaultValue={draft.bcc?.join(", ")} />
          </label>
          <label>
            件名 <input name="subject" required defaultValue={draft.subject} maxLength={500} />
          </label>
          <label>
            本文 <textarea name="bodyText" required defaultValue={draft.bodyText} rows={8} />
          </label>
          <label>
            添付{" "}
            <input name="attachments" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.txt" />
          </label>
          <label>
            <input
              name="signature"
              type="checkbox"
              defaultChecked={draft.includeSignature !== false}
            />
            署名をつける
          </label>
          <button disabled={action.pending} value="save" formNoValidate>
            下書き保存
          </button>
          <button disabled={action.pending} value="review">
            送信前の確認
          </button>
        </form>
      )}
    </section>
  );
}
