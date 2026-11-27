/** @type {import('tailwindcss').Config} */
export default {
    content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
    darkMode: 'class',
    theme: {
        extend: {
            colors: {
                dark: {
                    bg: '#0F172A',
                    card: '#1E293B',
                    border: '#334155',
                },
                light: {
                    bg: '#F8FAFC',
                    card: '#FFFFFF',
                    border: '#E2E8F0',
                },
                background: "rgb(var(--background-rgb) / <alpha-value>)",
                foreground: "rgb(var(--foreground-rgb) / <alpha-value>)",
                card: {
                    DEFAULT: "rgb(var(--card-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--card-foreground-rgb) / <alpha-value>)",
                },
                muted: {
                    DEFAULT: "rgb(var(--muted-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--muted-foreground-rgb) / <alpha-value>)",
                },
                border: "rgb(var(--border-rgb) / <alpha-value>)",
                input: "rgb(var(--input-rgb) / <alpha-value>)",
                primary: {
                    DEFAULT: "rgb(var(--primary-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--primary-foreground-rgb) / <alpha-value>)",
                },
                secondary: {
                    DEFAULT: "rgb(var(--secondary-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--secondary-foreground-rgb) / <alpha-value>)",
                },
                accent: {
                    DEFAULT: "rgb(var(--accent-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--accent-foreground-rgb) / <alpha-value>)",
                },
                destructive: {
                    DEFAULT: "rgb(var(--destructive-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--destructive-foreground-rgb) / <alpha-value>)",
                },
                success: {
                    DEFAULT: "rgb(var(--success-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--success-foreground-rgb) / <alpha-value>)",
                },
                warning: {
                    DEFAULT: "rgb(var(--warning-rgb) / <alpha-value>)",
                    foreground: "rgb(var(--warning-foreground-rgb) / <alpha-value>)",
                },
                brand: {
                    green: '#10B981',
                    blue: '#3B82F6',
                    gold: '#F59E0B',
                    purple: '#8B5CF6',
                    red: '#EF4444',
                },
            },
            fontFamily: {
                sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
            },
        },
    },
    plugins: [],
};
