import { useState } from 'preact/hooks';
import { bulkUpdateSpeedDial } from '../../src/backup';
import { previewBatchEmpty, previewBatchLocked, previewBatchPaused, refreshCollectionPreviews } from '../../src/collectionActions';
import { t } from '../../src/i18n';
import { previewAccessRestricted } from '../../src/previewCapture';
import { setBatchPreviewLock } from '../../src/previewPolicy';
import type { SpeedDialData } from '../../src/speedDial';
import './preview.scss';

export function PreviewTools({ data, allowed }: { data: SpeedDialData; allowed?: boolean }) {
  const [scope, setScope] = useState('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchStatus, setBatchStatus] = useState('');
  const group = data.groups.find(({ id }) => scope === `group:${id}`);
  const groupId = group?.id;
  const selectedDials = scope === 'all' ? data.groups.flatMap(({ dials }) => dials) : group?.dials ?? [];
  const hasUnlockedDials = selectedDials.some(({ previewLocked }) => !previewLocked);
  const hasLockedDials = selectedDials.some(({ previewLocked }) => previewLocked);
  const activeScope = scope === 'all' || group ? scope : '';
  const unavailable = !activeScope ? t('Choose a group to manage its previews.', 'Выберите группу для действий с превью.')
    : !selectedDials.length ? previewBatchEmpty()
      : data.autoPreviewBlocked ? previewBatchPaused()
        : !hasUnlockedDials ? previewBatchLocked()
          : allowed === false ? previewAccessRestricted()
            : allowed === undefined ? t('Site access for captures has not been confirmed.', 'Доступ к сайтам для снимков не подтверждён.') : '';

  async function changeLocks(locked: boolean) {
    const unchanged = new Error(t('The selected previews already have this lock setting.', 'Выбранные превью уже в этом состоянии.'));
    setBatchRunning(true);
    setBatchStatus('');
    try {
      await bulkUpdateSpeedDial((current) => {
        const next = setBatchPreviewLock(current, groupId, locked);
        if (next === current) throw unchanged;
        return next;
      });
      setBatchStatus(locked ? t('Previews locked.', 'Превью закреплены.') : t('Previews unlocked.', 'Закрепление снято.'));
    } catch (error) {
      setBatchStatus(error === unchanged
        ? unchanged.message
        : t('Could not save a collection snapshot or change the preview locks.', 'Не удалось сохранить снимок коллекции или изменить закрепление.'));
    } finally {
      setBatchRunning(false);
    }
  }

  async function refreshBatch() {
    setBatchRunning(true);
    try {
      setBatchStatus(await refreshCollectionPreviews(groupId, setBatchStatus));
    } catch (error) {
      setBatchStatus(error instanceof Error ? error.message : t('Could not refresh previews.', 'Не удалось обновить превью.'));
    } finally {
      setBatchRunning(false);
    }
  }

  return (
    <section class="options-block" aria-labelledby="preview-batch-heading">
      <h3 id="preview-batch-heading">{t('Preview actions', 'Действия с превью')}</h3>
      <p class="status">{t('Actions run immediately using the saved settings.', 'Действия выполняются сразу с сохранёнными настройками.')}</p>
      <label class="preview-field">
        {t('Group', 'Группа')}
        <select value={activeScope} disabled={batchRunning} onChange={(event) => {
          setScope(event.currentTarget.value);
          setBatchStatus('');
        }}>
          <option value="">{t('Choose a group', 'Выберите группу')}</option>
          <option value="all">{t('All groups', 'Все группы')}</option>
          {data.groups.map((group) => <option value={`group:${group.id}`} key={group.id}>{group.name}</option>)}
        </select>
      </label>
      <div class="actions">
        <button type="button" class="button primary" disabled={batchRunning || !!unavailable}
          aria-describedby={unavailable ? 'preview-batch-unavailable' : undefined}
          onClick={() => void refreshBatch()}>{t('Refresh previews', 'Обновить превью')}</button>
        <button type="button" class="button secondary" disabled={batchRunning || !hasUnlockedDials}
          onClick={() => void changeLocks(true)}>{t('Lock previews', 'Закрепить')}</button>
        <button type="button" class="button secondary" disabled={batchRunning || !hasLockedDials}
          onClick={() => void changeLocks(false)}>{t('Unlock previews', 'Снять закрепление')}</button>
      </div>
      {unavailable && <p class="status" id="preview-batch-unavailable">{unavailable}</p>}
      {hasUnlockedDials && !hasLockedDials && <p class="status">{t(
        'The selected groups have no locked previews.', 'В выбранных группах нет закреплённых превью.',
      )}</p>}
      {batchStatus && <p class="status" role="status">{batchStatus}</p>}
    </section>
  );
}
