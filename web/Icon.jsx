const paths = {
  studio: "M4 4h16v16H4z M4 10h16 M10 10v10",
  history: "M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2",
  help: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M9.3 9.1a2.75 2.75 0 1 1 4.2 2.3c-1.1.65-1.5 1.15-1.5 2.1 M12 17h.01",
  close: "m6 6 12 12M6 18 18 6",
  plus: "M12 5v14M5 12h14",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  back: "M20 12H4m6-6-6 6 6 6",
  external: "M6 18 18 6M7 6h11v11",
  next: "m9 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  sliders: "M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  paste: "M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 2h6a1 1 0 0 1 1 1v3H8V3a1 1 0 0 1 1-1Z",
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20M12 2c5.4 4.6 5.4 15.4 0 20-5.4-4.6-5.4-15.4 0-20Z",
  translate: "M2 5h12M8 2v3m4 0c-.5 5-4.5 10-9 12 M5 9c1.4 2.8 3.6 4.6 5.4 5.8 M12 21l5-12 5 12m-8-4h6",
  key: "M21 8a5.5 5.5 0 0 1-7.2 5.2L11 16H8v3H5v2H2v-5l8.3-8.3A5.5 5.5 0 0 1 21 8Z M16.5 6.5h.01",
  eye: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  eyeOff: "M3 3l18 18 M9 5.8a10.6 10.6 0 0 1 3-.3c6.4 0 10 6.5 10 6.5s-.9 1.7-2.8 3.4M6 7.5A16.6 16.6 0 0 0 2 12s3.6 6.5 10 6.5c1.9 0 3.4-.5 4.7-1.1 M10 10a3 3 0 0 0 4 4",
  check: "m4 12 5 5L20 6",
  lock: "M7 10V7a5 5 0 1 1 10 0v3 M6 10h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z M12 14v3",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z M14 2v6h6 M8 13h8M8 17h5",
  screen: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M10 9l5 3-5 3Z",
  monitor: "M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 18v4m-4 0h8",
  cc: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M10 10c-4-4-6 7 0 4m8-4c-4-4-6 7 0 4",
  expand: "M3 9V4a1 1 0 0 1 1-1h5m6 0h5a1 1 0 0 1 1 1v5M3 15v5a1 1 0 0 0 1 1h5m6 0h5a1 1 0 0 0 1-1v-5",
  shrink: "M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5",
  copy: "M10 8h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
  wave: "M2 10v4M7 6v12M12 2v20M17 7v10M22 10v4",
  clock: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M12 6.5V12l3.5 2",
};
const solid = {
  play: "M6 4.8a1.3 1.3 0 0 1 2-1.1l12 7.2a1.3 1.3 0 0 1 0 2.2L8 20.3a1.3 1.3 0 0 1-2-1.1Z",
  pause: "M5 4h5v16H5zM14 4h5v16h-5z",
  youtube: "M23 12c0-6.9-.8-7.8-11-7.8S1 5.1 1 12s.8 7.8 11 7.8S23 18.9 23 12ZM10 8.6l5.8 3.4-5.8 3.4z",
};

export function Icon({ name, size = 18 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
    {solid[name] ? <path d={solid[name]} fill="currentColor" fillRule="evenodd"/> :
      <path d={paths[name]} stroke="currentColor" strokeWidth={name === "wave" ? 2.6 : 1.85} strokeLinecap="round" strokeLinejoin="round"/>}
  </svg>;
}
