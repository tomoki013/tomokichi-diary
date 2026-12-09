import { useId, useRef, useState } from "react";
import { go, href } from "../../app/router";
import { useOp, useResource, useTitle, useUnsavedWarning } from "../../data/hooks";
import { Button, Check, Empty, Loaded, Page } from "../../ui/parts";
import { useToast } from "../../ui/toast";
import { AddressField, HeaderRow } from "./MailHeader";
import {
  encodeAttachments,
  json,
  request,
  type Delivery,
  type Identity,
  type Preview,
} from "./ExternalMail";

/** Replies from the admin always copy the support inbox; a new mail starts the same way. */
const SUPPORT_CC = "contact@tomokichidiary.com";
const MAX_RECIPIENTS = 20;

/**
 * A new mail from the inquiry desk, written like a mail client. The platform
 * files it as a ticket so the answer lands in the same conversation, but the
 * subject goes out exactly as typed: no ticket number is added to it.
 */
export function NewMail() {
  useTitle("新規メール");
  const status = useOp("inquiry.status");
  return (
    <Page title="新規メール" back={{ href: href.inquiries(), label: "問い合わせ" }}>
      <Loaded resource={status}>
        {(data) =>
          data.projectId ? (
            <Identities project={data.projectId} />
          ) : (
            <Empty>共通問い合わせ基盤への接続が未設定のため、メールを送れません。</Empty>
          )
        }
      </Loaded>
    </Page>
  );
}

function Identities({ project }: { project: string }) {
  const identities = useResource(
    () => request<Identity[]>(project, "/identities"),
    `identities:${project}`,
  );
  return (
    <Loaded resource={identities}>
      {(items) =>
        items.length ? (
          <Composer project={project} identities={items} />
        ) : (
          <Empty>
            確認済みの送信元アドレスがありません。共通問い合わせ基盤で設定してください。
          </Empty>
        )
      }
    </Loaded>
  );
}

function Composer({ project, identities }: { project: string; identities: Identity[] }) {
  const toast = useToast();
  const ids = { from: useId(), subject: useId(), body: useId(), files: useId() };
  const [id] = useState(() => crypto.randomUUID());
  const [revision, setRevision] = useState(0);
  const [from, setFrom] = useState(identities[0]?.address ?? "");
  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>(
    identities.some((identity) => identity.address === SUPPORT_CC) ? [SUPPORT_CC] : [],
  );
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [signature, setSignature] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState<"save" | "review" | "send" | null>(null);
  const [error, setError] = useState<string>();
  const [savedAt, setSavedAt] = useState<string>();
  const identity = identities.find((item) => item.address === from);
  const dirty = !!(to.length || subject || body || files.length);
  useUnsavedWarning(dirty && busy !== "send");

  const problems = [
    to.length === 0 && "宛先（To）を入れてください",
    !subject.trim() && "件名を入れてください",
    !body.trim() && "本文を入れてください",
  ].filter((p): p is string => !!p);

  async function save(review: boolean) {
    setError(undefined);
    setBusy(review ? "review" : "save");
    try {
      const result = await request<{ revision: number; preview: Preview }>(
        project,
        "/outbound",
        json("PUT", {
          id,
          revision,
          from,
          to,
          cc,
          subject: subject.trim(),
          bodyText: body,
          includeSignature: signature,
          attachments: await encodeAttachments(files),
        }),
      );
      // Only the saved, immutable revision is sent from the confirmation.
      setRevision(result.revision);
      setSavedAt(new Date().toLocaleTimeString("ja", { hour: "2-digit", minute: "2-digit" }));
      if (review) setPreview(result.preview);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存できませんでした。");
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    setError(undefined);
    setBusy("send");
    try {
      await request(project, `/outbound/${id}/send`, json("POST", { revision }));
      toast.info("送信しました");
      // The platform filed it as a ticket: open that conversation when it is known.
      const sent = await request<Delivery[]>(project, "/outbound").catch(() => []);
      const threadId = sent.find((item) => item.id === id)?.threadId;
      go(threadId ? href.inquiry(threadId) : href.inquiries());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "送信できませんでした。");
      setBusy(null);
    }
  }

  if (preview)
    return (
      <div className="compose">
        <div className="compose__main">
          <p className="muted">この内容で送信します。送信後は取り消せません。</p>
          <div className="mail-header">
            <HeaderRow label="From">{preview.from}</HeaderRow>
            <HeaderRow label="To">{preview.to.join(", ")}</HeaderRow>
            <HeaderRow label="Cc">{preview.cc?.join(", ") || "なし"}</HeaderRow>
            <HeaderRow label="件名">{preview.subject}</HeaderRow>
            {preview.attachments.length > 0 && (
              <HeaderRow label="添付">
                {preview.attachments.map((item) => item.filename).join(", ")}
              </HeaderRow>
            )}
          </div>
          <pre className="mail-plain-text mail-plain-text--paper">
            {preview.bodyText}
            {preview.includeSignature && preview.identity.signature
              ? `\n\n${preview.identity.signature}`
              : ""}
          </pre>
          {error && (
            <p className="error-box" role="alert">
              {error}
            </p>
          )}
          <div className="compose__actions">
            <Button onClick={() => setPreview(undefined)} disabled={busy === "send"}>
              編集に戻る
            </Button>
            <Button kind="primary" busy={busy === "send"} onClick={() => void send()}>
              送信する
            </Button>
          </div>
        </div>
      </div>
    );

  return (
    <form
      className="compose"
      onSubmit={(event) => {
        event.preventDefault();
        if (problems.length === 0) void save(true);
      }}
    >
      <div className="compose__main">
        <div className="mail-header">
          <HeaderRow label="From" htmlFor={ids.from}>
            <select id={ids.from} value={from} onChange={(event) => setFrom(event.target.value)}>
              {identities.map((item) => (
                <option key={item.address} value={item.address}>
                  {item.name ? `${item.name} <${item.address}>` : item.address}
                </option>
              ))}
            </select>
          </HeaderRow>
          <AddressField label="To" value={to} onChange={setTo} max={MAX_RECIPIENTS} />
          <AddressField label="Cc" value={cc} onChange={setCc} max={MAX_RECIPIENTS} />
          <HeaderRow label="件名" htmlFor={ids.subject}>
            <input
              id={ids.subject}
              value={subject}
              maxLength={500}
              placeholder="件名"
              onChange={(event) => setSubject(event.target.value)}
            />
          </HeaderRow>
        </div>
        <textarea
          id={ids.body}
          className="compose__body"
          aria-label="本文"
          value={body}
          placeholder="本文"
          onChange={(event) => setBody(event.target.value)}
        />
        {signature && identity?.signature && (
          <pre className="compose__signature" aria-label="署名">
            {identity.signature}
          </pre>
        )}
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="compose__actions">
          <span className="muted">{savedAt ? `下書き保存 ${savedAt}` : ""}</span>
          <Button
            busy={busy === "save"}
            disabled={!dirty || busy !== null}
            onClick={() => void save(false)}
          >
            下書き保存
          </Button>
          <Button
            type="submit"
            kind="primary"
            busy={busy === "review"}
            disabled={problems.length > 0 || busy !== null}
            title={problems.join("、")}
          >
            送信前の確認
          </Button>
        </div>
      </div>
      <aside className="compose__side">
        <Check label="署名をつける" checked={signature} onChange={setSignature} />
        <div className="field">
          <label className="field__label" htmlFor={ids.files}>
            添付
          </label>
          <input
            ref={fileInput}
            id={ids.files}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.txt"
            onChange={(event) => setFiles([...(event.target.files ?? [])])}
          />
          <p className="field__hint">PDF・画像・テキスト。10件、1件3 MiB、合計8 MiBまで。</p>
        </div>
        <p className="field__hint">
          件名は入力したとおりに送られます（受付番号は付きません）。送ったメールは問い合わせの会話として記録され、相手の返信も同じ会話に入ります。
        </p>
        {problems.length > 0 && dirty && (
          <ul className="problems">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
      </aside>
    </form>
  );
}
