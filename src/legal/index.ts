// Vizito terms documents (converted from the owner's PDFs). The server keeps the same ids and
// versions in vizito-auth/src/legal/legal-documents.ts; change both together for a new version.
import onboarding from './patient-onboarding.json';
import profile from './patient-profile.json';

export interface LegalSection { num: number; heading: string; clauses: string[] }
export interface LegalDoc { id: string; slug: string; title: string; version: string; date: string; status: string; summary: string; sections: LegalSection[] }

export const PATIENT_TERMS = onboarding as LegalDoc;
export const PATIENT_PROFILE_TERMS = profile as LegalDoc;
export const PATIENT_LEGAL_DOCS: LegalDoc[] = [PATIENT_TERMS, PATIENT_PROFILE_TERMS];

/** A document still under legal review shows a Draft banner. */
export const isDraft = (d: LegalDoc) => /draft/i.test(d.status);
/** What sign-up sends: every patient document the person agreed to, at its current version. */
export const signupAcceptances = () => PATIENT_LEGAL_DOCS.map((d) => ({ document_id: d.id, version: d.version }));
