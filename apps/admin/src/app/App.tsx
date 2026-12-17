import { useEffect, useState, type ReactNode } from "react";
import { useRoute, sectionOf, href, type Route, type Section } from "./router";
import { SignIn } from "./SignIn";
import { SiteState } from "./SiteState";
import { ArticleList } from "../features/articles/ArticleList";
import { NewArticle } from "../features/articles/NewArticle";
import { NoteList } from "../features/notes/NoteList";
import { NoteEditor } from "../features/notes/NoteEditor";
import { MediaLibrary } from "../features/media/MediaLibrary";
import { KnowledgeReview } from "../features/knowledge/KnowledgeReview";
import { AffiliateImport } from "../features/affiliate/AffiliateImport";
import { ExternalMail } from "../features/inquiries/ExternalMail";
import { Inbox } from "../features/inquiries/Inbox";
import { NewMail } from "../features/inquiries/NewMail";
import { Ticket } from "../features/inquiries/Ticket";
import { InquirySettings } from "../features/inquiries/InquirySettings";
import { Connections } from "../features/settings/Connections";
import { More } from "../features/settings/More";
import { Page, Empty } from "../ui/parts";

const NAV: { section: Section; label: string; href: string }[] = [
  { section: "articles", label: "記事", href: href.articles() },
  { section: "notes", label: "日記", href: href.notes() },
  { section: "media", label: "写真", href: href.media() },
  { section: "inquiries", label: "問い合わせ", href: href.inquiries() },
  { section: "more", label: "その他", href: href.more() },
];

function screen(route: Route): ReactNode {
  switch (route.name) {
    case "articles":
    case "article":
      return <ArticleList route={route} />;
    case "new-article":
      return <NewArticle kind={route.kind} />;
    case "notes":
      return <NoteList />;
    case "note":
      return <NoteEditor key={route.id} id={route.id} />;
    case "media":
      return <MediaLibrary />;
    case "knowledge":
      return <KnowledgeReview />;
    case "affiliate":
      return <AffiliateImport />;
    case "inquiries":
      return <Inbox />;
    case "inquiry":
      return <Ticket key={route.id} id={route.id} />;
    case "external-mail":
      return <ExternalMail />;
    case "new-mail":
      return <NewMail />;
    case "inquiry-settings":
      return <InquirySettings />;
    case "connections":
      return <Connections />;
    case "more":
      return <More />;
    case "not-found":
      return (
        <Page title="見つかりません" back={{ href: href.articles(), label: "記事" }}>
          <Empty>{route.path} という画面はありません。</Empty>
        </Page>
      );
  }
}

export function App() {
  const route = useRoute();
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const onExpired = () => setExpired(true);
    globalThis.addEventListener("admin-session-expired", onExpired);
    return () => globalThis.removeEventListener("admin-session-expired", onExpired);
  }, []);
  if (expired) return <SignIn onSignedIn={() => setExpired(false)} />;
  const section = sectionOf(route);
  return (
    <div className="shell">
      <header className="topbar">
        <a className="topbar__brand" href={href.articles()}>
          Diary Admin
        </a>
        <span className="topbar__site">
          <SiteState />
        </span>
      </header>
      <nav className="nav" aria-label="メニュー">
        {NAV.map((item) => (
          <a
            key={item.section}
            href={item.href}
            aria-current={item.section === section ? "page" : undefined}
          >
            {item.label}
          </a>
        ))}
      </nav>
      <main className="main">{screen(route)}</main>
    </div>
  );
}
