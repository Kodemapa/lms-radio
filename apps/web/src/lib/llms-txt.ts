/**
 * Builds /llms.txt (https://llmstxt.org): a short Markdown map of the public site for
 * AI assistants and AI search engines. Pure so it can be unit-tested; see app/llms.txt/route.ts.
 */
export type LlmsTxtInput = {
  siteUrl: string;
  locale: string;
  name: string;
  description: string;
  /** Public pages: [label, path without locale]. */
  pages: { label: string; path: string }[];
  courses: { slug: string; title: string; shortDescription: string }[];
  policies: { slug: string; title: string }[];
};

export function buildLlmsTxt({ siteUrl, locale, name, description, pages, courses, policies }: LlmsTxtInput): string {
  const url = (path: string) => `${siteUrl}/${locale}${path}`;
  const line = (text: string) => text.replace(/\s+/g, ' ').trim();
  const lines = [
    `# ${line(name)}`,
    '',
    `> ${line(description)}`,
    '',
    'An online learning platform for obstetrics and gynaecology in India, for medical students, OBG residents, ' +
      'sonologists, nurses and midwives. Courses include video lessons, assessments and browser-based ' +
      'simulators. Lesson videos and documents are available to enrolled learners only.',
    '',
    '## Pages',
    '',
    ...pages.map((page) => `- [${line(page.label)}](${url(page.path)})`),
  ];
  if (courses.length) {
    lines.push('', '## Courses', '');
    for (const course of courses) {
      const summary = line(course.shortDescription);
      lines.push(`- [${line(course.title)}](${url(`/courses/${course.slug}`)})${summary ? `: ${summary}` : ''}`);
    }
  }
  if (policies.length) {
    lines.push('', '## Optional', '');
    for (const policy of policies) lines.push(`- [${line(policy.title)}](${url(`/pages/${policy.slug}`)})`);
  }
  return `${lines.join('\n')}\n`;
}
