/** True on phones and tablets, so mobile-only controls do not show on desktop. */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (typeof uaData?.mobile === 'boolean') return uaData.mobile;
  const agent = (navigator.userAgent ?? '').toLowerCase();
  if (/android|iphone|ipad|ipod|mobile|iemobile|opera mini|webos|blackberry/.test(agent)) {
    return true;
  }
  // iPadOS 13 and later send a desktop Safari user agent, but have a touch screen.
  return /macintosh/.test(agent) && navigator.maxTouchPoints > 1;
}
