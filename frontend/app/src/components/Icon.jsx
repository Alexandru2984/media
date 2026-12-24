const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;

const PATHS = {
  home: 'm3 11 9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9Z',
  search: `${circle(11, 11, 7)}M16.5 16.5l4 4`,
  compass: `${circle(12, 12, 9)}M15.5 8.5l-2 5-5 2 2-5 5-2Z`,
  mail: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3.5 7l8.5 6.5L20.5 7',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM9.8 21h4.4',
  user: `${circle(12, 8, 4)}M4 21a8 8 0 0 1 16 0`,
  users: `${circle(9, 8, 4)}M1.5 21a7.5 7.5 0 0 1 15 0M16 4.3a4 4 0 0 1 0 7.4M18.5 14.5a7.5 7.5 0 0 1 4 6.5`,
  bookmark: 'M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z',
  shield: 'M12 3 4.5 6v5.5c0 4.8 3 7.9 7.5 9.5 4.5-1.6 7.5-4.7 7.5-9.5V6L12 3Z',
  settings: `${circle(12, 12, 3)}M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.3h-4V21a1.7 1.7 0 0 0-2.9-1.3l-.1.1L4.2 17l.1-.1A1.7 1.7 0 0 0 3 14h-.2v-4H3a1.7 1.7 0 0 0 1.3-2.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 10 3v-.2h4V3a1.7 1.7 0 0 0 2.9 1.3l.1-.1L19.8 7l-.1.1A1.7 1.7 0 0 0 21 10h.2v4H21a1.7 1.7 0 0 0-1.6 1Z`,
  logout: 'M10 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5m5-3 4-4-4-4m4 4H9',
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  smile: `${circle(12, 12, 9)}M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01`,
  comment: 'M21 11.5a8.4 8.4 0 0 1-9 8.5 9.5 9.5 0 0 1-4-.9L3 21l1.5-4.2A8.5 8.5 0 1 1 21 11.5Z',
  quote: 'M7 7h4v5a4 4 0 0 1-4 4M15 7h4v5a4 4 0 0 1-4 4M7 7v5h4M15 7v5h4',
  share: `${circle(18, 5, 3)}${circle(6, 12, 3)}${circle(18, 19, 3)}M8.7 10.7l6.6-4.2m-6.6 6.8 6.6 4.2`,
  edit: 'm14 5 5 5M4 20l3.5-.7L20 6.8a2.1 2.1 0 0 0-3-3L4.7 16.3 4 20Z',
  trash: 'M4 7h16m-10 4v6m4-6v6M9 7l1-3h4l1 3m3 0-1 14H7L6 7',
  flag: 'M5 21V4m0 1h11l-1.5 3L16 11H5',
  hide: 'M3 3l18 18M10.6 10.7a2 2 0 0 0 2.7 2.7M9.8 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9 7 9 7a15.8 15.8 0 0 1-2.3 3.2M6.2 6.2C4.1 7.7 3 12 3 12s3.5 7 9 7a9.3 9.3 0 0 0 3-.5',
  image: `M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z${circle(8.5, 9, 1.5)}M4 17l4.5-4 3.2 3 2.8-2.5L20 18`,
  poll: 'M5 21V10M12 21V3M19 21v-7',
  warning: 'M12 8v5m0 3.5v.01M10.3 3.9 2.5 17.4A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0Z',
  eye: `M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z${circle(12, 12, 3)}`,
  send: 'm21 3-7 18-3.5-7.5L3 10l18-7ZM10.5 13.5 21 3',
  back: 'M19 12H5m6-6-6 6 6 6',
  chevron: 'm9 18 6-6-6-6',
  check: 'm5 12 4 4L19 6',
  lock: 'M7 10h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3',
  sun: `${circle(12, 12, 4)}M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4`,
  moon: 'M20.4 15.2A8.5 8.5 0 0 1 8.8 3.6 8.5 8.5 0 1 0 20.4 15.2Z',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  hash: 'M5 9h15M4 15h15M10 4 8 20M16 4l-2 16',
  text: 'M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5',
};

/** Decorative by design: the control that contains it carries the label. */
export default function Icon(props) {
  return (
    <svg
      class={props.class}
      width={props.size || 20}
      height={props.size || 20}
      viewBox="0 0 24 24"
      fill={props.filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width={props.name === 'more' ? 2.8 : 1.8}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[props.name]} />
    </svg>
  );
}
