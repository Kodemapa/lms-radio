import { fillCertificateText, type CertificatePublic } from '@obgyn/types';
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { optionalFileUrl } from '../../config/env';
import { fonts } from '../../theme/tokens';
import { CERTIFICATE, certificateVars, certificateVerifyUrl } from './certificateText';

const INK = '#010211';
const GREY = '#4b5563';
const LIGHT_GREY = '#6b7280';

/**
 * The certificate itself, in A4 landscape proportions: the same design as the desktop
 * CertificateView (apps/web/src/components/certificate/certificate-view.tsx). Every size is a
 * percentage of the width (`u` = 1%), like the `cqw` units there. Always on white paper, in
 * dark mode too. The printed version is certificateHtml.ts: change both together.
 */
export function CertificateView({ cert, width }: { cert: CertificatePublic; width: number }) {
  const { template } = cert;
  const vars = certificateVars(cert);
  const fill = (text: string) => fillCertificateText(text, vars);
  const accent = template.accentColor;
  const logo = optionalFileUrl(template.logoAssetId);
  const u = width / 100;
  const text = (size: number, color: string, fontFamily: string = fonts.regular) => ({
    fontSize: size * u,
    lineHeight: size * u * 1.35,
    color,
    fontFamily,
    textAlign: 'center' as const,
  });
  const small = { ...text(1.2, LIGHT_GREY), textAlign: 'right' as const };

  return (
    <View style={[styles.frame, { width, minHeight: width / 1.414, borderColor: accent }]}>
      <View style={[styles.inner, { borderColor: accent, paddingHorizontal: 6 * u, paddingVertical: 4 * u }]}>
        <View
          style={[styles.circle, { width: 22 * u, height: 22 * u, borderRadius: 11 * u, top: -6 * u, right: -6 * u, backgroundColor: accent }]}
        />
        <View
          style={[styles.circle, { width: 26 * u, height: 26 * u, borderRadius: 13 * u, bottom: -8 * u, left: -8 * u, backgroundColor: accent }]}
        />

        <View style={[styles.centre, { gap: 0.8 * u }]}>
          {logo ? <Image source={{ uri: logo }} style={{ width: 40 * u, height: 8 * u }} resizeMode="contain" /> : null}
          {template.issuerName ? <Text style={text(2.2, accent, fonts.semibold)}>{template.issuerName}</Text> : null}
          {template.issuerTagline ? <Text style={text(1.3, LIGHT_GREY)}>{template.issuerTagline}</Text> : null}
        </View>

        <View style={[styles.centre, { gap: 1.2 * u, marginVertical: 2 * u }]}>
          <Text
            accessibilityRole="header"
            style={[text(3.6, accent, fonts.bold), { letterSpacing: 0.54 * u, textTransform: 'uppercase' }]}
          >
            {fill(template.heading)}
          </Text>
          {template.preamble ? <Text style={text(1.8, GREY)}>{fill(template.preamble)}</Text> : null}
          <View style={[styles.name, { paddingHorizontal: 4 * u, paddingBottom: 0.6 * u }]}>
            <Text style={text(4.4, INK, fonts.semibold)}>{cert.learnerName}</Text>
          </View>
          {template.body ? <Text style={text(1.8, GREY)}>{fill(template.body)}</Text> : null}
          <Text style={[text(2.8, INK, fonts.semibold), { maxWidth: '80%' }]}>{cert.courseTitle}</Text>
        </View>

        <View style={{ gap: 1.5 * u }}>
          {template.signatories.length > 0 ? (
            <View style={[styles.signatories, { columnGap: 6 * u, rowGap: u }]}>
              {template.signatories.map((s, i) => {
                const signature = optionalFileUrl(s.signatureAssetId);
                return (
                  <View key={`${s.name}-${i}`} style={[styles.centre, { minWidth: 18 * u }]}>
                    {signature ? (
                      <Image source={{ uri: signature }} style={{ width: 18 * u, height: 5 * u }} resizeMode="contain" />
                    ) : (
                      <View style={{ height: 5 * u }} />
                    )}
                    <View style={[styles.signLine, { paddingTop: 0.4 * u }]}>
                      <Text style={text(1.5, INK, fonts.semibold)}>{s.name}</Text>
                    </View>
                    <Text style={text(1.2, LIGHT_GREY)}>{s.designation}</Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          <View style={[styles.footer, { gap: 2 * u }]}>
            <Text style={[text(1.2, LIGHT_GREY), styles.footerNote]}>
              {template.footerNote ? fill(template.footerNote) : ''}
            </Text>
            <View style={styles.footerMeta}>
              <Text style={small}>{CERTIFICATE.issued(vars.issuedDate)}</Text>
              <Text style={small}>{CERTIFICATE.serial(cert.serial)}</Text>
              <Text style={small}>{CERTIFICATE.verifyAt(certificateVerifyUrl(cert.serial))}</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Two thin borders stand in for the web's 10px "double" border.
  frame: { backgroundColor: '#ffffff', borderWidth: 2, padding: 3 },
  inner: { flex: 1, borderWidth: 2, overflow: 'hidden', justifyContent: 'space-between' },
  circle: { position: 'absolute', opacity: 0.1 },
  centre: { alignItems: 'center' },
  name: { borderBottomWidth: 2, borderBottomColor: '#d1d5db' },
  signatories: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'center' },
  signLine: { alignSelf: 'stretch', borderTopWidth: 1, borderTopColor: '#9ca3af' },
  footer: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  footerNote: { flex: 1, textAlign: 'left' },
  footerMeta: { maxWidth: '60%' },
});
