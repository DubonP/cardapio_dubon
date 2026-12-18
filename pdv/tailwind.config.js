/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#047BC4',
          dark: '#03639F',
          light: '#2A95D8',
        },
      },
    },
  },
  plugins: [],
}
