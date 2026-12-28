import { Droplets } from 'lucide-react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  align?: 'left' | 'center';
}

/**
 * Reusable generic brand mark + wordmark lockup for the Waters platform.
 * Works cleanly on both light and dark surfaces.
 */
export function BrandLogo({ size = 'sm', showSubtitle = false, align = 'left' }: BrandLogoProps) {
  const iconBox = size === 'lg' ? 52 : size === 'md' ? 38 : 28;
  const iconSize = size === 'lg' ? 26 : size === 'md' ? 19 : 15;
  const titleSize = size === 'lg' ? 22 : size === 'md' ? 16 : 14.5;
  const subSize = size === 'lg' ? 9 : size === 'md' ? 7.8 : 6.8;

  return (
    <span
      className={`ss-brand-lockup ss-brand-${size}`}
      style={{
        display: 'inline-flex',
        flexDirection: align === 'center' ? 'column' : 'row',
        alignItems: 'center',
        gap: size === 'lg' ? 10 : 8,
        textAlign: align === 'center' ? 'center' : 'left',
        lineHeight: 1,
        userSelect: 'none',
      }}
    >
      <span
        style={{
          width: iconBox,
          height: iconBox,
          borderRadius: size === 'lg' ? 15 : 8,
          background: 'linear-gradient(135deg, #0071e3 0%, #38bdf8 100%)',
          color: '#ffffff',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          boxShadow: '0 4px 12px rgba(0, 113, 227, 0.25)',
        }}
      >
        <Droplets size={iconSize} strokeWidth={2.1} />
      </span>

      <span
        style={{
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems: align === 'center' ? 'center' : 'flex-start',
          gap: 3,
        }}
      >
        <span
          className="ss-brand-wordmark"
          style={{
            fontSize: titleSize,
            fontWeight: 700,
            letterSpacing: '-0.02em',
            whiteSpace: 'nowrap',
            lineHeight: 1.05,
          }}
        >
          Waters
        </span>
        {showSubtitle && (
          <span
            className="ss-brand-sub"
            style={{
              fontSize: subSize,
              fontWeight: 600,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
            }}
          >
            Packaged Drinking Water
          </span>
        )}
      </span>
    </span>
  );
}
