import type { TargetedKeyboardEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { CollectionTarget } from '../../src/behavior';
import { t } from '../../src/i18n';
import type { Group } from '../../src/speedDial';
import './collection-menu.scss';

export interface MenuAnchor {
  trigger: HTMLElement;
  point?: { x: number; y: number };
}

interface MenuAction {
  key?: string;
  label: string;
  action: () => void;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
}

export type MenuEntry = MenuAction | { key: string; label: string; children: MenuAction[] } | null;
const VIEWPORT_MARGIN = 6;

function place(panel: HTMLElement, x: number, y: number) {
  const { clientWidth, clientHeight } = document.documentElement;
  panel.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(x, clientWidth - panel.offsetWidth - VIEWPORT_MARGIN))}px`;
  panel.style.top = `${Math.max(VIEWPORT_MARGIN, Math.min(y, clientHeight - panel.offsetHeight - VIEWPORT_MARGIN))}px`;
}

function enabledItems(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:enabled')).filter((item) => item.offsetHeight > 0);
}

export function CollectionMenu({ anchor, label, entries, startup, onClose }: {
  anchor: MenuAnchor;
  label: string;
  entries: MenuEntry[];
  startup?: string;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const child = useRef<HTMLDivElement>(null);
  const [submenu, setSubmenu] = useState<{ key: string; trigger: HTMLButtonElement; focus: boolean }>();
  const children = entries.find((item) => item && 'children' in item && item.key === submenu?.key);

  useLayoutEffect(() => {
    function reposition() {
      const panel = root.current!;
      const { clientHeight, clientWidth } = document.documentElement;
      const trigger = anchor.trigger.getBoundingClientRect();
      const x = anchor.point?.x ?? trigger.left;
      const y = anchor.point?.y ?? trigger.bottom + 3;
      place(panel, x, y + panel.offsetHeight > clientHeight - VIEWPORT_MARGIN
        ? (anchor.point?.y ?? trigger.top) - panel.offsetHeight - 3 : y);

      const secondary = child.current;
      if (!secondary || !submenu) return;
      const item = submenu.trigger.getBoundingClientRect();
      const right = item.right + 4;
      const left = item.left - secondary.offsetWidth - 4;
      const fitsRight = right + secondary.offsetWidth <= clientWidth - VIEWPORT_MARGIN;
      const fitsLeft = left >= VIEWPORT_MARGIN;
      secondary.toggleAttribute('data-stacked', !fitsRight && !fitsLeft);
      place(secondary, fitsRight ? right : fitsLeft ? left : item.left, item.top);
    }

    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition);
    if (submenu?.focus && child.current) enabledItems(child.current)[0]?.focus({ preventScroll: true });

    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition);
    };
  }, [anchor, label, submenu]);

  useLayoutEffect(() => {
    if (root.current) enabledItems(root.current)[0]?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    function clickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (root.current?.contains(target) || child.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }

    function contextOutside(event: MouseEvent) {
      if (!event.defaultPrevented) clickOutside(event);
    }

    document.addEventListener('click', clickOutside, true);
    document.addEventListener('contextmenu', contextOutside);
    return () => {
      document.removeEventListener('click', clickOutside, true);
      document.removeEventListener('contextmenu', contextOutside);
    };
  }, [onClose]);

  function closeSubmenu() {
    submenu?.trigger.focus({ preventScroll: true });
    setSubmenu(undefined);
  }

  function handleKeys(event: TargetedKeyboardEvent<HTMLDivElement>, nested = false) {
    const buttons = enabledItems(event.currentTarget);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Tab') {
      onClose();
      return;
    }
    if (event.key === 'Escape' || (nested && event.key === 'ArrowLeft')) {
      event.preventDefault();
      event.stopPropagation();
      if (submenu) closeSubmenu();
      else onClose();
      return;
    }
    if (!buttons.length) return;
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (index + 1) % buttons.length; break;
      case 'ArrowUp': next = (index < 0 ? buttons.length - 1 : (index + buttons.length - 1) % buttons.length); break;
      case 'Home': next = 0; break;
      case 'End': next = buttons.length - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons[next].focus();
  }

  function renderAction({ key, label, action, checked, disabled, danger }: MenuAction) {
    return (
      <button key={key ?? label} type="button" class={danger ? 'collection-menu-danger' : undefined}
        role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} tabIndex={-1}
        disabled={disabled} onClick={() => { onClose(); action(); }}>
        <span class="collection-menu-mark" aria-hidden="true">{checked ? '●' : ''}</span>
        <span>{label}</span>
      </button>
    );
  }

  return (
    <>
      <div ref={root} id="collection-context-menu" class="collection-context-menu" role="menu" aria-label={label}
        onKeyDown={(event) => handleKeys(event)} onContextMenu={(event) => event.preventDefault()}>
        {startup && <p class="collection-menu-policy" role="presentation" title={startup}>{startup}</p>}
        {entries.map((item, index) => {
          if (!item) return <hr key={index} role="separator" />;
          if (!('children' in item)) return renderAction(item);
          const expanded = submenu?.key === item.key;
          return (
            <button key={item.key} type="button" role="menuitem" tabIndex={-1}
              aria-haspopup="menu" aria-expanded={expanded} aria-controls={expanded ? 'collection-submenu' : undefined}
              onClick={(event) => setSubmenu({ key: item.key, trigger: event.currentTarget, focus: true })}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowRight') return;
                event.preventDefault();
                setSubmenu({ key: item.key, trigger: event.currentTarget, focus: true });
              }}
              onPointerEnter={(event) => {
                const { left, right } = event.currentTarget.getBoundingClientRect();
                if (event.pointerType === 'mouse' && !expanded &&
                  Math.max(left, document.documentElement.clientWidth - right) >= 218) {
                  setSubmenu({ key: item.key, trigger: event.currentTarget, focus: false });
                }
              }}>
              <span class="collection-menu-mark" aria-hidden="true" />
              <span>{item.label}</span>
              <span class="collection-menu-next" aria-hidden="true">›</span>
            </button>
          );
        })}
      </div>
      {children && 'children' in children && (
        <div ref={child} id="collection-submenu" class="collection-context-menu collection-submenu" role="menu"
          aria-label={children.label} onKeyDown={(event) => handleKeys(event, true)}
          onContextMenu={(event) => event.preventDefault()}>
          <button type="button" role="menuitem" tabIndex={-1} class="collection-menu-back" onClick={closeSubmenu}>
            <span class="collection-menu-mark" aria-hidden="true">‹</span>
            <span>{t('Back', 'Назад')}</span>
          </button>
          {children.children.map(renderAction)}
        </div>
      )}
    </>
  );
}

export function GroupManagement({ groups, onCreate, onEdit, onDelete, onMove, onClose, error }: {
  groups: Group[];
  onCreate: () => void;
  onEdit: (groupId: string) => void;
  onDelete: (groupId: string) => void;
  onMove: (source: CollectionTarget, destination: CollectionTarget) => void;
  onClose: () => void;
  error?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} class="group-management" aria-labelledby="group-management-title" onCancel={(event) => {
      event.preventDefault();
      onClose();
    }}>
      <h2 id="group-management-title">{t('Manage groups', 'Управление группами')}</h2>
      <ul class="group-management-list">
        {groups.map((group, index) => (
          <li key={group.id}>
            <strong>{group.name}</strong>
            <div class="actions">
              <button type="button" class="button secondary" aria-label={t(`Edit ${group.name}`, `Изменить: ${group.name}`)}
                onClick={() => onEdit(group.id)}>{t('Edit', 'Изменить')}</button>
              {[-1, 1].map((offset) => {
                const destination = groups[index + offset];
                const label = offset < 0 ? t('Move up', 'Поднять') : t('Move down', 'Опустить');
                return (
                  <button key={offset} type="button" class="button secondary" disabled={!destination}
                    aria-label={`${label}: ${group.name}`}
                    onClick={() => onMove({ groupId: group.id }, { groupId: destination.id })}>{label}</button>
                );
              })}
              <button type="button" class="button danger-quiet" aria-label={t(`Delete ${group.name}`, `Удалить: ${group.name}`)}
                onClick={() => onDelete(group.id)}>{t('Delete', 'Удалить')}</button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p class="form-error" role="alert">{error}</p>}
      <div class="dialog-actions">
        <button type="button" class="button primary" onClick={onCreate}>{t('New group', 'Новая группа')}</button>
        <button type="button" class="button secondary" onClick={onClose} autoFocus>{t('Close', 'Закрыть')}</button>
      </div>
    </dialog>
  );
}
