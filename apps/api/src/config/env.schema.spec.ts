import { validateEnv } from './env.schema';

const base = {
  DATABASE_URL: 'postgresql://x',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  OTP_SECRET: 'b'.repeat(32),
  MEDIA_SIGNING_SECRET: 'c'.repeat(32),
};

describe('validateEnv', () => {
  it('accepts optional 2Factor settings and defaults the approved OTP template name', () => {
    const defaults = validateEnv({ ...base });
    expect(defaults.TWOFACTOR_API_KEY).toBeUndefined();
    expect(defaults.TWOFACTOR_OTP_TEMPLATE).toBe('OTP1');
    expect(
      validateEnv({
        ...base,
        TWOFACTOR_API_KEY: ' test-key ',
        TWOFACTOR_OTP_TEMPLATE: ' ApprovedTemplate ',
      }),
    ).toMatchObject({
      TWOFACTOR_API_KEY: 'test-key',
      TWOFACTOR_OTP_TEMPLATE: 'ApprovedTemplate',
    });
  });

  it('no longer knows a fixed development sign-in code', () => {
    expect(validateEnv({ ...base, DEV_FIXED_OTP: '123456' })).not.toHaveProperty('DEV_FIXED_OTP');
  });

  it('defaults DEV_UNLOCK_LESSONS to off and refuses it in production', () => {
    expect(validateEnv({ ...base }).DEV_UNLOCK_LESSONS).toBe(false);
    expect(validateEnv({ ...base, DEV_UNLOCK_LESSONS: 'true' }).DEV_UNLOCK_LESSONS).toBe(true);
    expect(() =>
      validateEnv({ ...base, NODE_ENV: 'production', STORAGE_DRIVER: 's3', S3_BUCKET: 'b', DEV_UNLOCK_LESSONS: 'true' }),
    ).toThrow(/DEV_UNLOCK_LESSONS: must not be set in production/);
  });

  it('refuses the clearkey DRM adapter in production', () => {
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        STORAGE_DRIVER: 's3',
        S3_BUCKET: 'b',
        DRM_PROVIDER: 'clearkey',
        DRM_KEY_ENCRYPTION_KEY: 'd'.repeat(32),
      }),
    ).toThrow(/DRM_PROVIDER/);
  });

  it('needs a key-encryption key once DRM is on', () => {
    expect(() => validateEnv({ ...base, DRM_PROVIDER: 'clearkey' })).toThrow(/DRM_KEY_ENCRYPTION_KEY/);
  });

  it('needs the Razorpay key id and secret together (payments stay off without both)', () => {
    expect(validateEnv({ ...base }).RAZORPAY_KEY_ID).toBeUndefined();
    expect(() => validateEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_x' })).toThrow(/RAZORPAY_KEY_SECRET/);
    expect(validateEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'secret' })).toMatchObject({ RAZORPAY_KEY_ID: 'rzp_test_x' });
  });
});
