const React = require('react');
const { useEffect } = React;

/**
 * Inline SVG logo that uses the current accent color.
 * Replaces <img src="logo.svg"> so the logo adapts to theme changes.
 */
const LogoIcon = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 400 400" className={`${className} rounded-md`} xmlns="http://www.w3.org/2000/svg">
    <rect width="400" height="400" rx="64" className="fill-accent" />
    <g className="fill-accent-text">
      <path d="M62 310V90h76c42 0 68 24 68 60 0 28-16 48-42 56l50 104h-44l-46-98h-22v98H62zm40-134h32c20 0 32-12 32-30s-12-30-32-30h-32v60z" transform="translate(200,200) scale(-1,1) translate(-130,-200)" />
      <path d="M202 310V90h76c42 0 68 24 68 60 0 28-16 48-42 56l50 104h-44l-46-98h-22v98H202zm40-134h32c20 0 32-12 32-30s-12-30-32-30h-32v60z" />
    </g>
  </svg>
);

/**
 * TradeRaptor brand-preview mark: a friendly raptor head whose body follows the
 * theme accent. Mouth and teeth keep fixed colours so they read in both modes.
 */
const RaptorMark = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 120 120" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="TradeRaptor">
    <path d="M60 50 L 104 47 L 96 67 L 60 63 Z" fill="#4a1626" />
    <path d="M66 50 L 72 50 L 69 57 Z M78 49 L 84 49 L 81 56 Z M90 48 L 96 48 L 93 55 Z M70 63 L 76 64 L 73 58 Z M82 64 L 88 65 L 85 59 Z" fill="#f2f4f7" />
    <path className="fill-accent" d="M22 110 L 26 72 C 20 50, 32 26, 58 21 C 78 17, 98 24, 110 40 L 105 49 L 60 51 L 60 61 L 98 64 L 93 75 C 78 81, 62 81, 52 79 L 48 110 Z" />
    <circle cx="60" cy="35" r="5" fill="#0e1116" />
  </svg>
);

/**
 * Fetches /assets/img/logo.svg, replaces its fill colors with the current
 * accent color, and sets the result as the page favicon.
 */
const useThemeFavicon = (theme, customColors) => {
  useEffect(() => {
    const accent = customColors?.accent
      || (theme === 'light' ? '#10B981' : '#BFFF00');

    fetch('/assets/img/logo.svg')
      .then(r => r.text())
      .then(svgText => {
        // Replace all hex fill colors with the accent color
        const recolored = svgText.replace(/#[0-9a-fA-F]{6}/g, accent);
        const blob = new Blob([recolored], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);

        let link = document.querySelector("link[rel='icon']");
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.type = 'image/svg+xml';
        link.href = url;

        const shortcut = document.querySelector("link[rel='shortcut icon']");
        if (shortcut) shortcut.href = url;

        return () => URL.revokeObjectURL(url);
      });
  }, [theme, customColors?.accent]);
};

module.exports = { LogoIcon, RaptorMark, useThemeFavicon };
