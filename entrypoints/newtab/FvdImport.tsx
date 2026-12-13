import { useState } from 'preact/hooks';
import { backupProblem, bulkUpdateSpeedDial } from '../../src/backup';
import { backupProblemMessage, recoverGroups } from '../../src/backupFormat';
import { fvdImportProblem, parseFvdExport, type FvdImportResult } from '../../src/fvd';
import { t } from '../../src/i18n';
import { withDefaultGroup } from '../../src/speedDial';

type ImportMode = 'append' | 'merge';
type ImportFailure = { step: 'parse' | 'save'; reason: unknown } | { step: 'read' };

function importError(failure: ImportFailure): string {
  if (failure.step === 'read') return t('Could not read the FVD export file.', 'Не удалось прочитать файл экспорта FVD.');
  return failure.step === 'parse' ? fvdImportProblem(failure.reason) : backupProblemMessage(backupProblem(failure.reason));
}

export function FvdImport({ canImport }: { canImport: boolean }) {
  const [source, setSource] = useState('');
  const [result, setResult] = useState<FvdImportResult>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ mode: ImportMode; groups: number; links: number }>();
  const [error, setError] = useState<ImportFailure>();

  function prepare(json: string) {
    setResult(undefined);
    setError(undefined);
    setStatus(undefined);
    try {
      setResult(parseFvdExport(json));
    } catch (reason) {
      setError({ step: 'parse', reason });
    }
  }

  async function readFile(file: File) {
    setSource('');
    setResult(undefined);
    setError(undefined);
    setStatus(undefined);
    setBusy(true);
    try {
      prepare(await file.text());
    } catch {
      setError({ step: 'read' });
    } finally {
      setBusy(false);
    }
  }

  async function save(mode: ImportMode) {
    if (!canImport || !result?.groups.length || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await bulkUpdateSpeedDial((data) => mode === 'merge'
        ? recoverGroups(data, result.groups, 'merge')
        : { ...data, groups: [...withDefaultGroup(data.groups), ...result.groups] });
      setSource('');
      setResult(undefined);
      setStatus({ mode, groups: result.groups.length, links: result.links });
    } catch (reason) {
      setError({ step: 'save', reason });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section class="fvd-import" aria-labelledby="fvd-import-title">
      <h3 id="fvd-import-title">{t('Import from FVD Speed Dial', 'Импорт из FVD Speed Dial')}</h3>
      <label>
        {t('FVD export file', 'Файл экспорта FVD')}
        <input type="file" accept=".json,application/json" disabled={busy} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void readFile(file);
        }} />
      </label>
      <label>
        {t('Or paste the FVD JSON export', 'Или вставьте JSON экспорта FVD')}
        <textarea rows={4} value={source} disabled={busy} onInput={(event) => {
          setSource(event.currentTarget.value);
          setResult(undefined);
          setError(undefined);
          setStatus(undefined);
        }} />
      </label>
      <button type="button" class="button secondary" disabled={busy || !source.trim()} onClick={() => prepare(source)}>
        {t('Check JSON', 'Проверить JSON')}
      </button>
      {result && (
        <div class="fvd-result">
          <p role="status">{t(
            `Ready to import. Groups: ${result.groups.length}, links: ${result.links}, previews: ${result.previews}.`,
            `Готово к импорту групп ${result.groups.length}, ссылок ${result.links}, превью ${result.previews}.`,
          )}</p>
          <p>{t(
            `Skipped groups: ${result.skippedGroups}, links: ${result.skippedLinks}, previews: ${result.skippedPreviews}.`,
            `Пропущено групп ${result.skippedGroups}, ссылок ${result.skippedLinks}, превью ${result.skippedPreviews}.`,
          )}</p>
          {result.previews > 0 && <p>{t('Imported previews are protected from automatic replacement.', 'Импортированные превью закреплены от автоматической замены.')}</p>}
          {result.groups.length === 0 ? <p>{t('The export contains no groups to import.', 'В экспорте нет групп, доступных для импорта.')}</p> : (
            <div class="fvd-operations">
              <div>
                <p id="fvd-append-description">{t('Creates new groups, including groups with existing names.', 'Создаст новые группы, в том числе с уже существующими именами.')}</p>
                <button type="button" class="button primary" disabled={busy || !canImport}
                  aria-describedby="fvd-append-description" onClick={() => void save('append')}>
                  {t('Add groups from FVD', 'Добавить группы из FVD')}
                </button>
              </div>
              <div>
                <p id="fvd-merge-description">{t(
                  'Adds links to groups with matching names and skips duplicate URLs. Groups with new names are added.',
                  'Добавит ссылки в одноимённые группы и пропустит повторяющиеся адреса. Группы с новыми именами будут добавлены.',
                )}</p>
                <button type="button" class="button secondary" disabled={busy || !canImport}
                  aria-describedby="fvd-merge-description" onClick={() => void save('merge')}>
                  {t('Merge groups from FVD', 'Объединить группы из FVD')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p class="form-error" role="alert">{importError(error)}</p>}
      {status && <p role="status">{status.mode === 'merge' ? t('FVD groups merged.', 'Группы из FVD объединены.') : t(
        `Import complete. Groups added: ${status.groups}, links: ${status.links}.`,
        `Импорт завершён. Групп добавлено ${status.groups}, ссылок ${status.links}.`,
      )}</p>}
    </section>
  );
}
