import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { DEFAULT_APPEARANCE } from '../../src/appearance';
import { startupGroup } from '../../src/behavior';
import { t } from '../../src/i18n';
import { DEFAULT_LAYOUT } from '../../src/layout';
import { isRasterDataUrl, type Dial, type SpeedDialData } from '../../src/speedDial';
import { appearanceStyle, DialBackdrop, DialCardContent } from '../newtab/Appearance';
import { HomeIcon } from '../newtab/HomeIcon';
import { DialLayout, workspaceLayoutStyle } from '../newtab/Layout';
import './livePreview.scss';

const SAMPLE_FAVICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAYAAABWdVznAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAA1SURBVChTY2AgB3TmnPiPjAmJ45TAJY5TApc4Tglc4nQAuKzGJY5TApc4Tglc4jglcImTBADQRK8BivP+uwAAAABJRU5ErkJggg==';

export function LivePreview({ data, section, groupId }: {
  data: SpeedDialData;
  section: string;
  groupId?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number; scale: number }>();
  const layout = data.layout ?? DEFAULT_LAYOUT;
  const closeUp = section === 'tiles' || section === 'labels' || section === 'groups';
  const previewLayout = closeUp ? {
    ...DEFAULT_LAYOUT,
    widthUnit: 'full' as const,
    ratio: layout.ratio,
    ratioWidth: layout.ratioWidth,
    ratioHeight: layout.ratioHeight,
    placeholders: false,
  } : layout;
  const sampleDials: Dial[] = [
    { id: 'notes', title: t('Notes', 'Заметки'), url: 'https://notes.example' },
    { id: 'books', title: t('Books', 'Книги'), url: 'https://books.example' },
    { id: 'photos', title: t('Photos', 'Фотографии'), url: 'https://photos.example' },
    { id: 'music', title: t('Music', 'Музыка'), url: 'https://music.example' },
    { id: 'calendar', title: t('Calendar', 'Календарь'), url: 'https://calendar.example' },
  ];
  const samples = closeUp ? sampleDials.slice(0, 2) : sampleDials;
  const appearance = data.appearance ?? DEFAULT_APPEARANCE;
  const group = groupId ? data.groups.find(({ id }) => id === groupId)
    : section === 'background' ? undefined : startupGroup(data.groups, data.behavior);
  const background = isRasterDataUrl(data.background) ? data.background : undefined;
  const groupBackground = isRasterDataUrl(group?.background) ? group?.background : undefined;

  useLayoutEffect(() => {
    const frame = frameRef.current!;

    function measure() {
      const { clientWidth: viewportWidth, clientHeight: viewportHeight } = document.documentElement;
      const width = closeUp ? frame.clientWidth : viewportWidth;
      if (!width || !viewportHeight || !frame.clientWidth) return;
      const scale = Math.min(1, frame.clientWidth / width);
      // Keep the editor reachable when the preview stacks on a tall, narrow screen.
      const height = Math.min(viewportHeight, Math.floor(Math.min(viewportHeight * 0.45, 360) / scale));
      setDimensions((previous) => previous?.width === width && previous.height === height && previous.scale === scale
        ? previous
        : { width, height, scale });
    }

    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [closeUp]);

  return (
    <figure class="live-preview">
      <figcaption>{t('Live preview', 'Предпросмотр')}</figcaption>
      <div class="live-preview-frame" ref={frameRef} style={{ height: dimensions && `${dimensions.height * dimensions.scale}px` }}>
        {dimensions && (
          <div class="workspace live-preview-page" data-dial-controls={appearance.dialControls} style={{
            ...appearanceStyle(appearance, data.labels, data.urlLabels),
            width: `${dimensions.width}px`,
            height: `${dimensions.height}px`,
            transform: `scale(${dimensions.scale})`,
          }}>
            <DialBackdrop appearance={appearance} background={background} groupBackground={groupBackground} />
            <div class="live-preview-content">
              <header class="home-header" aria-hidden="true">
                <div class="group-strip">
                  <div class="group-tabs">
                    <div class="group-tab" data-selected="">
                      <span class="group-tab-label">{group?.name ?? t('Home', 'Главная')}</span>
                      <span class="group-tab-menu"><HomeIcon name="more" /></span>
                    </div>
                    <div class="group-tab"><span class="group-tab-label">{t('Favorites', 'Избранное')}</span></div>
                  </div>
                  <span class="home-control"><HomeIcon name="plus" /></span>
                </div>
                <div class="home-actions">
                  <span class="home-control"><HomeIcon name="search" /></span>
                  <span class="home-control"><HomeIcon name="add-link" /></span>
                  <span class="home-control"><HomeIcon name="settings" /></span>
                </div>
              </header>
              <div class="dial-area" style={workspaceLayoutStyle(previewLayout)}>
                <DialLayout layout={previewLayout} dialCount={samples.length} preview>
                  {samples.map((dial) => (
                    <li key={dial.id} class="dial-card">
                      <div class="dial-link">
                        <DialCardContent dial={dial} data={data} sampleFavicon={SAMPLE_FAVICON} />
                      </div>
                      <span class="dial-edit" aria-hidden="true"><HomeIcon name="more" /></span>
                    </li>
                  ))}
                </DialLayout>
              </div>
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}
