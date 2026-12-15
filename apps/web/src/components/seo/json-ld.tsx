import { serializeJsonLd } from '@/lib/seo';

/** Renders schema.org structured data for search engines and AI crawlers. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] | null }) {
  if (!data) return null;
  // The content is our own JSON, with "<" escaped (see serializeJsonLd).
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
