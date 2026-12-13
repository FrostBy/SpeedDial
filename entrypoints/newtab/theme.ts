import { useLayoutEffect } from 'preact/hooks';
import { DEFAULT_APPEARANCE } from '../../src/appearance';

export function useAppearanceTheme(appearance = DEFAULT_APPEARANCE) {
  useLayoutEffect(() => {
    document.documentElement.dataset.dialTheme = appearance.theme;
  }, [appearance.theme]);
}
