import { type CertificatePublic } from '@obgyn/types';
import { requireOptionalNativeModule } from 'expo';
import { certificateHtml } from './certificateHtml';
import { CERTIFICATE } from './certificateText';

/** Opens the phone's print screen, which can also save the certificate as a PDF. */
export async function printCertificate(cert: CertificatePublic): Promise<void> {
  // expo-print throws on import when the installed app was built before it was added.
  if (!requireOptionalNativeModule('ExpoPrint')) throw new Error(CERTIFICATE.printUnavailable);
  const Print = await import('expo-print');
  await Print.printAsync({
    html: certificateHtml(cert),
    orientation: Print.Orientation.landscape,
    // A4 landscape at 72 points per inch (iOS page size; Android takes it from the print screen).
    width: 842,
    height: 595,
    margins: { top: 0, right: 0, bottom: 0, left: 0 },
  });
}
