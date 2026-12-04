/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: '#02091F',
        neon: '#00E5FF',
        electric: '#1677FF',
        glass: 'rgba(7, 27, 73, 0.78)'
      },
      boxShadow: {
        'neon': '0 0 12px rgba(0,229,255,0.32)',
        'neon-lg': '0 0 24px rgba(0,145,255,0.3)'
      },
      backdropBlur: { glass: '18px' }
    }
  },
  plugins: []
}