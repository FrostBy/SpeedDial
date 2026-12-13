import { render, type TargetedMouseEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { setLanguage, t } from '../../src/i18n';
import { patchSettings, resetSettings, SETTINGS_SECTIONS, settingsSection } from '../../src/settingsDraft';
import { decodeSpeedDial, withDefaultGroup, type SpeedDialData } from '../../src/speedDial';
import { readStoredSpeedDial, updateSpeedDial, watchSpeedDial } from '../../src/storage';
import { AppearancePanel } from '../newtab/Appearance';
import { DataPanel } from '../newtab/Backup';
import { BehaviorSettingsPanel, TrashPanel } from '../newtab/Behavior';
import { LayoutSettingsPanel } from '../newtab/Layout';
import { PreviewSettings } from '../newtab/Settings';
import { useAppearanceTheme } from '../newtab/theme';
import { LivePreview } from './LivePreview';
import '../newtab/styles.scss';
import './options.scss';

type Store = { data: SpeedDialData } | { error: true };
type Draft = { base: SpeedDialData; edited: SpeedDialData };
type Route = { hash: string; index: number };
type Destination = { kind: 'link' | 'return'; url: string } | { kind: 'history'; route: Route };
const historyKey = 'speedDialOptionsIndex';
const errors = {
  backup: () => t('Check the schedule on the Local Backups tab.', 'Проверьте расписание во вкладке «Локальные копии».'),
  invalid: () => t('Check the values in this section and wait for uploads to finish.',
    'Проверьте значения в этом разделе и дождитесь завершения загрузки.'),
  recovery: () => t('Restore your SpeedDial data first.', 'Сначала восстановите данные SpeedDial.'),
  apply: () => t('Could not apply changes. Check the values or try again.',
    'Не удалось применить изменения. Проверьте значения или повторите попытку.'),
};

function isPlainClick(event: TargetedMouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

function focusRoute(hash: string) {
  window.scrollTo(0, 0);
  if (!hash) return;
  const activeTab = document.querySelector<HTMLElement>('.data-tabs [aria-selected="true"]');
  (activeTab ?? document.getElementById('options-section'))?.focus({ preventScroll: true });
}

function invalidSize(root: HTMLElement | null) {
  return Array.from(root?.querySelectorAll<HTMLInputElement>('input[data-settings-size]:invalid') ?? [])
    .find((input) => {
      const hidden = input.closest('[hidden]');
      return !hidden || hidden.id === 'backup';
    });
}

function Options() {
  const [store, setStore] = useState<Store>();
  const [route, setRoute] = useState(() => ({ hash: location.hash, index: history.state?.[historyKey] ?? 0 }));
  const activeRoute = useRef(route);
  const [edit, setEdit] = useState<Draft>();
  const [revision, setRevision] = useState(0);
  const [requestedGroupId, setGroupId] = useState<string>();
  const [sizeInvalid, setSizeInvalid] = useState(false);
  const [panelInvalid, setPanelInvalid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<keyof typeof errors>();
  const [destination, setDestination] = useState<Destination>();
  const [rewinding, setRewinding] = useState(false);
  const returning = useRef(false);
  const permittedHistory = useRef<number | undefined>(undefined);
  const rewindInProgress = useRef(false);
  const editor = useRef<HTMLDivElement>(null);
  const leaveDialog = useRef<HTMLDialogElement>(null);

  const routeName = route.hash.slice(1);
  const section = settingsSection(routeName);
  const saved = store && 'data' in store ? store.data : undefined;
  setLanguage(saved?.behavior?.language);
  const title = SETTINGS_SECTIONS.find(({ id }) => id === section)!.title();
  const pageTitle = t('SpeedDial Settings', 'Настройки SpeedDial');
  const data = edit ? patchSettings(saved ?? edit.base, edit.base, edit.edited, section) : saved;
  const groupId = data && withDefaultGroup(data.groups).some(({ id }) => id === requestedGroupId)
    ? requestedGroupId : undefined;
  const dirty = Boolean(edit && (!saved || data !== saved)) || sizeInvalid || panelInvalid;
  const busy = saving || restoring;
  const visual = section === 'behavior' || section === 'layout' || section === 'tiles' || section === 'labels' ||
    section === 'groups' || section === 'background';
  const guard = useRef({ dirty, busy });
  const currentEditor = useRef({ revision, section, saved, busy });

  useAppearanceTheme(data?.appearance);

  useLayoutEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  useLayoutEffect(() => {
    guard.current = { dirty, busy };
    currentEditor.current = { revision, section, saved, busy };
    setSizeInvalid(Boolean(invalidSize(editor.current)));
  });

  useEffect(() => {
    let active = true;
    let receivedChange = false;
    function receive(value: unknown) {
      try {
        setStore({ data: decodeSpeedDial(value) });
      } catch {
        setStore({ error: true });
      }
    }

    const stop = watchSpeedDial((value) => {
      receivedChange = true;
      receive(value);
    });
    void readStoredSpeedDial().then((value) => {
      if (active && !receivedChange) receive(value);
    }).catch(() => {
      if (active && !receivedChange) setStore({ error: true });
    });

    return () => {
      active = false;
      stop();
    };
  }, []);

  function activate(next: Route) {
    if (settingsSection(next.hash.slice(1)) !== settingsSection(activeRoute.current.hash.slice(1))) {
      setEdit(undefined);
      setGroupId(undefined);
      setPanelInvalid(false);
      setSizeInvalid(false);
      setError(undefined);
    }
    activeRoute.current = next;
    setRoute(next);
  }

  useLayoutEffect(() => {
    history.replaceState({ ...history.state, [historyKey]: activeRoute.current.index }, '');

    function onHistory() {
      if (history.state?.[historyKey] === undefined) {
        history.replaceState({ ...history.state, [historyKey]: activeRoute.current.index + 1 }, '');
      }
      const next = { hash: location.hash, index: history.state[historyKey] as number };
      const previous = activeRoute.current;
      if (next.index === previous.index && next.hash === previous.hash) {
        if (rewindInProgress.current) {
          rewindInProgress.current = false;
          setRewinding(false);
        }
        return;
      }
      if (rewindInProgress.current) return;
      if (next.index === permittedHistory.current || settingsSection(next.hash.slice(1)) === settingsSection(previous.hash.slice(1)) ||
        (!guard.current.dirty && !guard.current.busy)) {
        permittedHistory.current = undefined;
        activate(next);
        return;
      }

      // Rewind the attempted move so staying also restores the browser's back/forward position.
      rewindInProgress.current = true;
      setRewinding(true);
      history.go(previous.index - next.index);
      if (!guard.current.busy) setDestination({ kind: 'history', route: next });
    }

    function onReturn(event: PageTransitionEvent) {
      if (event.persisted) returning.current = false;
    }

    window.addEventListener('popstate', onHistory);
    window.addEventListener('hashchange', onHistory);
    window.addEventListener('pageshow', onReturn);
    return () => {
      window.removeEventListener('popstate', onHistory);
      window.removeEventListener('hashchange', onHistory);
      window.removeEventListener('pageshow', onReturn);
    };
  }, []);

  useEffect(() => {
    if (!dirty && !busy) return;
    function confirmExit(event: BeforeUnloadEvent) {
      if (!returning.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    window.addEventListener('beforeunload', confirmExit);
    return () => window.removeEventListener('beforeunload', confirmExit);
  }, [dirty, busy]);

  useLayoutEffect(() => {
    const dialog = leaveDialog.current;
    if (destination && !dialog?.open) dialog?.showModal();
    if (!destination && dialog?.open) dialog.close();
  }, [destination]);

  useLayoutEffect(() => {
    focusRoute(route.hash);
  }, [route, store === undefined]);

  function follow(next: Destination) {
    setDestination(undefined);
    setError(undefined);
    if (next.kind === 'return') {
      returning.current = true;
      location.assign(next.url);
    } else if (next.kind === 'history') {
      permittedHistory.current = next.route.index;
      history.go(next.route.index - activeRoute.current.index);
    } else {
      const index = activeRoute.current.index + 1;
      history.pushState({ [historyKey]: index }, '', next.url);
      activate({ hash: next.url, index });
    }
  }

  function navigate(event: TargetedMouseEvent<HTMLAnchorElement>, next: Destination) {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    if (busy) return;
    if (next.kind === 'link' && settingsSection(next.url.slice(1)) === section) {
      if (next.url === route.hash) focusRoute(route.hash);
      else follow(next);
    } else if (dirty) {
      setError(undefined);
      setDestination(next);
    } else {
      follow(next);
    }
  }

  function change(next: SpeedDialData) {
    if (!data) return;
    const current = currentEditor.current;
    if (current.revision !== revision || current.section !== section || current.busy) return;
    setError(undefined);
    setEdit((draft) => {
      const base = current.saved ?? draft?.base ?? data;
      const previous = draft ? patchSettings(base, draft.base, draft.edited, section) : base;
      const edited = patchSettings(previous, data, next, section);
      return patchSettings(base, base, edited, section) === base ? undefined : { base, edited };
    });
  }

  function changeValidity(invalid: boolean) {
    if (currentEditor.current.revision === revision && currentEditor.current.section === section) setPanelInvalid(invalid);
  }

  function clearDraft() {
    setEdit(undefined);
    setPanelInvalid(false);
    setSizeInvalid(false);
    setError(undefined);
  }

  function cancel() {
    clearDraft();
    currentEditor.current.revision++;
    setRevision((value) => value + 1);
  }

  function reset() {
    if (!data) return;
    change(resetSettings(data, section, groupId));
    currentEditor.current.revision++;
    setPanelInvalid(false);
    setSizeInvalid(false);
    setRevision((value) => value + 1);
  }

  async function apply(then?: Destination) {
    if (busy || (then && rewinding)) return;
    const invalid = invalidSize(editor.current);
    if (invalid || panelInvalid) {
      const hiddenSchedule = invalid?.closest('#backup[hidden]');
      setError(hiddenSchedule ? 'backup' : 'invalid');
      if (!then && !hiddenSchedule) invalid?.reportValidity();
      return;
    }
    if (!saved) {
      setError('recovery');
      return;
    }
    if (!edit) {
      if (then) follow(then);
      return;
    }

    setSaving(true);
    setError(undefined);
    try {
      let written: SpeedDialData | undefined;
      await updateSpeedDial((latest) => {
        const next = patchSettings(latest, edit.base, edit.edited, section);
        if (next === latest) return latest;
        written = decodeSpeedDial(next);
        return written;
      });
      if (written) {
        const committed = written;
        setStore((current) => current === store ? { data: committed } : current);
      }
      cancel();
      if (then) follow(then);
    } catch {
      setError('apply');
    } finally {
      setSaving(false);
    }
  }

  const props = data ? { data, onChange: change, onInvalid: changeValidity } : undefined;

  return (
    <div class="options-shell">
      <aside class="options-sidebar">
        <p class="options-brand"><img class="options-mark" src="/icons/48.png" width={32} height={32} alt="" />SpeedDial</p>
        <nav class="options-nav" aria-label={t('Settings sections', 'Разделы настроек')}>
          {SETTINGS_SECTIONS.map(({ id, title: label }) => (
            <a key={id} href={`#${id}`} onClick={(event) => navigate(event, { kind: 'link', url: `#${id}` })}
              aria-current={section === id ? 'location' : undefined}>{label()}</a>
          ))}
        </nav>
        <a class="button secondary options-return" href="/newtab.html"
          onClick={(event) => navigate(event, { kind: 'return', url: event.currentTarget.href })}>
          {t('Back to tiles', 'Вернуться к плиткам')}
        </a>
      </aside>
      <main class="options-content">
        <h1>{t('Settings', 'Настройки')}</h1>
        {!store && <p class="status" role="status">{t('Loading…', 'Загрузка…')}</p>}
        {store && 'error' in store && (
          <div class="options-recovery" role="alert">
            <p>{t('Could not load SpeedDial data.', 'Не удалось загрузить данные SpeedDial.')}</p>
            <a href="#import" onClick={(event) => navigate(event, { kind: 'link', url: '#import' })}>
              {t('Restore data from a SpeedDial backup', 'Восстановить данные из копии SpeedDial')}
            </a>
          </div>
        )}
        <section key={section} id="options-section" class="options-section" tabIndex={-1} aria-labelledby="section-heading">
          <h2 id="section-heading">{title}</h2>
          <div class={`settings-columns${visual && data ? ' has-preview' : ''}`}>
            <div class="settings-editor" ref={editor} key={section === 'data' || section === 'preview' ? section : revision} inert={saving || undefined}
              onInput={() => queueMicrotask(() => setSizeInvalid(Boolean(invalidSize(editor.current))))}>
              {props && section === 'behavior' && <BehaviorSettingsPanel {...props} />}
              {props && section === 'layout' && <LayoutSettingsPanel {...props} />}
              {props && (section === 'tiles' || section === 'labels' || section === 'groups' || section === 'background') &&
                <AppearancePanel {...props} section={section} groupId={groupId} onGroupChange={setGroupId} />}
              {props && section === 'preview' && <PreviewSettings {...props} savedData={saved} revision={revision} />}
              {store && section === 'data' &&
                <DataPanel data={saved ? data : undefined} savedData={saved} onChange={change}
                  dirty={dirty} onRestored={clearDraft} onRestoring={setRestoring}
                  onNavigate={(event) => navigate(event, { kind: 'link', url: event.currentTarget.hash })}
                  route={routeName} />}
              {data && section === 'trash' && <TrashPanel data={data} />}
            </div>
            {visual && data && <aside class="settings-preview"><LivePreview data={data} section={section} groupId={groupId} /></aside>}
          </div>
          {data && section !== 'trash' && (
            <div class="settings-actions">
              {error && <p class="form-error" role="alert">{errors[error]()}</p>}
              <p class="status" role="status">
                {saving ? t('Applying…', 'Применение…') : dirty ? t('Unsaved changes', 'Есть несохранённые изменения')
                  : t('All changes saved', 'Все изменения сохранены')}
              </p>
              <div class="settings-action-buttons">
                <button type="button" class="button secondary" onClick={reset} disabled={busy}>{t('Reset section', 'Сбросить раздел')}</button>
                <button type="button" class="button secondary" onClick={cancel} disabled={!dirty || busy}>{t('Cancel', 'Отмена')}</button>
                <button type="button" class="button primary" onClick={() => void apply()} disabled={!dirty || busy}>{t('Apply', 'Применить')}</button>
              </div>
            </div>
          )}
        </section>
      </main>
      <dialog class="settings-leave-dialog" ref={leaveDialog} aria-labelledby="settings-leave-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) { setDestination(undefined); setError(undefined); }
        }}>
        <h2 id="settings-leave-title">{t('Unsaved changes', 'Несохранённые изменения')}</h2>
        <p>{t(`Save changes to “${title}” before leaving?`, `Сохранить изменения раздела «${title}» перед переходом?`)}</p>
        {error && <p class="form-error" role="alert">{errors[error]()}</p>}
        <div class="dialog-actions">
          <button type="button" class="button secondary" disabled={busy} autoFocus onClick={() => {
            setDestination(undefined); setError(undefined);
          }}>{t('Stay', 'Остаться')}</button>
          <button type="button" class="button danger-quiet" disabled={busy || rewinding} onClick={() => {
            if (destination) { cancel(); follow(destination); }
          }}>{t('Discard and leave', 'Отменить и перейти')}</button>
          <button type="button" class="button primary" disabled={busy || rewinding}
            onClick={() => void apply(destination)}>{t('Apply and leave', 'Применить и перейти')}</button>
        </div>
      </dialog>
    </div>
  );
}

render(<Options />, document.getElementById('app')!);
