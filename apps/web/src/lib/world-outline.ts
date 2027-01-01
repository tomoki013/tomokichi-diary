import { merge, mesh } from "topojson-client";
import world from "world-atlas/countries-110m.json";
import type { GeoPermissibleObjects } from "d3-geo";

interface CountryShape {
  properties?: { name?: string };
}

const atlas = world as unknown as { objects: { countries: { geometries: CountryShape[] } } };

const landmass = (shapes: CountryShape[]) => merge(world as never, shapes as never);

/**
 * The world for a map that colours countries in one or two tones.
 *
 * Drawn country by country, every shared border is in the page twice. Here
 * each tone is one landmass and the borders inside it are one set of lines,
 * which looks the same and is far less to download.
 */
export function worldOutline(isMarked: (englishName: string) => boolean = () => false): {
  land: GeoPermissibleObjects;
  marked: GeoPermissibleObjects;
  borders: GeoPermissibleObjects;
} {
  const marked = (country: CountryShape) => isMarked(country.properties?.name ?? "");
  const countries = atlas.objects.countries.geometries;
  return {
    land: landmass(countries.filter((country) => !marked(country))),
    marked: landmass(countries.filter(marked)),
    // Between two tones the landmasses' own outlines already draw the line.
    borders: mesh(
      world as never,
      atlas.objects.countries as never,
      (a: unknown, b: unknown) =>
        a !== b && marked(a as CountryShape) === marked(b as CountryShape),
    ),
  };
}
