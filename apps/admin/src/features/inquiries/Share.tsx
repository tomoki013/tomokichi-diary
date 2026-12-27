import { useState } from "react";
import type { InquiryExcerptDto, InquiryShareDto } from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction, useOp } from "../../data/hooks";
import { maskContactDetails } from "../../lib/inquiry-share";
import { Button, Check, Loaded, Panel, TextArea, TextInput } from "../../ui/parts";

const LIMIT = 12_000;
const speakers = { customer: "問い合わせた人", support: "自分" } as const;

/** Only what is written here, and read through, reaches the AI: by a one-time code. */
export function Share({ ticketId }: { ticketId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Panel title="AI への共有" collapsible open={open} onOpen={() => setOpen(!open)}>
      {open && <Source ticketId={ticketId} />}
    </Panel>
  );
}

function Source({ ticketId }: { ticketId: string }) {
  const source = useOp("inquiry.shareSource", { ticketId });
  return (
    <Loaded resource={source}>
      {(data) => <Editor ticketId={ticketId} messages={data.messages} />}
    </Loaded>
  );
}

function Editor({
  ticketId,
  messages,
}: {
  ticketId: string;
  messages: readonly (InquiryExcerptDto & { id: string })[];
}) {
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [reviewed, setReviewed] = useState(false);
  const [share, setShare] = useState<InquiryShareDto>();
  const { busy, run } = useAction();
  const chosen = messages.flatMap(({ id, speaker }) => {
    const text = texts[id]?.trim();
    return text ? [{ speaker, text }] : [];
  });
  const length = chosen.reduce((sum, { text }) => sum + text.length, 0);
  const write = (id: string, text: string) => {
    setTexts((current) => ({ ...current, [id]: text }));
    setReviewed(false);
  };

  if (share)
    return (
      <>
        <TextInput label="共有コード" value={share.token} onChange={() => undefined} />
        <p className="muted">
          <code>https://inquiry-mcp.tmkch.io/mcp</code> をつないだ AI に、このコードを渡して
          read_approved_inquiry で読むように頼んでください。
          {new Date(share.expiresAt).toLocaleTimeString("ja-JP")} まで、1回だけ使えます。
        </p>
        <Button onClick={() => setShare(undefined)}>作り直す</Button>
      </>
    );
  return (
    <>
      <p className="muted">
        見せたいやり取りだけ取り込み、名前・連絡先・住所などを消してください。欄に残した文章だけを共有します。
      </p>
      {messages.map((message) => (
        <div key={message.id}>
          <details>
            <summary>{speakers[message.speaker]}の原文</summary>
            <p className="message">{message.text}</p>
          </details>
          {texts[message.id] === undefined ? (
            <Button
              onClick={() => write(message.id, maskContactDetails(message.text).slice(0, 6000))}
            >
              連絡先を伏せて取り込む
            </Button>
          ) : (
            <TextArea
              label={`${speakers[message.speaker]}の共有文`}
              value={texts[message.id] ?? ""}
              max={6000}
              rows={6}
              onChange={(text) => write(message.id, text)}
            />
          )}
        </div>
      ))}
      <Check
        label="共有する全文を読み直し、本人や第三者を特定できる情報を消しました"
        checked={reviewed}
        onChange={setReviewed}
      />
      <Button
        kind="primary"
        busy={busy === "share"}
        disabled={!reviewed || chosen.length === 0 || length > LIMIT}
        onClick={() =>
          void run("share", async () =>
            setShare(
              await op("inquiry.createShare", { ticketId, reviewed: true, messages: chosen }),
            ),
          )
        }
      >
        共有コードを作る
      </Button>
      {length > LIMIT && <p role="alert">共有できるのは合計{LIMIT.toLocaleString()}字までです。</p>}
    </>
  );
}
