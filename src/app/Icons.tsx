import type { ReactNode } from 'react';

/** 線の太さを揃えたアイコン（装飾。名前はボタン側の aria-label で与える） */
function Svg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const IconBack = () => (
  <Svg>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);
export const IconShelf = () => (
  <Svg>
    <path d="M5 4.5h3.2v15H5zM10.2 4.5h3.2v15h-3.2z" />
    <path d="M15.6 5.6l3-.8 3 13.9-3 .8z" />
  </Svg>
);
export const IconType = () => (
  <Svg>
    <path d="M4 6.5V5h11v1.5M9.5 5v14M7.5 19h4" />
    <path d="M14.5 12.5V11.5h6v1M17.5 11.5V19M16.3 19h2.4" />
  </Svg>
);
export const IconBookmark = ({ filled }: { filled?: boolean }) => (
  <Svg>
    <path d="M7 4.5h10v15l-5-3.6-5 3.6z" fill={filled ? 'currentColor' : 'none'} />
  </Svg>
);
export const IconDown = () => (
  <Svg>
    <path d="M12 5v14M6.5 13.5L12 19l5.5-5.5" />
  </Svg>
);
export const IconUp = () => (
  <Svg>
    <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5" />
  </Svg>
);
export const IconToc = () => (
  <Svg>
    <path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" />
  </Svg>
);
export const IconShare = () => (
  <Svg>
    <path d="M12 15V4M8 7.5L12 3.5l4 4" />
    <path d="M7 10.5H5.5v9h13v-9H17" />
  </Svg>
);
export const IconClose = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const IconSearch = () => (
  <Svg>
    <circle cx="11" cy="11" r="6" />
    <path d="M15.5 15.5L20 20" />
  </Svg>
);
export const IconComment = () => (
  <Svg>
    <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-7.5L7 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z" />
  </Svg>
);
export const IconQuote = () => (
  <Svg>
    <path d="M5 19.5h14" />
    <path d="M7 15.5l8.5-8.5 2 2L9 17.5H7z" />
  </Svg>
);
export const IconPerson = () => (
  <Svg>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 19.5c.8-3.4 3.6-5.5 7-5.5s6.2 2.1 7 5.5" />
  </Svg>
);
export const IconPen = () => (
  <Svg>
    <path d="M4.5 19.5l1-4.2L15.8 5a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.7 18.5z" />
    <path d="M13.8 7l3.2 3.2" />
  </Svg>
);
export const IconFlag = () => (
  <Svg>
    <path d="M6 20.5V4.5M6 5h11l-2.2 4L17 13H6" />
  </Svg>
);
export const IconMore = () => (
  <Svg>
    <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth={2.6} />
  </Svg>
);
