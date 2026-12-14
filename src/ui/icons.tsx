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
export const IconPlus = () => (<S><path d="M12 5v14M5 12h14" /></S>);
export const IconMinus = () => (<S><path d="M5 12h14" /></S>);
export const IconDownload = () => (
  <S><path d="M12 3v12M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19h14" /></S>
);
export const IconHelp = () => (
  <S><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.01" /></S>
);
export const IconKeyboard = () => (
  <S><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10" /></S>
);
export const IconCursor = () => (<S><path d="m5 3 14 7-6 2-2 6z" /></S>);
export const IconDist = () => (
  <S><path d="M4 17 20 7" /><path d="M3 14v6M21 4v6" /><circle cx="4" cy="17" r="1.6" /><circle cx="20" cy="7" r="1.6" /></S>
);
export const IconPath = () => (
  <S><path d="M3 18 9 8l6 7 6-10" /><circle cx="3" cy="18" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="15" cy="15" r="1.4" /><circle cx="21" cy="5" r="1.4" /></S>
);
export const IconArea = () => (
  <S><path d="M4 6h11l5 7-6 7H6z" /><path d="M8 10l7 7M8 14l3 3M11 9l6 6" stroke-width="1.2" /></S>
);
export const IconAngle = () => (
  <S><path d="M20 19H4l11-14" /><path d="M10 19a6 6 0 0 0-1.6-4.2" /></S>
);
export const IconRadius = () => (
  <S><circle cx="12" cy="12" r="8.5" /><path d="M12 12l6-6" /><circle cx="12" cy="12" r="1.3" /></S>
);
export const IconPhone = () => (<S><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></S>);
export const IconMonitor = () => (<S><rect x="2.5" y="4" width="19" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></S>);
export const IconSend = () => (<S><path d="M21 3 10 14" /><path d="M21 3 14 21l-4-7-7-4z" /></S>);
export const IconFile = () => (<S><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></S>);
export const IconSpark = () => (<S><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /></S>);
export const IconMagnet = () => (<S><path d="M6 3v8a6 6 0 0 0 12 0V3" /><path d="M6 7h4M14 7h4" /></S>);
export const IconCopy = () => (<S><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></S>);
export const IconCamera = () => (<S><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></S>);

/* ------------------------------ PiCAD Pro: lệnh vẽ / sửa ------------------------------ */
export const IconPen = () => (
  <S><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /><path d="m14.5 6.5 3 3" /></S>
);
export const IconLine = () => (
  <S><path d="M5 19 19 5" /><circle cx="5" cy="19" r="1.6" /><circle cx="19" cy="5" r="1.6" /></S>
);
export const IconPline = () => (
  <S><path d="M3 18 8 8l6 8 6-10" /><circle cx="3" cy="18" r="1.4" /><circle cx="20" cy="6" r="1.4" /></S>
);
export const IconRect = () => (
  <S><rect x="4" y="6" width="16" height="12" rx="0.5" /></S>
);
export const IconCircle = () => (
  <S><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="0.8" /></S>
);
export const IconArc = () => (
  <S><path d="M4 18A14 14 0 0 1 20 8" /><circle cx="4" cy="18" r="1.4" /><circle cx="20" cy="8" r="1.4" /></S>
);
export const IconText = () => (
  <S><path d="M5 7V5h14v2M12 5v14M9 19h6" /></S>
);
export const IconDim = () => (
  <S><path d="M4 5v10M20 5v10M4 9h16" /><path d="m7 7-3 2 3 2M17 7l3 2-3 2" /><path d="M9 19h6" /></S>
);
export const IconDimAli = () => (
  <S><path d="M4 20 18 6" /><path d="m3 13 3 3M14 3l3 3" /><path d="M5 14 15 4" /></S>
);
export const IconMove = () => (
  <S><path d="M12 3v18M3 12h18" /><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></S>
);
export const IconDup = () => (
  <S><rect x="9" y="9" width="11" height="11" rx="1.5" /><path d="M6 15H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1" /></S>
);
export const IconRotate = () => (
  <S><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 4v5h-5" /></S>
);
export const IconMirror = () => (
  <S><path d="M12 3v18" stroke-dasharray="2 2.5" /><path d="M9 7 3 17h6zM15 7l6 10h-6z" /></S>
);
export const IconScale = () => (
  <S><rect x="3" y="13" width="8" height="8" rx="1" /><path d="M8 4h12v12" stroke-dasharray="2 2.5" /><path d="m12 12 7-7M14 5h5v5" /></S>
);
export const IconOffset = () => (
  <S><path d="M4 16c4-9 12-9 16 0" /><path d="M7 20c3-6 7-6 10 0" /></S>
);
export const IconTrim = () => (
  <S><path d="M4 12h5M15 12h5" /><path d="M9 12h6" stroke-dasharray="1.5 2.5" /><path d="M9 4v16M15 4v16" /></S>
);
export const IconExtend = () => (
  <S><path d="M19 4v16" /><path d="M4 12h8" /><path d="M12 12h7" stroke-dasharray="1.5 2.5" /><path d="m15 9 3 3-3 3" /></S>
);
export const IconExplode = () => (
  <S><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" /></S>
);
export const IconRedo = () => (
  <S><path d="m15 14 5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></S>
);
export const IconOrtho = () => (
  <S><path d="M5 4v15h15" /><path d="M5 13h6v6" /></S>
);
export const IconBox = () => (
  <S><rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2.5" /><path d="m10 10 5 2-2 1 2 3" /></S>
);
export const IconNew = () => (
  <S><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M12 11v6M9 14h6" /></S>
);
export const IconPolygon = () => (
  <S><path d="M12 3 20.5 9.2 17.3 19.5H6.7L3.5 9.2z" /></S>
);
export const IconFillet = () => (
  <S><path d="M4 20V11a7 7 0 0 1 7-7h9" /><path d="M4 4h3M4 4v3" stroke-dasharray="1.5 2.5" /></S>
);
export const IconSave = () => (
  <S><path d="M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" /><path d="M8 4v5h7V4M7 20v-6h10v6" /></S>
);
export const IconZoomIn = () => (
  <S><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2M8.5 11h5M11 8.5v5" /></S>
);
export const IconZoomOut = () => (
  <S><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2M8.5 11h5" /></S>
);
export const IconStretch = () => (
  <S><rect x="3" y="8" width="9" height="8" rx="1" stroke-dasharray="2.5 2" /><path d="M12 8h5v8h-5" /><path d="M17 12h4M19 10l2 2-2 2" /></S>
);
export const IconArray = () => (
  <S><rect x="3" y="3" width="5" height="5" /><rect x="10" y="3" width="5" height="5" /><rect x="17" y="3" width="4" height="5" /><rect x="3" y="10" width="5" height="5" /><rect x="10" y="10" width="5" height="5" /><rect x="17" y="10" width="4" height="5" /><rect x="3" y="17" width="5" height="4" /><rect x="10" y="17" width="5" height="4" /></S>
);
export const IconHatch = () => (
  <S><rect x="3.5" y="3.5" width="17" height="17" rx="1" /><path d="M3.5 12 12 3.5M3.5 20.5l17-17M12 20.5l8.500-8.500M3.500 16.2l12.700-12.700M7.800 20.500 20.500 7.800" /></S>
);
export const IconMatch = () => (
  <S><path d="M4 4h9v5H4z" /><path d="M13 6.500h4V12h-6v3" /><rect x="9.500" y="15" width="3" height="6" rx="1" /></S>
);
export const IconDimRad = () => (
  <S><circle cx="10" cy="13" r="7" /><path d="M10 13 15 8M15 8l5-5" /><path d="m15 8-.3 3M15 8l-3 .3" /></S>
);
export const IconDimDia = () => (
  <S><circle cx="12" cy="12" r="7.500" /><path d="M5 19 19 5" /><path d="m6.700 17.300.3-3M6.700 17.300l3-.3M17.300 6.700l-3 .3M17.300 6.700l-.3 3" /></S>
);
export const IconDimAng = () => (
  <S><path d="M4 19h16M4 19 15 5" /><path d="M13 19a9 9 0 0 0-3.300-7" /></S>
);
export const IconDimCont = () => (
  <S><path d="M3 9v10M10 9v10M21 9v10" /><path d="M3 12h7M10 12h11" /><path d="m5 10.500-2 1.500 2 1.500M8 10.500l2 1.500-2 1.500M19 10.500l2 1.500-2 1.500" /></S>
);
export const IconLeader = () => (
  <S><path d="M4 19 12 8h8" /><path d="m4 19 1-4.200M4 19l4-1.600" /></S>
);
export const IconPaste = () => (
  <S><rect x="5" y="4.500" width="14" height="16" rx="2" /><rect x="9" y="2.500" width="6" height="4" rx="1" /><path d="M9 11h6M9 15h6" /></S>
);
export const IconCut = () => (
  <S><circle cx="6" cy="18" r="2.500" /><circle cx="18" cy="18" r="2.500" /><path d="M7.800 16.200 18 4M16.200 16.200 6 4" /></S>
);
export const IconProps = () => (
  <S><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></S>
);
export const IconPrint = () => (
  <S><path d="M7 8V3.500h10V8" /><rect x="3.500" y="8" width="17" height="8.500" rx="1.500" /><rect x="7" y="13.500" width="10" height="7" /></S>
);
export const IconTextEdit = () => (
  <S><path d="M4 6V4h10v2M9 4v12M7 16h4" /><path d="m14 20 1-3.500 5-5 2.500 2.500-5 5z" /></S>
);
export const IconDimStyle = () => (
  <S><path d="M3 7v10M21 7v10M3 12h18" /><path d="m5.500 10-2.500 2 2.500 2M18.500 10l2.500 2-2.500 2" /><path d="M9 19h6" /></S>
);
export const IconPolar = () => (
  <S><path d="M4 20h16M4 20 18 6" /><path d="M12 20a8 8 0 0 0-2.300-5.700" /></S>
);

/** Biểu tượng tạo nhanh từ một hay nhiều đường path. */
export const pathIcon = (...d: string[]) => () => <S>{d.map((x) => <path d={x} />)}</S>;
export const IconCmd = pathIcon('M5 7l5 5-5 5', 'M12 17h7');
