/** Biểu tượng nét mảnh (SVG nội tuyến). */
import type { JSX } from 'preact';

const S = (p: { children: JSX.Element | JSX.Element[]; size?: number }) => (
  <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {p.children}
  </svg>
);

export const IconOpen = () => (
  <S><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v5M9.5 13.5 12 11l2.5 2.5" /></S>
);
export const IconRuler = () => (
  <S><path d="M3 17 17 3l4 4L7 21z" /><path d="m7 13 2 2M10 10l2 2M13 7l2 2" /></S>
);
export const IconLayers = () => (
  <S><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></S>
);
export const IconFit = () => (
  <S><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /><rect x="8" y="8" width="8" height="8" rx="1" /></S>
);
export const IconMore = () => (
  <S><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></S>
);
export const IconSearch = () => (
  <S><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></S>
);
export const IconClose = () => (
  <S><path d="M6 6l12 12M18 6 6 18" /></S>
);
export const IconBack = () => (
  <S><path d="M15 5 8 12l7 7" /></S>
);
export const IconUndo = () => (
  <S><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></S>
);
export const IconCheck = () => (
  <S><path d="m5 12 5 5 9-10" /></S>
);
export const IconPin = () => (
  <S><circle cx="12" cy="12" r="3" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></S>
);
export const IconTrash = () => (
  <S><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></S>
);
export const IconShare = () => (
  <S><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></S>
);
export const IconSettings = () => (
  <S><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></S>
);
export const IconInfo = () => (
  <S><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></S>
);
export const IconList = () => (
  <S><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></S>
);
export const IconEye = () => (
  <S><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></S>
);
export const IconHome = () => (
  <S><path d="m3 11 9-7 9 7" /><path d="M5 10v10h14V10" /></S>
);
