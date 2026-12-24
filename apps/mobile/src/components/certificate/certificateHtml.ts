import { fillCertificateText, type CertificatePublic } from '@obgyn/types';
import { optionalFileUrl } from '../../config/env';
import { CERTIFICATE, certificateVars, certificateVerifyUrl } from './certificateText';

/** Names, titles and template text are typed by people: never let them become markup. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * One A4 landscape page for printing or saving as PDF: the same design and sizes as the
 * desktop CertificateView. The on-screen version is CertificateView.tsx: change both together.
 */
export function certificateHtml(cert: CertificatePublic): string {
  const { template } = cert;
  const vars = certificateVars(cert);
  const fill = (text: string) => escapeHtml(fillCertificateText(text, vars));
  const accent = escapeHtml(template.accentColor);
  const img = (assetId: string | null, height: string) => {
    const url = optionalFileUrl(assetId);
    return url ? `<img src="${escapeHtml(url)}" alt="" style="height:${height}">` : '';
  };
  const p = (className: string, html: string) => (html ? `<p class="${className}">${html}</p>` : '');

  const signatories = template.signatories
    .map(
      (s) => `<div class="sign">
        ${img(s.signatureAssetId, '5cqw') || '<span style="height:5cqw"></span>'}
        <span class="sign-name">${escapeHtml(s.name)}</span>
        <span class="sign-role">${escapeHtml(s.designation)}</span>
      </div>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(cert.serial)}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Inter, Roboto, "Helvetica Neue", Arial, sans-serif; color: #010211; background: #fff; }
  article { position: relative; width: 100%; aspect-ratio: 1.415; overflow: hidden; text-align: center;
    border: 10px double ${accent}; container-type: inline-size; break-inside: avoid; }
  .circle { position: absolute; border-radius: 50%; opacity: .1; background: ${accent}; }
  .page { position: relative; height: 100%; display: flex; flex-direction: column; align-items: center;
    justify-content: space-between; padding: 4cqw 6cqw; }
  header, .main { display: flex; flex-direction: column; align-items: center; }
  header { gap: .8cqw; } .main { gap: 1.2cqw; }
  img { width: auto; max-width: 40cqw; object-fit: contain; }
  .issuer { font-size: 2.2cqw; font-weight: 600; color: ${accent}; }
  .tagline { font-size: 1.3cqw; color: #6b7280; }
  h1 { font-size: 3.6cqw; font-weight: 700; text-transform: uppercase; letter-spacing: .15em; color: ${accent}; }
  .line { font-size: 1.8cqw; color: #4b5563; }
  .name { border-bottom: 2px solid #d1d5db; padding: 0 4cqw .6cqw; font-size: 4.4cqw; font-weight: 600; line-height: 1.25; }
  .course { max-width: 80%; font-size: 2.8cqw; font-weight: 600; line-height: 1.25; }
  footer { width: 100%; display: flex; flex-direction: column; gap: 1.5cqw; }
  .signs { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: center; gap: 1cqw 6cqw; }
  .sign { min-width: 18cqw; display: flex; flex-direction: column; align-items: center; }
  .sign-name { width: 100%; border-top: 1px solid #9ca3af; padding-top: .4cqw; font-size: 1.5cqw; font-weight: 600; }
  .sign-role { font-size: 1.2cqw; color: #6b7280; }
  .meta { display: flex; align-items: flex-end; justify-content: space-between; gap: 1cqw; font-size: 1.2cqw; color: #6b7280; }
  .meta div:first-child { text-align: left; } .meta div:last-child { text-align: right; }
</style>
</head>
<body>
<article>
  <div class="circle" style="width:22cqw;height:22cqw;top:-6cqw;right:-6cqw"></div>
  <div class="circle" style="width:26cqw;height:26cqw;bottom:-8cqw;left:-8cqw"></div>
  <div class="page">
    <header>
      ${img(template.logoAssetId, '8cqw')}
      ${p('issuer', escapeHtml(template.issuerName ?? ''))}
      ${p('tagline', escapeHtml(template.issuerTagline ?? ''))}
    </header>
    <div class="main">
      <h1>${fill(template.heading)}</h1>
      ${p('line', fill(template.preamble))}
      <p class="name">${escapeHtml(cert.learnerName)}</p>
      ${p('line', fill(template.body))}
      <p class="course">${escapeHtml(cert.courseTitle)}</p>
    </div>
    <footer>
      ${signatories ? `<div class="signs">${signatories}</div>` : ''}
      <div class="meta">
        <div>${fill(template.footerNote ?? '')}</div>
        <div>
          <p>${escapeHtml(CERTIFICATE.issued(vars.issuedDate))}</p>
          <p>${escapeHtml(CERTIFICATE.serial(cert.serial))}</p>
          <p>${escapeHtml(CERTIFICATE.verifyAt(certificateVerifyUrl(cert.serial)))}</p>
        </div>
      </div>
    </footer>
  </div>
</article>
</body>
</html>`;
}
