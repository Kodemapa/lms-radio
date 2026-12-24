import { type CertificatePublic, type CertificateVars } from '@obgyn/types';
import { WEB_URL } from '../../config/env';

/**
 * Certificate wording. Except for the score and "not offered" lines, copied from the desktop/web app (apps/web/messages/en.json → Player,
 * Certificate) so both apps say the same thing. The mobile app is English-only for now; when
 * it gets i18n, these become message keys.
 */
export const CERTIFICATE = {
  finishTitle: "You've completed this course!",
  incomplete: 'Complete every lesson to unlock your certificate.',
  get: 'Get my certificate',
  view: 'View certificate',
  fee: 'This course has a certificate fee. Online payment is coming soon.',
  verified: 'This certificate is genuine.',
  issued: (date: string) => `Issued on ${date}`,
  serial: (serial: string) => `Certificate no. ${serial}`,
  verifyAt: (url: string) => `Verify at ${url}`,
  print: 'Print / save as PDF',
  share: 'Share verification link',
  printUnavailable: "Printing isn't available in this version of the app. Install the latest version.",
  printFailed: "The certificate couldn't be printed. Try again.",
  scoreTooLow: (percent: number, above: number) =>
    `Your score is ${percent}%. Score above ${above}% to get your certificate. Retake a quiz or case to raise it.`,
  score: (percent: number, above: number) =>
    `Your score: ${percent}%. You need above ${above}%.`,
  notOffered: "This course doesn't give a certificate.",
  claimFailed: "Your certificate couldn't be issued. Try again.",
} as const;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const IST_OFFSET_MS = 330 * 60 * 1000;

/** "December 23, 2026" in IST: the long date printed on the desktop certificate. */
export function certificateDate(issuedAt: string): string {
  const d = new Date(new Date(issuedAt).getTime() + IST_OFFSET_MS);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** The public web page that proves the certificate is genuine. */
export function certificateVerifyUrl(serial: string): string {
  return `${WEB_URL}/en/certificates/${encodeURIComponent(serial)}`;
}

/** Values for the instructor's {placeholders}. */
export function certificateVars(cert: CertificatePublic): CertificateVars {
  return {
    learnerName: cert.learnerName,
    courseTitle: cert.courseTitle,
    issuedDate: certificateDate(cert.issuedAt),
    serial: cert.serial,
  };
}
