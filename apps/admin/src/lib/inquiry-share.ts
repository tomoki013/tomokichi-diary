/** Addresses and phone-like numbers, hidden before a person reads the rest through. */
export function maskContactDetails(text: string): string {
  return text
    .replace(
      /[\p{L}\p{N}_.+%-]+[ \t]*[@＠][ \t]*[\p{L}\p{N}.-]+[.．][\p{L}]{2,}/giu,
      "[メールアドレス]",
    )
    .replace(
      /(?<![0-9０-９])[+＋]?[0-9０-９](?:[ \t().（）.ー–-]*[0-9０-９]){8,}(?![0-9０-９])/gu,
      "[電話番号・識別番号]",
    );
}
