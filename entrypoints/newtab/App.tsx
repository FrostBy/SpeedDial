import type { TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { bulkUpdateSpeedDial } from '../../src/backup';
import { moveCollectionItem, searchDials, startupGroup, type CollectionTarget } from '../../src/behavior';
import { trashCollectionItem } from '../../src/behaviorTrash';
import {
  copyDialUrl, openDialUrl, openGroupDials, refreshCollectionPreviews, refreshDialPreview, setStartupPolicy,
} from '../../src/collectionActions';
import { setLanguage, t } from '../../src/i18n';
import { decodeSpeedDial, withDefaultGroup, type Dial, type Group, type SpeedDialData } from '../../src/speedDial';
import { readSpeedDial, updateSpeedDial, watchSpeedDial } from '../../src/storage';
import { appearanceStyle, DialBackdrop, DialCardContent } from './Appearance';
import { BackupWarning } from './Backup';
import { CollectionMenu, GroupManagement, type MenuAnchor, type MenuEntry } from './CollectionMenu';
import { EditorDialog, type Editor, type EditAction } from './EditorDialog';
import { HomeIcon } from './HomeIcon';
import { DialLayout, workspaceLayoutStyle } from './Layout';
import { useAppearanceTheme } from './theme';
import './behavior.scss';

interface PreviewFeedback {
  message: string;
  error?: boolean;
}

function isMenuKey(event: KeyboardEvent) {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
}

export function App() {
  const [data, setData] = useState<SpeedDialData>();
  const [loadError, setLoadError] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  const [deleteOnOpen, setDeleteOnOpen] = useState(false);
  const [menu, setMenu] = useState<{ key: number; target: CollectionTarget; anchor: MenuAnchor }>();
  const [managingGroups, setManagingGroups] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [batchFeedback, setBatchFeedback] = useState<PreviewFeedback>();
  const [batchRunning, setBatchRunning] = useState(false);
  const [dialFeedback, setDialFeedback] = useState<PreviewFeedback>();
  const [pendingPreviewId, setPendingPreviewId] = useState<string>();
  const [activePreviewId, setActivePreviewId] = useState<string>();
  const menuSerial = useRef(0);
  const dragSource = useRef<CollectionTarget | undefined>(undefined);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  setLanguage(data?.behavior?.language);
  document.title = 'SpeedDial';
  useAppearanceTheme(data?.appearance);

  useEffect(() => {
    let active = true;
    let receivedChange = false;

    function showLoadError() {
      setData(undefined);
      setLoadError(true);
    }

    function showData(stored: SpeedDialData) {
      setLanguage(stored.behavior?.language);
      const currentGroups = withDefaultGroup(stored.groups);
      setActiveGroupId((current) => currentGroups.some(({ id }) => id === current)
        ? current : startupGroup(currentGroups, stored.behavior)?.id);
      setData(stored);
      setLoadError(false);
    }

    const unsubscribe = watchSpeedDial((value) => {
      receivedChange = true;
      try {
        showData(decodeSpeedDial(value));
      } catch {
        showLoadError();
      }
    });

    readSpeedDial().then((stored) => {
      if (active && !receivedChange) showData(stored);
    }).catch(() => {
      if (active && !receivedChange) showLoadError();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    function receivePreviewProgress(message: unknown) {
      if (!message || typeof message !== 'object' || !('type' in message) || message.type !== 'previewProgress' ||
        !('id' in message) || typeof message.id !== 'string' || !('busy' in message) || typeof message.busy !== 'boolean') return;
      const { id, busy } = message;
      setActivePreviewId((current) => busy ? id : (current === id ? undefined : current));
    }

    browser.runtime.onMessage.addListener(receivePreviewProgress);
    return () => browser.runtime.onMessage.removeListener(receivePreviewProgress);
  }, []);

  const groups = data ? withDefaultGroup(data.groups) : [];
  const activeGroup = groups.find((group) => group.id === activeGroupId) ?? groups[0];
  const optionsUrl = browser.runtime.getURL('/options.html');
  const searching = Boolean(query.trim());
  const results = searching ? searchDials(groups, query) : activeGroup?.dials.map((dial) => ({ dial, group: activeGroup })) ?? [];
  const confirmDeletion = data?.behavior?.confirmDeletion ?? true;
  const menuGroup = menu && groups.find(({ id }) => id === menu.target.groupId);
  const menuDial = menuGroup?.dials.find(({ id }) => id === menu?.target.dialId);

  useLayoutEffect(() => {
    if (searchOpen) searchField.current?.focus({ preventScroll: true });
  }, [searchOpen]);

  useLayoutEffect(() => {
    if (!activeGroup || window.scrollY) return;
    document.getElementById(`group-${activeGroup.id}`)?.parentElement?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  }, [activeGroup?.id]);

  useLayoutEffect(() => {
    if (menu && (!menuGroup || (menu.target.dialId && !menuDial))) closeMenu();
  }, [menu, menuGroup, menuDial]);

  function perform(task: Promise<unknown>, message: string) {
    setError('');
    setStatus('');
    void task.catch(() => setError(message));
  }

  function selectGroup(id: string) {
    setActiveGroupId(id);
    setSearchOpen(false);
    setQuery('');
    if (data?.behavior?.startup === 'last') {
      perform(updateSpeedDial((stored) => rememberLastGroup(stored, id)),
        t('Could not remember the open group.', 'Не удалось запомнить открытую группу.'));
    }
  }

  function closeSearch() {
    setSearchOpen(false);
    setQuery('');
    searchToggle.current?.focus();
  }

  function closeSearchOnEscape(event: KeyboardEvent) {
    if (!searchOpen || event.key !== 'Escape') return;
    event.preventDefault();
    closeSearch();
  }

  function openEditor(next: Editor, deleting = false) {
    setDeleteOnOpen(deleting);
    setEditor(next);
  }

  function showMenu(target: CollectionTarget, anchor: MenuAnchor) {
    setMenu({ key: ++menuSerial.current, target, anchor });
  }

  function closeMenu() {
    menu?.anchor.trigger.focus({ preventScroll: true });
    setMenu(undefined);
  }

  function openContextMenu(event: TargetedMouseEvent<HTMLElement>, target: CollectionTarget) {
    event.preventDefault();
    const item = (event.target as Element).closest<HTMLElement>('button, a[href]');
    const trigger = item && event.currentTarget.contains(item) ? item : event.currentTarget.querySelector<HTMLElement>('button, a[href]');
    if (!trigger) return;
    showMenu(target, {
      trigger,
      point: event.button === 2 || event.ctrlKey ? { x: event.clientX, y: event.clientY } : undefined,
    });
  }

  function openHomeContextMenu(event: TargetedMouseEvent<HTMLDivElement>) {
    if (!activeGroup || editor || managingGroups || event.defaultPrevented || (event.button !== 2 && !event.ctrlKey) ||
      !(event.target instanceof Element) ||
      event.target.closest('a, button, input, select, textarea, label, summary, dialog, [role="menu"], [contenteditable]')) return;
    const trigger = document.getElementById(`group-${activeGroup.id}`);
    if (!trigger) return;
    event.preventDefault();
    showMenu({ groupId: activeGroup.id }, { trigger, point: { x: event.clientX, y: event.clientY } });
  }

  function editTarget(target: CollectionTarget, deleting = false) {
    const group = groups.find(({ id }) => id === target.groupId);
    if (!group) return;
    if (!target.dialId) {
      openEditor({ kind: 'group', group }, deleting);
      return;
    }
    const dial = group.dials.find(({ id }) => id === target.dialId);
    if (dial) openEditor({ kind: 'dial', groupId: group.id, dial }, deleting);
  }

  function deleteTarget(target: CollectionTarget) {
    if (confirmDeletion) {
      editTarget(target, true);
      return;
    }
    const operation: EditAction = target.dialId
      ? { kind: 'delete-dial', groupId: target.groupId, id: target.dialId }
      : { kind: 'delete-group', id: target.groupId };
    perform(applyEdit(operation), t('Could not delete the item.', 'Не удалось удалить запись.'));
  }

  function moveItem(source: CollectionTarget, destination: CollectionTarget) {
    perform(updateSpeedDial((stored) => {
      const current = withDefaultGroup(stored.groups);
      const moved = moveCollectionItem(current, source, destination);
      return moved === current ? stored : { ...stored, groups: moved };
    }), t('Could not move the item.', 'Не удалось переместить запись.'));
  }

  function beginDrag(event: DragEvent, source: CollectionTarget) {
    if (!event.dataTransfer) return;
    dragSource.current = source;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', '');
  }

  function allowDrop(event: DragEvent, target: CollectionTarget): boolean {
    const source = dragSource.current;
    if (!source || (!source.dialId && target.dialId) ||
      (source.groupId === target.groupId && source.dialId === target.dialId)) return false;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    return true;
  }

  function dropItem(event: DragEvent, target: CollectionTarget) {
    const source = dragSource.current;
    if (source && allowDrop(event, target)) moveItem(source, target);
    dragSource.current = undefined;
  }

  function previewRetryId(dial: Dial) {
    return dial.previewRetryPending && !dial.previewLocked && !data?.autoPreviewBlocked ? dial.id : undefined;
  }

  function openDialLink(event: TargetedMouseEvent<HTMLAnchorElement>, dial: Dial) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const mode = data?.behavior?.linkOpening ?? 'current';
    const retryId = previewRetryId(dial);
    if (retryId === undefined && mode !== 'background') return;

    event.preventDefault();
    runMenuAction(openDialUrl(event.currentTarget.href, mode, retryId));
  }

  function navigateGroups(event: TargetedKeyboardEvent<HTMLButtonElement>, index: number) {
    if (isMenuKey(event)) {
      event.preventDefault();
      showMenu({ groupId: groups[index].id }, { trigger: event.currentTarget });
      return;
    }

    let nextIndex: number;
    switch (event.key) {
      case 'ArrowLeft': nextIndex = (index + groups.length - 1) % groups.length; break;
      case 'ArrowRight': nextIndex = (index + 1) % groups.length; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = groups.length - 1; break;
      default: return;
    }

    event.preventDefault();
    const id = groups[nextIndex].id;
    selectGroup(id);
    document.getElementById(`group-${id}`)?.focus();
  }

  function runMenuAction(task: Promise<string | void>) {
    setError('');
    setStatus('');
    void task.then((message) => { if (message) setStatus(message); }).catch((cause) => {
      setStatus('');
      setError(cause instanceof Error ? cause.message : t('Could not complete the action.', 'Не удалось выполнить действие.'));
    });
  }

  async function refreshDial(dialId: string) {
    setPendingPreviewId(dialId);
    setDialFeedback(undefined);
    try {
      const result = await refreshDialPreview(dialId);
      setDialFeedback(result.ok ? { message: t('Preview updated.', 'Превью обновлено.') }
        : { message: result.error ?? t('Could not capture a screenshot.', 'Не удалось создать снимок.'), error: true });
    } catch {
      setDialFeedback({ message: t('Could not capture a screenshot.', 'Не удалось создать снимок.'), error: true });
    } finally {
      setPendingPreviewId(undefined);
    }
  }

  function refreshGroup(groupId: string) {
    setBatchRunning(true);
    const showProgress = (message: string) => setBatchFeedback({ message });
    void refreshCollectionPreviews(groupId, showProgress).then(showProgress).catch((cause) => {
      setBatchFeedback({
        message: cause instanceof Error ? cause.message :
          t('Could not update group previews.', 'Не удалось обновить превью группы.'),
        error: true,
      });
    }).finally(() => setBatchRunning(false));
  }

  function menuEntries(group: Group, dial?: Dial): MenuEntry[] {
    const target = { groupId: group.id, dialId: dial?.id };
    const siblings = dial ? group.dials : groups;
    const index = siblings.findIndex(({ id }) => id === (dial?.id ?? group.id));
    const orderingLabels = dial
      ? [t('Move earlier', 'На позицию к началу'), t('Move later', 'На позицию к концу')]
      : [t('Move left', 'Сдвинуть влево'), t('Move right', 'Сдвинуть вправо')];
    const ordering = [-1, 1].map((offset) => {
      const sibling = siblings[index + offset];
      return {
        label: orderingLabels[offset < 0 ? 0 : 1],
        disabled: !sibling,
        action: () => moveItem(target, dial ? { groupId: group.id, dialId: sibling.id } : { groupId: sibling.id }),
      };
    });
    const edit = { label: t('Edit', 'Изменить'), action: () => editTarget(target) };
    const remove = { label: t('Delete', 'Удалить'), action: () => deleteTarget(target), danger: true };
    if (dial) {
      const retryId = previewRetryId(dial);
      const destinations = groups.filter(({ id }) => id !== group.id).map(({ id, name }) => ({
        key: id, label: name, action: () => moveItem(target, { groupId: id }),
      }));
      const moveLabel = t('Move to group', 'Переместить в группу');
      return [
        { label: t('Open here', 'Открыть здесь'), action: () => runMenuAction(openDialUrl(dial.url, 'current', retryId)) },
        { label: t('Open in a new tab', 'Открыть в новой вкладке'), action: () => runMenuAction(openDialUrl(dial.url, 'new', retryId)) },
        { label: t('Open in a background tab', 'Открыть в фоновой вкладке'), action: () => runMenuAction(openDialUrl(dial.url, 'background', retryId)) },
        { label: t('Open in incognito', 'Открыть в режиме инкогнито'), action: () => runMenuAction(openDialUrl(dial.url, 'incognito')) },
        null,
        { label: t('Update preview', 'Обновить превью'), action: () => void refreshDial(dial.id), disabled: pendingPreviewId !== undefined },
        edit,
        { label: t('Copy URL', 'Копировать URL'), action: () => runMenuAction(copyDialUrl(dial.url).then(() => t('URL copied.', 'URL скопирован.'))) },
        destinations.length ? { key: 'move-to-group', label: moveLabel, children: destinations }
          : { label: moveLabel, action: () => undefined, disabled: true },
        ...ordering, null, remove,
      ];
    }

    return [
      edit,
      {
        label: t('Set as default group', 'Сделать группой по умолчанию'),
        action: () => runMenuAction(setStartupPolicy('chosen', group.id)),
        checked: data?.behavior?.startup === 'chosen' && data.behavior.startupGroupId === group.id,
      },
      {
        label: t('Open the last selected group', 'Открывать последнюю выбранную группу'),
        action: () => runMenuAction(setStartupPolicy('last', activeGroup?.id ?? group.id)),
        checked: data?.behavior?.startup === 'last',
      },
      null,
      { label: t('Open all links', 'Открыть все ссылки'), action: () => runMenuAction(openGroupDials(group)), disabled: !group.dials.length },
      { label: t('Manage groups', 'Управление группами'), action: () => { setError(''); setManagingGroups(true); } },
      { label: t('Update group previews', 'Обновить превью группы'), action: () => refreshGroup(group.id), disabled: batchRunning },
      ...ordering, null, remove,
    ];
  }

  const firstGroup = t('first group', 'первая группа');
  const startupDescription = data?.behavior?.startup === 'last' ? t('last selected group', 'последняя выбранная группа')
    : data?.behavior?.startup === 'chosen' ? startupGroup(groups, data.behavior)?.name ?? firstGroup : firstGroup;
  const searchLabel = t('Search all groups', 'Поиск по всем группам');
  const searchToggleLabel = searchOpen ? t('Close search', 'Закрыть поиск') : searchLabel;
  const groupActionsLabel = t('Group actions', 'Действия группы');
  const linkActionsLabel = t('Link actions', 'Действия ссылки');
  const newGroupLabel = t('New group', 'Новая группа');
  const addLinkLabel = t('Add link', 'Добавить ссылку');
  const settingsLabel = t('Settings', 'Настройки');

  async function applyEdit(action: EditAction) {
    let previewId: string | undefined;

    if (action.kind === 'group' && !action.id) {
      const group = { id: crypto.randomUUID(), name: action.name, dials: [] };
      await updateSpeedDial((stored) => rememberLastGroup({ ...stored, groups: [...withDefaultGroup(stored.groups), group] }, group.id));
      setActiveGroupId(group.id);
      setSearchOpen(false);
      setQuery('');
    } else if (action.kind === 'delete-group') {
      await bulkUpdateSpeedDial((stored) => trashCollectionItem(stored, { groupId: action.id }));
    } else if (action.kind === 'delete-dial') {
      await updateSpeedDial((stored) => trashCollectionItem(stored, { groupId: action.groupId, dialId: action.id }));
    } else {
      const newDialId = action.kind === 'dial' && !action.id ? crypto.randomUUID() : undefined;
      await updateSpeedDial((stored) => {
        const currentGroups = withDefaultGroup(stored.groups);
        const groupId = action.kind === 'group' ? action.id : action.groupId;
        const group = currentGroups.find((candidate) => candidate.id === groupId);
        if (!group) throw new Error(t('The group was removed.', 'Группа была удалена.'));

        if (action.kind === 'dial' && !action.preview) {
          const previous = group.dials.find((dial) => dial.id === action.id);
          if (previous?.url !== action.url) previewId = newDialId ?? action.id;
        }

        const groups = currentGroups.map((candidate) => candidate === group ? editGroup(candidate, action, newDialId) : candidate);

        return { ...stored, groups };
      });
    }

    if (previewId) {
      void browser.runtime.sendMessage({ type: 'newDialPreview', id: previewId }).catch(() => undefined);
    }
    setEditor(undefined);
  }

  return (
    <div class="workspace dial-home" style={appearanceStyle(data?.appearance, data?.labels, data?.urlLabels)}
      data-dial-controls={data?.appearance?.dialControls} onContextMenu={openHomeContextMenu}>
      <DialBackdrop appearance={data?.appearance} background={data?.background} groupBackground={activeGroup?.background} />
      <header class="home-header">
        {activeGroup && (
          <div class="group-strip">
            <div class="group-tabs" role="tablist" aria-label={t('Link groups', 'Группы ссылок')}>
              {groups.map((group, index) => {
                const selected = group.id === activeGroup.id;
                const target = { groupId: group.id };
                return (
                  <div
                    key={group.id}
                    class="group-tab"
                    data-selected={selected ? '' : undefined}
                    role="presentation"
                    onContextMenu={(event) => openContextMenu(event, target)}
                    onDragOver={(event) => allowDrop(event, target)}
                    onDrop={(event) => dropItem(event, target)}
                  >
                    <button
                      id={`group-${group.id}`}
                      class="group-tab-label"
                      type="button"
                      title={group.name}
                      role="tab"
                      aria-selected={selected}
                      aria-controls={selected && !searching ? 'group-content' : undefined}
                      tabIndex={selected ? 0 : -1}
                      draggable
                      onClick={() => selectGroup(group.id)}
                      onKeyDown={(event) => navigateGroups(event, index)}
                      onDragStart={(event) => beginDrag(event, target)}
                      onDragEnd={() => { dragSource.current = undefined; }}
                    >
                      {group.name}
                    </button>
                    {selected && (
                      <button type="button" class="group-tab-menu" aria-label={groupActionsLabel} title={groupActionsLabel}
                        aria-haspopup="menu" aria-expanded={menu?.target.groupId === group.id && !menu.target.dialId}
                        onKeyDown={(event) => {
                          if (!isMenuKey(event)) return;
                          event.preventDefault();
                          showMenu(target, { trigger: event.currentTarget });
                        }}
                        onClick={(event) => showMenu(target, { trigger: event.currentTarget })}>
                        <HomeIcon name="more" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <button type="button" class="home-control" aria-label={newGroupLabel} title={newGroupLabel}
              onClick={() => openEditor({ kind: 'group' })}>
              <HomeIcon name="plus" />
            </button>
          </div>
        )}

        <div class="home-actions">
          {data && (
            <>
              <div id="dial-search" class="dial-search" role="search" data-open={searchOpen ? '' : undefined} inert={!searchOpen}>
                <input ref={searchField} type="search" aria-label={searchLabel}
                  placeholder={searchLabel} value={query} onKeyDown={closeSearchOnEscape}
                  onInput={(event) => setQuery(event.currentTarget.value)} />
              </div>
              <button ref={searchToggle} type="button" class="home-control" aria-expanded={searchOpen}
                aria-controls="dial-search" aria-label={searchToggleLabel} title={searchToggleLabel}
                onClick={() => searchOpen ? closeSearch() : setSearchOpen(true)} onKeyDown={closeSearchOnEscape}>
                <HomeIcon name={searchOpen ? 'close' : 'search'} />
              </button>
            </>
          )}
          {activeGroup && (
            <button type="button" class="home-control" aria-label={addLinkLabel} title={addLinkLabel}
              onClick={() => openEditor({ kind: 'dial', groupId: activeGroup.id })}>
              <HomeIcon name="add-link" />
            </button>
          )}
          <a class="home-control" href={optionsUrl} target="_blank" rel="noopener" title={settingsLabel}>
            <HomeIcon name="settings" />
            <span class="home-control-label">{settingsLabel}</span>
            <BackupWarning schedule={data?.backup} />
          </a>
        </div>
      </header>

      <div class="dial-area" style={workspaceLayoutStyle(data?.layout)}>
        {loadError && (
          <section class="empty-state" role="alert">
            <h2>{t('Could not load links', 'Не удалось загрузить ссылки')}</h2>
            <button type="button" class="button secondary" onClick={() => location.reload()}>{t('Try again', 'Повторить')}</button>
          </section>
        )}

        {!data && !loadError && <p class="status" role="status">{t('Loading…', 'Загрузка…')}</p>}
        {error && !managingGroups && <p class="form-error behavior-message" role="alert">{error}</p>}
        {status && <p class="status collection-action-status" role="status">{status}</p>}

        {data && activeGroup && (
          <section id="group-content" role={searching ? 'region' : 'tabpanel'}
            aria-label={searching ? t('Search results', 'Результаты поиска') : undefined}
            aria-labelledby={searching ? undefined : `group-${activeGroup.id}`}>
            {searching && results.length === 0 && <p class="status" role="status">{t('No links found.', 'Ссылки не найдены.')}</p>}
            <DialLayout layout={data.layout} dialCount={results.length}
              onAdd={searching ? undefined : () => openEditor({ kind: 'dial', groupId: activeGroup.id })}>
              {results.map(({ dial, group }) => {
                const target = { groupId: group.id, dialId: dial.id };
                const refreshing = dial.id === activePreviewId || dial.id === pendingPreviewId;
                return (
                  <li key={dial.id} class="dial-card" draggable={!searching} aria-busy={refreshing || undefined}
                    onContextMenu={(event) => openContextMenu(event, target)}
                    onKeyDown={(event) => {
                      if (!isMenuKey(event) || !(event.target instanceof HTMLElement)) return;
                      event.preventDefault();
                      showMenu(target, { trigger: event.target });
                    }}
                    onDragStart={searching ? undefined : (event) => beginDrag(event, target)}
                    onDragOver={searching ? undefined : (event) => allowDrop(event, target)}
                    onDrop={searching ? undefined : (event) => dropItem(event, target)}
                    onDragEnd={() => { dragSource.current = undefined; }}>
                    <a class="dial-link" href={dial.url} rel="noreferrer" draggable={false}
                      aria-label={searching ? `${dial.title}, ${group.name}` : dial.title}
                      target={data.behavior?.linkOpening === 'new' ? '_blank' : undefined}
                      onClick={(event) => openDialLink(event, dial)}>
                      <DialCardContent dial={dial} data={data} refreshing={refreshing} />
                      {searching && <span class="dial-result-group" title={group.name}>{group.name}</span>}
                    </a>
                    <button type="button" class="dial-edit" aria-label={t(`Actions for link “${dial.title}”`, `Действия ссылки «${dial.title}»`)} aria-haspopup="menu"
                      aria-expanded={menu?.target.dialId === dial.id && menu.target.groupId === group.id}
                      title={linkActionsLabel} onClick={(event) => showMenu(target, { trigger: event.currentTarget })}>
                      <HomeIcon name="more" />
                    </button>
                  </li>
                );
              })}
            </DialLayout>
          </section>
        )}
      </div>

      {(dialFeedback || batchFeedback) && (
        <div class="dial-preview-feedback">
          {[dialFeedback, batchFeedback].map((feedback, index) => feedback && (
            <p key={index} class={feedback.error ? 'form-error' : 'status'} role={feedback.error ? 'alert' : 'status'}>
              {feedback.message}
            </p>
          ))}
        </div>
      )}
      {menu && menuGroup && (!menu.target.dialId || menuDial) && (
        <CollectionMenu key={menu.key} anchor={menu.anchor} onClose={closeMenu}
          label={menuDial ? t(`Actions for link “${menuDial.title}”`, `Действия ссылки «${menuDial.title}»`)
            : t(`Actions for group “${menuGroup.name}”`, `Действия группы «${menuGroup.name}»`)}
          entries={menuEntries(menuGroup, menuDial)}
          startup={!menuDial ? t(`On startup: ${startupDescription}`, `При запуске: ${startupDescription}`) : undefined} />
      )}
      {managingGroups && data && (
        <GroupManagement groups={groups} onClose={() => setManagingGroups(false)} error={error}
          onCreate={() => openEditor({ kind: 'group' })} onEdit={(groupId) => editTarget({ groupId })}
          onDelete={(groupId) => deleteTarget({ groupId })} onMove={moveItem} />
      )}
      {editor && data && (
        <EditorDialog editor={editor} previewSettings={data.previewSettings}
          confirmDeletion={confirmDeletion} deleteOnOpen={deleteOnOpen}
          onSave={applyEdit} onClose={() => setEditor(undefined)} />
      )}
    </div>
  );
}

function rememberLastGroup(data: SpeedDialData, id: string): SpeedDialData {
  if (data.behavior?.startup !== 'last' || data.behavior.lastGroupId === id ||
    !withDefaultGroup(data.groups).some((group) => group.id === id)) return data;
  return { ...data, behavior: { ...data.behavior, lastGroupId: id } };
}

function editGroup(group: Group, action: Extract<EditAction, { kind: 'dial' | 'group' }>, newDialId?: string): Group {
  if (action.kind === 'group') {
    return { ...group, name: action.name };
  }

  const fields = {
    title: action.title,
    url: action.url,
    previewLocked: action.previewLocked,
    intervalMinutes: action.intervalMinutes,
    ...(action.preview ? { preview: action.preview, lastPreviewAt: Date.now() } : {}),
  };
  if (newDialId) {
    const dial: Dial = { ...fields, id: newDialId };
    return { ...group, dials: [...group.dials, dial] };
  }

  if (!group.dials.some((dial) => dial.id === action.id)) {
    throw new Error(t('The link was removed.', 'Ссылка была удалена.'));
  }

  const dials = group.dials.map((dial) => dial.id === action.id ? {
    ...dial,
    ...fields,
    lastPreviewAttemptAt: dial.url === action.url ? dial.lastPreviewAttemptAt : undefined,
    previewRetryPending: dial.url === action.url && !action.preview ? dial.previewRetryPending : undefined,
  } : dial);

  return { ...group, dials };
}
