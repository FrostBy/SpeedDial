import preact from '@preact/preset-vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: '__MSG_extensionName__',
    description: '__MSG_extensionDescription__',
    default_locale: 'en',
    action: {
      default_icon: {
        16: 'icons/16.png',
        24: 'icons/24.png',
        32: 'icons/32.png',
      },
    },
    permissions: [
      'storage', 'unlimitedStorage', 'alarms', 'activeTab', 'favicon', 'history', 'scripting', 'downloads',
      ...(browser === 'firefox' ? [] : ['offscreen' as const]),
    ],
    host_permissions: ['<all_urls>'],
    web_accessible_resources: [
      {
        resources: ['idle.html'],
        matches: ['http://*/*', 'https://*/*'],
      },
    ],
  }),
  vite: () => ({ plugins: [preact()] }),
});
