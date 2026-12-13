import type { TargetedSubmitEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { t } from '../../src/i18n';
import { encodePreview } from '../../src/previewImage';
import type { PreviewResult } from '../../src/previewPolicy';
import type { PreviewSettings } from '../../src/previewSettings';
import { parseDialUrl, type Dial, type Group } from '../../src/speedDial';
import { DialAddressField } from './DialAddressField';
import { PreviewImage, type PreviewDraft } from './PreviewImage';

export type Editor = { kind: 'group'; group?: Group } | { kind: 'dial'; groupId: string; dial?: Dial };

export type EditAction =
  | { kind: 'group'; id?: string; name: string }
  | { kind: 'dial'; groupId: string; id?: string; title: string; url: string; previewLocked: boolean; intervalMinutes?: number; preview?: string }
  | { kind: 'delete-group'; id: string }
  | { kind: 'delete-dial'; groupId: string; id: string };

interface EditorDialogProps {
  editor: Editor;
  previewSettings?: PreviewSettings;
  confirmDeletion?: boolean;
  deleteOnOpen?: boolean;
  onSave: (action: EditAction) => Promise<void>;
  onClose: () => void;
}

export function EditorDialog({ editor, previewSettings, confirmDeletion = true, deleteOnOpen = false, onSave, onClose }: EditorDialogProps) {
  const group = editor.kind === 'group' ? editor.group : undefined;
  const dial = editor.kind === 'dial' ? editor.dial : undefined;
  const addingDial = editor.kind === 'dial' && !dial;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const nameEdited = useRef(false);
  const [name, setName] = useState(group?.name ?? dial?.title ?? '');
  const [address, setAddress] = useState(dial?.url ?? '');
  const [previewLocked, setPreviewLocked] = useState(Boolean(dial ? dial.previewLocked : previewSettings?.newDialPreviewLocked));
  const [deleting, setDeleting] = useState(deleteOnOpen);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshStatus, setRefreshStatus] = useState('');
  const [latestPreview, setLatestPreview] = useState<string>();
  const [previewDraft, setPreviewDraft] = useState<PreviewDraft>();
  const [loadingPreview, setLoadingPreview] = useState(false);
  const deletion: EditAction | undefined = group ? { kind: 'delete-group', id: group.id } :
    editor.kind === 'dial' && dial ? { kind: 'delete-dial', groupId: editor.groupId, id: dial.id } : undefined;

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => {
    if (deleting) cancelRef.current?.focus();
  }, [deleting]);

  async function submit(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loadingPreview || refreshing) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name') ?? '').trim();
    let action: EditAction;

    if (deleting && deletion) {
      action = deletion;
    } else if (!name) {
      form.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
      setError(t('Enter a title.', 'Введите название.'));
      return;
    } else if (editor.kind === 'group') {
      action = { kind: 'group', id: group?.id, name };
    } else {
      const url = parseDialUrl(String(fields.get('url') ?? ''));
      const urlInput = form.querySelector<HTMLInputElement>('input[name="url"]');
      if (!url || urlInput?.validity.typeMismatch) {
        urlInput?.focus();
        setError(t('Enter an http:// or https:// address without a username or password.',
          'Введите адрес с http:// или https:// без логина и пароля.'));
        return;
      }
      const interval = fields.get('interval');
      const intervalMinutes = interval ? Number(interval) : undefined;
      const intervalInput = form.querySelector<HTMLInputElement>('input[name="interval"]');
      if (intervalInput?.validity.valid === false ||
        (intervalMinutes !== undefined && (!Number.isSafeInteger(intervalMinutes) || intervalMinutes < 1))) {
        intervalInput?.focus();
        setError(t('Enter a whole number of minutes or leave the field blank.',
          'Введите целое число минут или оставьте поле пустым.'));
        return;
      }
      action = {
        kind: 'dial',
        groupId: editor.groupId,
        id: dial?.id,
        title: name,
        url: url.href,
        previewLocked: fields.has('previewLocked'),
        intervalMinutes,
      };
    }

    await save(action);
  }

  async function save(action: EditAction) {
    setSaving(true);
    setError('');
    try {
      if (action.kind === 'dial' && previewDraft &&
        (!previewDraft.existing || Object.values(previewDraft.crop).some((cut) => cut > 0))) {
        try {
          action.preview = await encodePreview(previewDraft.source, previewSettings, previewDraft.crop);
        } catch {
          setError(t('Could not process the preview image.', 'Не удалось обработать изображение для превью.'));
          return;
        }
      }
      await onSave(action);
    } catch {
      setError(t('Could not save your changes. Close the form and try again.',
        'Не удалось сохранить изменения. Закройте форму и попробуйте ещё раз.'));
    } finally {
      setSaving(false);
    }
  }

  async function refreshPreview(id: string) {
    setRefreshing(true);
    setRefreshStatus(t('Capturing a screenshot…', 'Создаём снимок…'));
    try {
      const result: PreviewResult | undefined = await browser.runtime.sendMessage({ type: 'refreshPreview', id });
      if (result?.preview) setLatestPreview(result.preview);
      setRefreshStatus(result?.ok ? t('Preview updated.', 'Превью обновлено.')
        : result?.error ?? t('Could not capture a screenshot.', 'Не удалось создать снимок.'));
    } catch {
      setRefreshStatus(t('Could not capture a screenshot.', 'Не удалось создать снимок.'));
    } finally {
      setRefreshing(false);
    }
  }

  let title = group ? t('Edit group', 'Изменить группу') : t('New group', 'Новая группа');
  if (editor.kind === 'dial') title = dial ? t('Edit link', 'Изменить ссылку') : t('Add link', 'Добавить ссылку');
  if (deleting) title = group ? t('Delete group?', 'Удалить группу?') : t('Delete link?', 'Удалить ссылку?');

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      {/* Chrome's native validation bubbles follow the browser language. */}
      <form noValidate onSubmit={submit}>
        <h2 id="editor-title">{title}</h2>
        {deleting ? (
          <p>{group ? t(`The group “${group.name}” and all its links will be deleted.`, `Группа «${group.name}» и все её ссылки будут удалены.`)
            : t(`The link “${dial?.title}” will be deleted.`, `Ссылка «${dial?.title}» будет удалена.`)}</p>
        ) : (
          <>
            {addingDial && <DialAddressField value={address} onChange={setAddress} onTitle={(suggested) => {
              if (!nameEdited.current) setName(suggested);
            }} />}
            <label>
              {t('Title', 'Название')}
              <input name="name" value={name} autoFocus={!addingDial} required onInput={(event) => {
                nameEdited.current = true;
                setName(event.currentTarget.value);
              }} />
            </label>
            {editor.kind === 'dial' && (
              <>
                {dial && (
                  <label>
                    {t('Address', 'Адрес')}
                    <input name="url" type="url" placeholder="https://example.com" value={address} required
                      onInput={(event) => setAddress(event.currentTarget.value)} />
                  </label>
                )}
                <label class="checkbox-label">
                  <input name="previewLocked" type="checkbox" checked={previewLocked}
                    onChange={(event) => setPreviewLocked(event.currentTarget.checked)} />
                  {t('Stop automatic updates for this preview', 'Остановить автообновление этого превью')}
                </label>
                <label>
                  {t('Update interval, min', 'Интервал обновления, мин')}
                  <input name="interval" type="number" min="1" step="1" placeholder={t('No schedule', 'Без расписания')}
                    defaultValue={dial ? dial.intervalMinutes : previewSettings?.newDialIntervalMinutes} />
                </label>
                {dial && (
                  <div class="refresh-preview">
                    <button type="button" class="button secondary" disabled={refreshing || saving || loadingPreview || !!previewDraft}
                      onClick={() => void refreshPreview(dial.id)}>
                      {t('Capture a preview of the saved address', 'Снять превью сохранённого адреса')}
                    </button>
                    {refreshStatus && <p class="status" role="status">{refreshStatus}</p>}
                  </div>
                )}
                <PreviewImage current={latestPreview ?? dial?.preview} draft={previewDraft} loading={loadingPreview}
                  siteUrl={address} onArtworkSelected={() => setPreviewLocked(true)}
                  disabled={saving || refreshing} onChange={setPreviewDraft} onLoading={setLoadingPreview} />
              </>
            )}
          </>
        )}

        {error && <p class="form-error" role="alert">{error}</p>}

        <div class="dialog-actions">
          {!deleting && deletion && (
            <button type="button" class="button danger-quiet" disabled={saving || loadingPreview || refreshing} onClick={() => {
              setError('');
              if (confirmDeletion) setDeleting(true);
              else void save(deletion);
            }}>
              {t('Delete', 'Удалить')}
            </button>
          )}
          <button ref={cancelRef} type="button" class="button secondary" disabled={saving} onClick={onClose}>{t('Cancel', 'Отмена')}</button>
          <button type="submit" class={`button ${deleting ? 'danger' : 'primary'}`} disabled={saving || loadingPreview || refreshing}>
            {deleting ? t('Delete', 'Удалить') : t('Save', 'Сохранить')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
