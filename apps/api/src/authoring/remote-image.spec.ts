import { checkImageUrl, isPublicAddress, RemoteImageError, RemoteImageFetcher, sniffImageType } from './remote-image';

describe('thumbnail URL safety', () => {
  it.each(['10.0.0.5', '127.0.0.1', '169.254.169.254', '172.16.3.4', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::a00:1'])(
    'blocks %s',
    (address) => expect(isPublicAddress(address)).toBe(false),
  );

  it.each(['8.8.8.8', '13.232.1.1', '2606:4700:4700::1111'])('allows %s', (address) => expect(isPublicAddress(address)).toBe(true));

  it.each([
    ['http://example.com/a.png', /https/],
    ['https://user:pw@example.com/a.png', /user name/],
    ['https://example.com:8443/a.png', /port/],
    ['https://localhost/a.png', /private/],
    ['https://127.0.0.1/a.png', /private/],
    ['https://[::1]/a.png', /private/],
    ['not a url', /valid/],
  ])('rejects %s', (url, message) => {
    expect(() => checkImageUrl(url)).toThrow(RemoteImageError);
    expect(() => checkImageUrl(url)).toThrow(message);
  });

  it('never connects when the name resolves to a private address', async () => {
    const download = jest.fn();
    class PrivateDns extends RemoteImageFetcher {
      protected override async resolve(): Promise<never> {
        throw new RemoteImageError('Thumbnail URL points to a private or local address');
      }
      protected override download = download;
    }
    await expect(new PrivateDns().fetch('https://intranet.example.com/a.png')).rejects.toThrow(/private/);
    expect(download).not.toHaveBeenCalled();
  });
});

describe('sniffImageType', () => {
  it('recognises JPEG, PNG and WebP by their first bytes', () => {
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });

  it('rejects a web page or an SVG', () => {
    expect(sniffImageType(Buffer.from('<!doctype html><html>'))).toBeNull();
    expect(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });
});
