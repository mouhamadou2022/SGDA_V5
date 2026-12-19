// tailwind.config.ts — SGDA V5
// Tailwind v4 : la configuration principale est dans app/styles/design-system.css (@theme).
// Les safelist dynamiques sont gérées via @source dans app/styles/design-system.css.
import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx}',
  ],
}

export default config
