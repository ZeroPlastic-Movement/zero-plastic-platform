# Zero Plastic — Web App

React + Vite + TypeScript, styled with [Tailwind CSS](https://tailwindcss.com) and
[shadcn/ui](https://ui.shadcn.com).

## Run locally

```bash
cp .env.example .env   # set VITE_API_URL to the backend URL
npm install
npm run dev
```

The backend (`../backend`) must be running for sign-in to work.

## Adding shadcn components

Components are copied into `src/components/ui/` (they're our code — edit freely):

```bash
npx shadcn@latest add dialog table form
```

## Structure

- `src/components/ui/` — shadcn components
- `src/pages/` — screens
- `src/lib/api.ts` — backend API client
- `src/index.css` — theme tokens (colours, radius, fonts). Put the Figma brand colours here.
