export type MobileOS = 'ios' | 'android' | 'other';

/**
 * Detects iPhone / iPad / iPod (including iPadOS 13+ desktop UA) and Android devices.
 * Used exclusively to gate the native lock-screen-compatible audio/podcast player on mobile.
 */
export function detectMobileOS(): MobileOS {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;

  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (platform === 'MacIntel' && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export function isPhoneOrTabletOS(): boolean {
  const os = detectMobileOS();
  return os === 'ios' || os === 'android';
}
