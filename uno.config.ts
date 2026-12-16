export const sharedIconsOptions = {
  cdn: 'https://esm.sh/',
  scale: 1.2,
  extraProperties: {
    display: 'inline-block',
    'vertical-align': 'middle',
  },
} as const;

export const sharedUnoTheme = {
  animation: {
    durations: { 'fade-in': '200ms' },
    timingFns: { 'fade-in': 'ease-out' },
  },
};
