import type { CSSProperties } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { backgroundImageRect, DEFAULT_APPEARANCE, resolveBackdrop, type AppearanceSettings } from '../../src/appearance';
import { DEFAULT_LABELS, DEFAULT_URL_LABELS, getContrastingColor } from '../../src/labels';
import type { Dial, SpeedDialData } from '../../src/speedDial';
import { DialLabels, updateLabelBackdrop } from './Labels';
import './appearance.scss';

export { AppearancePanel } from './AppearancePanel';

const backgroundSizes: Record<AppearanceSettings['backgroundFit'], string> = {
  cover: 'cover',
  contain: 'contain',
  stretch: '100% 100%',
  center: 'auto',
  tile: 'auto',
};

export function appearanceStyle(
  appearance?: AppearanceSettings,
  labels: NonNullable<SpeedDialData['labels']> = DEFAULT_LABELS,
  urlLabels: NonNullable<SpeedDialData['urlLabels']> = DEFAULT_URL_LABELS,
): CSSProperties {
  if (!appearance) return {};
  const { previewBacking, groupBackground, activeGroupBackground } = appearance;
  const above = [
    appearance.titlePosition === 'above' && labels.visible ? labels.size : 0,
    appearance.urlPosition === 'above' && urlLabels.visible ? urlLabels.size : 0,
  ].filter(Boolean);
  const captionOffset = above.length
    ? 7 + above.reduce((height, size) => height + size * 1.35 + 2, 0) + (above.length - 1) * 2
    : 0;
  return {
    '--dial-radius': `${appearance.tileRadius}px`,
    '--dial-border-width': appearance.tileBorder ? '1px' : '0',
    '--dial-shadow': appearance.tileShadow ? '0 5px 16px var(--shadow)' : 'none',
    '--dial-opacity': appearance.tileOpacity / 100,
    '--dial-preview-backing': previewBacking,
    '--dial-initial-color': previewBacking && getContrastingColor(previewBacking),
    '--dial-caption-offset': `${captionOffset}px`,
    '--group-custom-font': appearance.groupFont === 'system' ? undefined : appearance.groupFont,
    '--group-custom-size': `${appearance.groupFontSize}px`,
    '--group-custom-weight': appearance.groupBold ? 600 : 400,
    '--group-custom-background': groupBackground,
    '--group-custom-color': groupBackground && getContrastingColor(groupBackground),
    '--group-active-background': activeGroupBackground,
    '--group-active-color': activeGroupBackground && getContrastingColor(activeGroupBackground),
  };
}

export function DialBackdrop({ appearance = DEFAULT_APPEARANCE, background, groupBackground }: {
  appearance?: AppearanceSettings;
  background?: string;
  groupBackground?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { image, color, gradientEnd } = resolveBackdrop(appearance, background, groupBackground);
  const { theme, backgroundFit: fit, backgroundBlur: blur, backgroundDim: dim } = appearance;

  useLayoutEffect(() => {
    if (!ref.current) return;
    const frame = ref.current;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    const photo = image ? new Image() : undefined;
    const themeMedia = matchMedia('(prefers-color-scheme: light)');

    const sample = () => {
      const { clientWidth: width, clientHeight: height } = frame;
      if (!width || !height) return;

      // Repaint the same layers at low resolution for independent label samples.
      const scale = Math.min(1, 512 / Math.max(width, height));
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      context.scale(canvas.width / width, canvas.height / height);
      context.fillStyle = getComputedStyle(frame).backgroundColor;
      if (color && gradientEnd) {
        const gradient = context.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, gradientEnd);
        context.fillStyle = gradient;
      }
      context.fillRect(0, 0, width, height);

      if (photo?.complete && photo.naturalWidth && photo.naturalHeight) {
        context.filter = blur ? `blur(${blur * scale}px)` : 'none';
        if (fit === 'tile') {
          const pattern = context.createPattern(photo, 'repeat');
          if (pattern) {
            context.fillStyle = pattern;
            context.fillRect(0, 0, width, height);
          }
        } else {
          context.drawImage(photo, ...backgroundImageRect(fit, width, height, photo.naturalWidth, photo.naturalHeight));
        }
        context.filter = 'none';
      }
      if (dim) {
        context.fillStyle = `rgb(0 0 0 / ${dim}%)`;
        context.fillRect(0, 0, width, height);
      }
      updateLabelBackdrop(frame, { width, height, pixels: context.getImageData(0, 0, canvas.width, canvas.height) });
    };

    if (photo && image) {
      photo.onload = sample;
      photo.src = image;
    }
    const observer = new ResizeObserver(sample);
    observer.observe(frame);
    themeMedia.addEventListener('change', sample);
    return () => {
      if (photo) photo.onload = null;
      observer.disconnect();
      themeMedia.removeEventListener('change', sample);
    };
  }, [image, color, gradientEnd, theme, fit, blur, dim]);

  return (
    <div
      ref={ref}
      class="dial-backdrop"
      aria-hidden="true"
      style={{
        backgroundColor: color,
        backgroundImage: gradientEnd ? `linear-gradient(to right in srgb, ${color}, ${gradientEnd})` : undefined,
        '--backdrop-dim': dim / 100,
      }}
    >
      {image && (
        <div class="dial-backdrop-image" style={{
          backgroundImage: `url("${image}")`,
          backgroundSize: backgroundSizes[fit],
          backgroundRepeat: fit === 'tile' ? 'repeat' : 'no-repeat',
          backgroundPosition: fit === 'tile' ? '0 0' : 'center',
          filter: blur ? `blur(${blur}px)` : undefined,
        }} />
      )}
    </div>
  );
}

export function DialCardContent({ dial, data, sampleFavicon, refreshing }: {
  dial: Dial;
  data: SpeedDialData;
  sampleFavicon?: string;
  refreshing?: boolean;
}) {
  const appearance = data.appearance ?? DEFAULT_APPEARANCE;
  const caption = { title: dial.title, url: dial.url, labels: data.labels, urlLabels: data.urlLabels, appearance };
  let faviconSrc = sampleFavicon;
  if (!faviconSrc && appearance.faviconPosition !== 'hidden' && location.protocol === 'chrome-extension:') {
    const favicon = new URL('/_favicon/', location.origin);
    favicon.searchParams.set('pageUrl', dial.url);
    favicon.searchParams.set('size', '32');
    faviconSrc = favicon.href;
  }

  return (
    <>
      <DialLabels {...caption} position="above" />
      <div class="dial-preview" aria-hidden="true">
        {dial.preview
          ? <img src={dial.preview} alt="" loading="lazy" draggable={false} />
          : <span class="dial-initial">{Array.from(dial.title)[0].toUpperCase()}</span>}
        {appearance.faviconPosition !== 'hidden' && faviconSrc && (
          <img class="dial-favicon" data-position={appearance.faviconPosition} src={faviconSrc} alt="" loading="lazy" draggable={false} />
        )}
      </div>
      {refreshing && <span class="dial-preview-progress" aria-hidden="true" />}
      <DialLabels {...caption} position="below" />
    </>
  );
}
