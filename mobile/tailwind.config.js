/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        cream: '#FDFBF7',
        card: '#FFFFFF',
        border: '#EBE8E2',
        charcoal: '#222222',
        slate: '#666666',
        fill: '#F5F2ED',
        accent: '#F47316',
        error: '#B42318',
      },
    },
  },
  plugins: [],
};
