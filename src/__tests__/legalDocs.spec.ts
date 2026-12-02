import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@/i18n';
import { loadLegalDocs, type LegalDocument } from '@/legal';

const CHINESE_PRECEDENCE_PATTERNS: Record<string, RegExp> = {
  en: /Simplified Chinese version shall (?:strictly )?prevail/i,
  fr: /version en chinois simplifié prévaut/i,
  ru: /версия на упрощённом китайском языке/,
  es: /prevalecerá(?: estrictamente)? la versión en chino simplificado/i,
  ar: /يسود النص الصيني المبسط/,
};

function collectAllText(doc: LegalDocument): string {
  const parts = [doc.title, doc.summary, doc.footer];
  for (const section of doc.sections) {
    parts.push(section.heading);
    if (section.paragraphs) parts.push(...section.paragraphs);
    for (const bullet of section.bullets ?? []) {
      if (bullet.lead) parts.push(bullet.lead);
      if (bullet.text) parts.push(bullet.text);
      if (bullet.items) parts.push(...bullet.items);
      if (bullet.note) parts.push(bullet.note);
    }
  }
  return parts.join('\n');
}

describe('multilingual legal documents', () => {
  it('loads agreement and privacy policy for all 6 supported locales with structural parity', async () => {
    for (const locale of SUPPORTED_LOCALES) {
      const docs = await loadLegalDocs(locale);

      for (const docKey of ['agreement', 'privacy'] as const) {
        const doc = docs[docKey];
        expect(doc.key).toBe(docKey);
        expect(doc.title.trim().length).toBeGreaterThan(0);
        expect(doc.updatedAt.trim().length).toBeGreaterThan(0);
        expect(doc.effectiveAt.trim().length).toBeGreaterThan(0);
        expect(doc.entity.trim().length).toBeGreaterThan(0);
        expect(doc.summary.trim().length).toBeGreaterThan(0);
        expect(doc.footer).toContain('PYLinTech');

        const fullText = collectAllText(doc);
        expect(fullText).not.toContain('->');

        if (locale === 'ar') {
          expect(fullText).not.toMatch(/[«»《》]/);
          expect(fullText).not.toContain('العربي/الصيني');
          expect(fullText).toContain('←');
        } else if (locale === 'en') {
          expect(fullText).not.toContain('’');
        }

        if (locale !== 'zh-cn') {
          const pattern = CHINESE_PRECEDENCE_PATTERNS[locale];
          expect(doc.summary).toMatch(pattern);
          const lastSectionText = (doc.sections.at(-1)?.paragraphs ?? []).join('\n');
          expect(lastSectionText).toMatch(pattern);
        }
      }

      expect(docs.agreement.sections).toHaveLength(7);
      expect(docs.privacy.sections).toHaveLength(8);

      const permissionsSection = docs.privacy.sections[3];
      expect(permissionsSection.bullets).toHaveLength(3);
      const androidPerms = permissionsSection.bullets![0];
      const miniappPerms = permissionsSection.bullets![1];
      expect(androidPerms.items).toHaveLength(5);
      expect((androidPerms.note ?? '').trim().length).toBeGreaterThan(0);
      expect(miniappPerms.items).toHaveLength(3);
    }
  });
});
