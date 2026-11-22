const paths = {
  box: '<path d="m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5"/>',
  catalog:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  board: '<path d="M6 4h14v15H9l-5 3V6z M8 9h8 M8 13h5"/>',
  chat: '<path d="M21 11c0 5-4 8-9 8H8l-5 3 1-6a8 8 0 0 1-1-5c0-5 4-8 9-8s9 3 9 8Z M8 10h8 M8 14h5"/>',
  heart:
    '<path d="M20.4 5.6c-2.5-2.6-6.2-1.7-8.4 1-2.2-2.7-6-3.6-8.4-1C-.6 10 6.3 16.5 12 21c5.7-4.5 12.6-11 8.4-15.4z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.5-5 3-7 8-7s7.5 2 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
  laptop:
    '<rect x="4" y="4" width="16" height="12" rx="1.5"/><path d="m4 16-2 3v1h20v-1l-2-3"/>',
  kitchen:
    '<path d="M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM3 10h18M8 7q4-4 8 0M12 4v1M2 13h3m14 0h3"/>',
  book: '<path d="M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2zM12 6v15"/>',
  tools:
    '<path d="M20 3a6 6 0 0 0-8 7L3 18a2.5 2.5 0 0 0 4 3l8-10a6 6 0 0 0 7-7l-4 4-3-3z"/>',
  shirt: '<path d="m8 3-6 4 3 5 3-2v11h9V10l2 2 3-5-6-4q-4 5-8 0z"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="m5 5 14 14 M3 12q8 0 9-9 M12 21q1-8 9-9 M5 19 19 5"/>',
  more: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M7 10h10 M7 14h5"/>',
  rent: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  free: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8 M12 8v12 M12 8C3 10 5 0 9 4z M12 8c9 2 7-8 3-4z"/>',
  swap: '<path d="M3 8h17l-4-4M21 16H4l4 4"/>',
  sale: '<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="8" cy="8" r="1"/>',
  sort: '<path d="M5 4v15l-3-3m3 3 3-3 M11 6h10 M11 11h7 M11 16h4"/>',
  building: '<path d="M4 21V5l11-3v19M15 8h5v13M2 21h20M8 7h2M8 11h2M8 15h2"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  star: '<path d="m12 2 3 6.4 7 .9-5 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-5 7-.9z"/>',
  camera:
    '<rect x="2" y="6" width="20" height="15" rx="3"/><path d="m7 6 2-3h6l2 3"/><circle cx="12" cy="13" r="3.5"/>',
  send: '<path d="m2 10 20-8-7 20-4-9z M11 13 22 2"/>',
  leaf: '<path d="M20 3C7 2 1 9 5 16s17 3 15-13zM3 21 15 9"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13 M3 6h1 M3 12h1 M3 18h1"/>',
  edit: '<path d="m3 21 5-1L21 7l-4-4L4 16z"/>',
};
export function icon(key, size = 20) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[key] || paths.box) +
    "</svg>"
  );
}
