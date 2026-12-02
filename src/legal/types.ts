export type LegalDocKey = 'agreement' | 'privacy';

export interface LegalBullet {
  lead?: string;
  text?: string;
  items?: string[];
  note?: string;
}

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  bullets?: LegalBullet[];
}

export interface LegalDocument {
  key: LegalDocKey;
  title: string;
  updatedAt: string;
  effectiveAt: string;
  entity: string;
  summary: string;
  sections: LegalSection[];
  footer: string;
}

export type LegalDocSet = Record<LegalDocKey, LegalDocument>;
