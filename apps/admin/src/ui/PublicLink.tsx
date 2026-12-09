import { publicUrl } from "../lib/site";

/**
 * Where the piece lives on the public site. Live: a link that opens it in a
 * new tab. Not live yet: the address it will have, so it can be copied.
 */
export function PublicLink({ path, live }: { path: string | null; live: boolean }) {
  if (!path) return null;
  const url = publicUrl(path);
  return live ? (
    <a className="public-link" href={url} target="_blank" rel="noreferrer" title={url}>
      <span className="public-link__path">{path}</span>
      <span className="public-link__open">公開ページを開く ↗</span>
    </a>
  ) : (
    <span className="public-link public-link--off" title={`${url}（未公開）`}>
      <span className="public-link__path">{path}</span>
      <span className="public-link__open">未公開</span>
    </span>
  );
}
