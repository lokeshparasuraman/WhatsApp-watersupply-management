interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  align?: 'left' | 'center';
}

/**
 * Displays the authentic Sree Shakthi Packaged Drinking Water shield logo (transparent PNG)
 * paired with a clean typographic wordmark lockup in light and dark modes.
 */
export function BrandLogo({ size = 'sm', showSubtitle = false, align = 'left' }: BrandLogoProps) {
  const height = size === 'lg' ? 86 : size === 'md' ? 46 : 38;

  // In compact navbar headers, let the crisp transparent shield shine on its own without redundant plain text
  if (size === 'sm' && !showSubtitle) {
    return (
      <span
        className="ss-brand-lockup ss-brand-sm"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          lineHeight: 1,
          userSelect: 'none',
        }}
      >
        <img
          src="/brand/sree-shakthi-shield.png"
          alt="Sree Shakthi Packaged Drinking Water"
          style={{
            height,
            width: 'auto',
            display: 'block',
            filter: 'drop-shadow(0 2px 6px rgba(0, 113, 227, 0.28))',
          }}
        />
      </span>
    );
  }

  return (
    <span
      className={`ss-brand-lockup ss-brand-${size}`}
      style={{
        display: 'inline-flex',
        flexDirection: align === 'center' ? 'column' : 'row',
        alignItems: 'center',
        gap: size === 'lg' ? 10 : 12,
        textAlign: align === 'center' ? 'center' : 'left',
        lineHeight: 1,
        userSelect: 'none',
      }}
    >
      <img
        src="/brand/sree-shakthi-shield.png"
        alt="Sree Shakthi Packaged Drinking Water"
        style={{
          height,
          width: 'auto',
          display: 'block',
          flexShrink: 0,
          filter: 'drop-shadow(0 6px 14px rgba(0, 113, 227, 0.26))',
        }}
      />
      {showSubtitle && (
        <span
          style={{
            display: 'inline-flex',
            flexDirection: 'column',
            alignItems: align === 'center' ? 'center' : 'flex-start',
            gap: 4,
          }}
        >
          <span
            className="ss-brand-wordmark"
            style={{
              fontSize: size === 'lg' ? 18 : 15,
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
            }}
          >
            Sree <span className="ss-brand-accent">Shakthi</span>
          </span>
          <span
            className="ss-brand-sub"
            style={{
              fontSize: size === 'lg' ? 9 : 7.8,
              fontWeight: 600,
              letterSpacing: '0.15em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
            }}
          >
            Packaged Drinking Water
          </span>
        </span>
      )}
    </span>
  );
}
