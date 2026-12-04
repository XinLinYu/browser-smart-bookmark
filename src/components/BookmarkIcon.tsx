import { useState } from 'react';
import { getMonogramBadge, resolveFaviconSrc } from '../infra/favicon';

interface BookmarkIconProps {
  readonly url: string;
  readonly title: string;
  readonly cachedFavicons: Record<string, string>;
  readonly isFirefox: boolean;
  readonly size?: number;
}

export function BookmarkIcon({
  url,
  title,
  cachedFavicons,
  isFirefox,
  size = 16,
}: BookmarkIconProps) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : resolveFaviconSrc(url, cachedFavicons, isFirefox);

  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-[4px] object-contain"
      />
    );
  }

  const badge = getMonogramBadge(url, title);
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: badge.color,
        fontSize: Math.max(9, Math.round(size * 0.62)),
      }}
      className="shrink-0 inline-flex items-center justify-center rounded-[4px] font-semibold text-white leading-none select-none"
    >
      {badge.letter}
    </span>
  );
}
