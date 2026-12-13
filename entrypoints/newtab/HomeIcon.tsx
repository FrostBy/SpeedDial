const paths = {
  plus: 'M12 5v14M5 12h14',
  'add-link': 'M13.5 15.5l-3.1 3.1a4 4 0 0 1-5.7-5.7l3.1-3.1m3.3 3.3 2-2M14 5h7m-3.5-3.5v7',
  search: 'M16 16l4 4m-2.5-8.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
  close: 'M6 6l12 12M18 6 6 18',
  settings: 'M10.3 3.5h3.4l.5 2.3 1.8 1.1 2.3-.7 1.7 2.9-1.7 1.7v2.2l1.7 1.7-1.7 2.9-2.3-.7-1.8 1.1-.5 2.3h-3.4l-.5-2.3L8 16.9l-2.3.7L4 14.7l1.7-1.7v-2.2L4 9.1l1.7-2.9L8 6.9l1.8-1.1.5-2.3ZM14.8 12a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0Z',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
};

export function HomeIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg class="home-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width={name === 'more' ? 3 : 1.8}
      stroke-linecap="round" stroke-linejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
