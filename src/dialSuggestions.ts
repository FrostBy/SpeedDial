import { parseDialUrl } from './speedDial.ts';

export interface DialSuggestion {
  url: string;
  title: string;
}

interface HistoryPage {
  url?: string;
  title?: string;
  visitCount?: number;
  lastVisitTime?: number;
}

const MAX_SUGGESTIONS = 25;

export function rankDialSuggestions(pages: HistoryPage[], query: string): {
  suggestions: DialSuggestion[];
  exactTitle?: string;
} {
  const exactUrl = parseDialUrl(query)?.href;
  const prefix = query.trim().toLowerCase().replace(/^https?:\/\//u, '').replace(/^www\./u, '').split(/[/?#]/u)[0];
  const seen = new Set<string>();
  const matches = [];
  let exactTitle: string | undefined;

  for (const page of pages) {
    const url = page.url && parseDialUrl(page.url);
    if (!url || seen.has(url.href)) continue;
    seen.add(url.href);
    const title = page.title?.trim() || url.hostname;
    if (url.href === exactUrl) exactTitle = title;
    matches.push({
      url: url.href,
      title,
      hostPrefix: prefix !== '' && url.hostname.replace(/^www\./u, '').startsWith(prefix),
      visits: page.visitCount ?? 0,
      lastVisit: page.lastVisitTime ?? 0,
    });
  }

  matches.sort((a, b) => Number(b.hostPrefix) - Number(a.hostPrefix) || b.visits - a.visits || b.lastVisit - a.lastVisit);
  return {
    suggestions: matches.slice(0, MAX_SUGGESTIONS).map(({ url, title }) => ({ url, title })),
    exactTitle,
  };
}
