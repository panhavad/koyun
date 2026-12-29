/** Full screen and "install as an app", which differ on almost every phone. */
const ua = navigator.userAgent, root = document.documentElement;
export const ios = /iPhone|iPod|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
/** Browsers inside chat and social apps can neither go full screen nor install anything. */
export const boxed = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Telegram|TikTok|musical_ly|MicroMessenger/i.test(ua);
/** Read once at start: later on, ordinary full screen would look the same as an installed app. */
export const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches || navigator.standalone === true;

/** A phone rather than a tablet or a touch-screen laptop. */
export const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

const now = () => document.fullscreenElement || document.webkitFullscreenElement;
export const isFull = () => !!now();
/** iPhones have no full screen for web pages, only for videos. */
export const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled ?? true);

/** Must run directly inside a tap. Resolves to false when the browser refuses. */
export async function toggleFull() {
  if (now()) { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); return true; }
  if (!canFull) return false;
  try { if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' }); else root.webkitRequestFullscreen(); return true; } catch { return false; }
}

let offer = null;
export const events = new EventTarget();
const tell = detail => events.dispatchEvent(new CustomEvent('change', { detail }));
addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; tell(); });
addEventListener('appinstalled', () => { offer = null; tell('installed'); });
export const canPrompt = () => !!offer;
/** Shows the browser's own install window. Resolves to true once accepted. */
export async function promptInstall() { const o = offer; offer = null; o.prompt(); const ok = (await o.userChoice).outcome === 'accepted'; tell(ok ? 'installed' : ''); return ok; }

if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
