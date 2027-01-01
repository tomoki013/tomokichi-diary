import { trackSemanticEvent } from "./analytics";

/*
 * Apart from readerMeasurement.ts, which brings in the contracts package
 * (about 40 KB) that only an article page needs.
 */

/** Previews and other hosts send nothing. */
export const onProduction = () =>
  ["tomokichidiary.com", "www.tomokichidiary.com"].includes(globalThis.location?.hostname ?? "");

/** The library uses buffered performance entries; no attribution/DOM data is sent. */
export function watchWebVitals(send: (vital: string, value: number) => void): void {
  const emit = (metric: { name: string; value: number }) => {
    if (Number.isFinite(metric.value) && metric.value >= 0) send(metric.name, metric.value);
  };
  void import("web-vitals")
    .then(({ onCLS, onINP, onLCP }) => {
      onCLS(emit);
      onINP(emit);
      onLCP(emit);
    })
    .catch(() => {});
}

/** Web vitals of the home page and the listings, which are no article and in no ad test. */
export function mountPageVitals(): void {
  const type = document.querySelector<HTMLElement>("[data-page-vitals]")?.dataset["pageVitals"];
  if ((type !== "home" && type !== "list") || !onProduction()) return;
  watchWebVitals((vital, value) =>
    trackSemanticEvent({
      name: "diary_measurement",
      measurement_version: "reader-v1",
      layout_version: "page-v1",
      page_type: type,
      measurement: "web_vital",
      value,
      placement: "none",
      vital,
    }),
  );
}
