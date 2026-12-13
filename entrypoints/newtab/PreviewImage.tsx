import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../src/i18n';
import {
  FULL_PREVIEW_CROP, PREVIEW_IMAGE_TYPES, fetchPreviewImage, validatePreviewImage, type PreviewCrop,
} from '../../src/previewImage';
import { findSiteArtwork, googleImagesUrl, type SiteArtwork } from '../../src/siteArtwork';
import { parseDialUrl } from '../../src/speedDial';
import './preview.scss';

export interface PreviewDraft {
  source: Blob;
  crop: PreviewCrop;
  existing?: boolean;
}

interface PreviewImageProps {
  current?: string;
  draft?: PreviewDraft;
  loading: boolean;
  disabled: boolean;
  siteUrl?: string;
  onArtworkSelected?: () => void;
  onChange: (draft?: PreviewDraft) => void;
  onLoading: (loading: boolean) => void;
}

const SIDES = [
  { side: 'left', opposite: 'right', label: ['Left', 'Слева'] },
  { side: 'right', opposite: 'left', label: ['Right', 'Справа'] },
  { side: 'top', opposite: 'bottom', label: ['Top', 'Сверху'] },
  { side: 'bottom', opposite: 'top', label: ['Bottom', 'Снизу'] },
] as const;

const ARTWORK_LABELS = {
  chrome: ['Icon from Chrome', 'Значок из Chrome'],
  og: ['Open Graph image', 'Изображение Open Graph'],
  twitter: ['Twitter image', 'Изображение Twitter'],
  icon: ['Site icon', 'Значок сайта'],
} as const;

function ArtworkOption({ artwork, disabled, onSelect }: {
  artwork: SiteArtwork;
  disabled: boolean;
  onSelect: () => void;
}) {
  const [url, setUrl] = useState<string>();
  const [en, ru] = ARTWORK_LABELS[artwork.kind];
  useLayoutEffect(() => {
    const url = URL.createObjectURL(artwork.image);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [artwork.image]);

  return (
    <button class="button secondary site-artwork-option" type="button" disabled={disabled} onClick={onSelect}>
      {url && <img src={url} alt="" />}
      <span>{t(en, ru)}</span>
    </button>
  );
}

export function PreviewImage({ current, draft, loading, disabled, siteUrl, onArtworkSelected, onChange, onLoading }: PreviewImageProps) {
  const [address, setAddress] = useState('');
  const [sourceUrl, setSourceUrl] = useState<string>();
  const [error, setError] = useState('');
  const [artwork, setArtwork] = useState<{ page: string; results?: SiteArtwork[] }>();
  const lookup = useRef<AbortController | undefined>(undefined);
  const source = draft?.source;
  const site = siteUrl === undefined ? undefined : parseDialUrl(siteUrl);
  const siteAddress = site?.href;
  const currentArtwork = artwork?.page === siteAddress ? artwork : undefined;

  useLayoutEffect(() => {
    setArtwork(undefined);
    return () => lookup.current?.abort();
  }, [siteAddress]);

  useLayoutEffect(() => {
    if (!source) {
      setSourceUrl(undefined);
      return;
    }
    const url = URL.createObjectURL(source);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [source]);

  async function searchArtwork(page: URL) {
    lookup.current?.abort();
    const request = new AbortController();
    lookup.current = request;
    setArtwork({ page: page.href });
    const results = await findSiteArtwork(page, request.signal).catch(() => []);
    if (!request.signal.aborted) setArtwork({ page: page.href, results });
  }

  async function load(getImage: () => Blob | Promise<Blob>, existing = false) {
    onLoading(true);
    setError('');
    try {
      const source = await getImage();
      onChange({ source, crop: FULL_PREVIEW_CROP, existing });
    } catch (error) {
      setError(error instanceof Error && error.name === 'Error'
        ? error.message
        : t('Could not read the image. Check the address and access to the site.',
          'Не удалось прочитать изображение. Проверьте адрес и доступ к сайту.'));
    } finally {
      onLoading(false);
    }
  }

  return (
    <div class="preview-image">
      {site && (
        <div class="actions">
          <button type="button" class="button secondary"
            disabled={disabled || loading || (currentArtwork !== undefined && currentArtwork.results === undefined)}
            onClick={() => void searchArtwork(site)}>{t('Find site images', 'Найти изображения сайта')}</button>
          <a class="button secondary" href={googleImagesUrl(site)} target="_blank" rel="noopener noreferrer">
            {t('Search Google Images', 'Поиск в Google Картинках')}
          </a>
        </div>
      )}
      {currentArtwork && currentArtwork.results === undefined && (
        <p class="status" role="status">{t('Looking for site images…', 'Ищем изображения сайта…')}</p>
      )}
      {currentArtwork?.results?.length === 0 && (
        <p class="status" role="status">{t('No site images found.', 'Изображения сайта не найдены.')}</p>
      )}
      {currentArtwork?.results && currentArtwork.results.length > 0 && (
        <div class="site-artwork-results" role="group" aria-label={t('Site images found', 'Найденные изображения сайта')}>
          {currentArtwork.results.map((option) => (
            <ArtworkOption key={option.url} artwork={option} disabled={disabled || loading} onSelect={() => {
              setError('');
              onChange({ source: option.image, crop: FULL_PREVIEW_CROP });
              onArtworkSelected?.();
            }} />
          ))}
        </div>
      )}
      <label class="preview-field">
        {t('Image address', 'Адрес изображения')}
        <input type="text" inputMode="url" placeholder="https://example.com/image.jpg" value={address}
          disabled={disabled || loading} onInput={(event) => setAddress(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (address.trim()) void load(() => fetchPreviewImage(address));
          }} />
      </label>
      <div class="actions">
        <button type="button" class="button secondary" disabled={disabled || loading || !address.trim()}
          onClick={() => void load(() => fetchPreviewImage(address))}>{t('Load from address', 'Загрузить по адресу')}</button>
        <label class={`button secondary file-button${disabled || loading ? ' disabled' : ''}`}>
          {t('Choose file', 'Выбрать файл')}
          <input type="file" accept={PREVIEW_IMAGE_TYPES} disabled={disabled || loading} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void load(() => validatePreviewImage(file));
          }} />
        </label>
        {current && !draft && (
          <button type="button" class="button secondary" disabled={disabled || loading}
            onClick={() => void load(async () => (await fetch(current)).blob(), true)}>
            {t('Crop current preview', 'Обрезать текущее превью')}
          </button>
        )}
      </div>

      {draft && sourceUrl && (
        <>
          <div class="preview-crop-image">
            <img src={sourceUrl} alt={t('Image to crop', 'Изображение для кадрирования')} onError={() => {
              setError(t('Could not decode the image.', 'Не удалось декодировать изображение.'));
              onChange(undefined);
            }} />
            <span class="preview-crop-selection" aria-hidden="true" style={{
              left: `${draft.crop.left}%`,
              top: `${draft.crop.top}%`,
              right: `${draft.crop.right}%`,
              bottom: `${draft.crop.bottom}%`,
            }} />
          </div>
          <fieldset class="preview-crop-fields">
            <legend>{t('Crop from edges, %', 'Обрезать по краям, %')}</legend>
            {SIDES.map(({ side, opposite, label }) => (
              <label key={side}>
                {t(label[0], label[1])}
                <input type="number" min="0" max={99 - draft.crop[opposite]} value={draft.crop[side]}
                  disabled={disabled || loading} onInput={(event) => {
                    const input = event.currentTarget;
                    const next = Math.min(99 - draft.crop[opposite], Math.max(0, Math.round(Number(input.value) || 0)));
                    input.value = String(next);
                    onChange({ ...draft, crop: { ...draft.crop, [side]: next } });
                  }} />
              </label>
            ))}
          </fieldset>
          <button type="button" class="button secondary" disabled={disabled || loading}
            onClick={() => onChange(undefined)}>{t('Cancel preview replacement', 'Отменить замену превью')}</button>
        </>
      )}
      {loading && <p class="status" role="status">{t('Loading image…', 'Загружаем изображение…')}</p>}
      {error && <p class="form-error" role="alert">{error}</p>}
    </div>
  );
}
