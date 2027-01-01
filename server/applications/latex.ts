const LATEX_SPECIAL = /[\\#$%&_{}]/g;
const DANGEROUS = /\\(input|include|write18|openin|openout|read|catcode|csname|immediate)\b/gi;

export function escapeLatex(value: string): string {
  return value.replace(LATEX_SPECIAL, (ch) => {
    if (ch === '\\') return '\\textbackslash{}';
    if (ch === '~') return '\\textasciitilde{}';
    if (ch === '^') return '\\textasciicircum{}';
    return `\\${ch}`;
  }).replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}');
}

export function assertSafeLatex(tex: string): void {
  if (DANGEROUS.test(tex)) {
    throw new Error('LaTeX contains a disallowed command.');
  }
  if (tex.includes('\\input') || tex.includes('\\write18')) {
    throw new Error('LaTeX contains a disallowed command.');
  }
}

export interface StructuredSection {
  id: string;
  title: string;
  bullets: Array<{ id: string; text: string }>;
}

export interface StructuredMaterial {
  kind: 'cv' | 'cover_letter';
  heading: string;
  sections: StructuredSection[];
}

export function structuredToLatex(doc: StructuredMaterial): string {
  const lines = [
    '\\documentclass[11pt]{article}',
    '\\usepackage[margin=1in]{geometry}',
    '\\begin{document}',
    `\\section*{${escapeLatex(doc.heading)}}`,
  ];
  for (const section of doc.sections) {
    lines.push(`\\subsection*{${escapeLatex(section.title)}}`);
    lines.push('\\begin{itemize}');
    for (const bullet of section.bullets) {
      lines.push(`\\item ${escapeLatex(bullet.text)}`);
    }
    lines.push('\\end{itemize}');
  }
  lines.push('\\end{document}');
  const tex = lines.join('\n');
  assertSafeLatex(tex);
  return tex;
}

export function structuredToHtml(doc: StructuredMaterial): string {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sections = doc.sections
    .map((section) => {
      const items = section.bullets.map((bullet) => `<li>${escape(bullet.text)}</li>`).join('');
      return `<h2>${escape(section.title)}</h2><ul>${items}</ul>`;
    })
    .join('');
  return `<article><h1>${escape(doc.heading)}</h1>${sections}</article>`;
}
