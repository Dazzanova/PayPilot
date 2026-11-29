/** @type {import('tailwindcss').Config} */

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        app: 'var(--app-bg)',
        white: 'var(--surface)',
        surface: 'var(--surface)',
        'surface-muted': 'var(--surface-muted)',
        'surface-raised': 'var(--surface-raised)',
        sidebar: 'var(--sidebar-bg)',
        'sidebar-raised': 'var(--sidebar-raised)',
        slate: {
          50: '#0b1118',
          100: '#111a24',
          200: '#17222e',
          300: '#263544',
          400: '#718095',
          500: '#9aa8b8',
          600: '#bdc7d4',
          700: '#d7dee8',
          800: '#e9eef5',
          900: '#f3f6fa',
          950: '#fbfcfe',
        },
        brand: {
          50: '#141b2a',
          100: '#1b2740',
          200: '#293b5d',
          300: '#9db0d3',
          400: '#89a3d9',
          500: '#7895d0',
          600: '#536fb4',
          700: '#435f9f',
          800: '#354c80',
          900: '#293b62',
          950: '#1d2c4a',
        },
        emerald: {
          50: '#11231e', 100: '#18342b', 200: '#24483a', 300: '#376b55',
          400: '#5c9b7c', 500: '#70b590', 600: '#80c49d', 700: '#93d0ab',
          800: '#b0dfc1', 900: '#d1eedb', 950: '#effaf2',
        },
        amber: {
          50: '#241f15', 100: '#352c1c', 200: '#514126', 300: '#765c2d',
          400: '#a07c3c', 500: '#c49a4d', 600: '#d9b267', 700: '#e5c581',
          800: '#efd9a5', 900: '#f7e9c9', 950: '#fcf7eb',
        },
        rose: {
          50: '#28191d', 100: '#3b2229', 200: '#59303a', 300: '#804451',
          400: '#ae5b6b', 500: '#cd7181', 600: '#dc8795', 700: '#e7a0ab',
          800: '#f0bdc4', 900: '#f7dadd', 950: '#fcf0f1',
        },
        red: {
          50: '#28191d', 100: '#3b2229', 200: '#59303a', 300: '#804451',
          400: '#ae5b6b', 500: '#cd7181', 600: '#dc8795', 700: '#e7a0ab',
          800: '#f0bdc4', 900: '#f7dadd', 950: '#fcf0f1',
        },
        sky: {
          50: '#13212a', 100: '#1a303d', 200: '#274759', 300: '#3d6a83',
          400: '#6093ad', 500: '#79abc2', 600: '#8dbbd0', 700: '#a5cadd',
          800: '#c1dbe8', 900: '#dcecf3', 950: '#f1f8fb',
        },
        indigo: {
          50: '#141b2a', 100: '#1b2740', 200: '#293b5d', 300: '#405b8c',
          400: '#607fc0', 500: '#7895d0', 600: '#8da8df', 700: '#a4b9e8',
          800: '#c0cef0', 900: '#dce4f7', 950: '#f1f4fc',
        },
        violet: {
          50: '#151b27', 100: '#1d2738', 200: '#2a394f', 300: '#405675',
          400: '#5e7ca0', 500: '#7795b8', 600: '#91adcc', 700: '#adc3dc',
          800: '#c7d7e8', 900: '#e1eaf3', 950: '#f5f8fb',
        },
      },
      fontFamily: {
        sans: ['Manrope', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        panel: '0 12px 32px rgb(0 0 0 / 0.18)',
        popover: '0 18px 48px rgb(0 0 0 / 0.35)',
      },
    },
  },
  plugins: [],
};
