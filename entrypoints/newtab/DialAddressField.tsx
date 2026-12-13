import type { TargetedKeyboardEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { rankDialSuggestions, type DialSuggestion } from '../../src/dialSuggestions';
import { t } from '../../src/i18n';
import { parseDialUrl } from '../../src/speedDial';
import './dial-address.scss';

const OPTION_LIST_ID = 'dial-address-options';
const HISTORY_SEARCH_LIMIT = 2000;

function highlight(value: string, query: string) {
  const start = value.toLowerCase().indexOf(query.toLowerCase());
  if (!query || start < 0) return value;
  const end = start + query.length;
  return <>{value.slice(0, start)}<mark>{value.slice(start, end)}</mark>{value.slice(end)}</>;
}

function faviconUrl(url: string) {
  if (location.protocol !== 'chrome-extension:') return undefined;
  const icon = new URL('/_favicon/', location.origin);
  icon.searchParams.set('pageUrl', url);
  icon.searchParams.set('size', '16');
  return icon.href;
}

export function DialAddressField({ value, onChange, onTitle }: {
  value: string;
  onChange: (address: string) => void;
  onTitle: (title: string) => void;
}) {
  const request = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  const [suggestions, setSuggestions] = useState<DialSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(-1);
  const expanded = open && suggestions.length > 0;

  useLayoutEffect(() => () => { request.current++; }, []);

  useLayoutEffect(() => {
    if (expanded && selected >= 0) list.current?.children[selected]?.scrollIntoView({ block: 'nearest' });
  }, [expanded, selected]);

  async function search(address: string) {
    const currentRequest = ++request.current;
    const query = address.trim();
    onChange(address);
    onTitle(parseDialUrl(address)?.hostname ?? '');
    setOpen(true);
    setSelected(-1);
    setSuggestions([]);
    if (!query) return;

    try {
      const pages = await browser.history.search({ text: query, startTime: 0, maxResults: HISTORY_SEARCH_LIMIT });
      if (currentRequest !== request.current) return;
      const ranked = rankDialSuggestions(pages, query);
      setSuggestions(ranked.suggestions);
      if (ranked.exactTitle) onTitle(ranked.exactTitle);
    } catch {
      // The address and title remain usable without history access.
    }
  }

  function dismiss() {
    setOpen(false);
    setSelected(-1);
  }

  function choose(suggestion: DialSuggestion) {
    const url = parseDialUrl(suggestion.url);
    if (!url) return;
    request.current++;
    dismiss();
    setSuggestions([]);
    onChange(url.href);
    onTitle(suggestion.title);
  }

  function handleKeys(event: TargetedKeyboardEvent<HTMLInputElement>) {
    if (event.isComposing || !suggestions.length) return;
    if (expanded && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (expanded && event.key === 'Enter' && selected >= 0) {
      event.preventDefault();
      choose(suggestions[selected]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const last = suggestions.length - 1;
      setSelected((index) => event.key === 'ArrowDown' ? Math.min(last, index + 1) : index < 0 ? last : Math.max(0, index - 1));
    }
  }

  return (
    <div class="dial-address-field">
      <label for="dial-address">{t('Address', 'Адрес')}</label>
      <input id="dial-address" name="url" type="url" value={value} placeholder="https://example.com" autoComplete="off"
        role="combobox" list={undefined} aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? OPTION_LIST_ID : undefined}
        aria-activedescendant={expanded && selected >= 0 ? `${OPTION_LIST_ID}-${selected}` : undefined}
        autoFocus required onFocus={() => setOpen(true)} onBlur={dismiss} onKeyDown={handleKeys}
        onInput={(event) => void search(event.currentTarget.value)} />
      {expanded && (
        <ul ref={list} id={OPTION_LIST_ID} class="dial-address-options" role="listbox"
          aria-label={t('Suggestions from browser history', 'Подсказки из истории браузера')}>
          {suggestions.map((suggestion, index) => (
            <li key={suggestion.url} id={`${OPTION_LIST_ID}-${index}`} role="option" aria-selected={selected === index}
              onMouseDown={(event) => event.preventDefault()} onClick={() => choose(suggestion)}>
              <img src={faviconUrl(suggestion.url)} width="16" height="16" alt="" loading="lazy" />
              <span>
                <strong>{highlight(suggestion.title, value.trim())}</strong>
                <small>{highlight(suggestion.url, value.trim())}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
