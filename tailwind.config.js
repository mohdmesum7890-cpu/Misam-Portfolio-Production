/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./public/**/*.{html,js}",
    "./api/**/*.{js,mjs}"
  ],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        paper: 'var(--paper)',
        'paper-2': 'var(--paper-2)',
        ink: 'var(--ink)',
        'ink-2': 'var(--ink-2)',
        mute: 'var(--mute)',
        hair: 'var(--hair)',
        'hair-strong': 'var(--hair-strong)',
        cobalt: 'var(--cobalt)',
        'cobalt-soft': 'var(--cobalt-soft)',
        persimmon: 'var(--persimmon)',
        'persimmon-soft': 'var(--persimmon-soft)',
        emerald: 'var(--emerald)',
        'emerald-soft': 'var(--emerald-soft)',
        'surface-alt': 'var(--surface-alt)'
      },
      fontFamily: {
        serif: ['"Instrument Serif"', 'serif'],
        sans: ['"Inter"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
        display: ['"Space Grotesk"', 'sans-serif']
      }
    }
  },
  plugins: []
};
