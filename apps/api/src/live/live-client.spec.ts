import { liveClientOf } from './live.controller';

describe('liveClientOf', () => {
  it('trusts the mobile app header for android / ios only', () => {
    expect(liveClientOf('android', 'okhttp/4.12')).toBe('android');
    expect(liveClientOf('IOS', undefined)).toBe('ios');
    expect(liveClientOf('desktop', 'Mozilla/5.0 Chrome/140')).toBe('web');
  });

  it('recognises the desktop app by its user agent, everything else is the website', () => {
    expect(liveClientOf(undefined, 'Mozilla/5.0 Chrome/140 Electron/38 GIFSDesktop/1.0.0')).toBe('desktop');
    expect(liveClientOf(undefined, 'Mozilla/5.0 Chrome/140')).toBe('web');
    expect(liveClientOf(undefined, undefined)).toBe('web');
  });
});
